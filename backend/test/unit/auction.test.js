// Unit tests: pure auction rules.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  rankBids, isTriggered, evaluateExtension, auctionStatus, validateRfq, validateBid, bidTotal, TRIGGERS, STATUS,
} from '../../src/domain/auction.js';

const M = 60_000;
const T = Date.parse('2026-12-08T18:00:00Z'); // "6:00 PM" bid close
const bid = (id, supplier_id, total_amount, created_at, supplier_name = `S${supplier_id}`) => ({ id, supplier_id, supplier_name, total_amount, created_at });
const rfq = (o = {}) => ({
  bid_start_at: T - 60 * M, bid_close_at: T, current_close_at: T, forced_close_at: T + 30 * M,
  trigger_window_minutes: 10, extension_minutes: 5, trigger_type: TRIGGERS.BID_RECEIVED, ...o,
});

describe('bidTotal', () => {
  test('sums the three charges', () => assert.equal(bidTotal({ freight_charges: 100, origin_charges: 20.5, destination_charges: 9.5 }), 130));
  test('rounds to cents (no float drift)', () => assert.equal(bidTotal({ freight_charges: 0.1, origin_charges: 0.2, destination_charges: 0 }), 0.3));
  test('accepts numeric strings', () => assert.equal(bidTotal({ freight_charges: '10', origin_charges: '5', destination_charges: '1' }), 16));
});

describe('rankBids', () => {
  test('empty input -> empty ranking', () => assert.deepEqual(rankBids([]), []));
  test('sorts ascending by total and assigns L1..Ln', () => {
    const r = rankBids([bid(1, 1, 300, 1), bid(2, 2, 100, 2), bid(3, 3, 200, 3)]);
    assert.deepEqual(r.map((x) => [x.supplier_id, x.rank]), [[2, 1], [3, 2], [1, 3]]);
  });
  test('uses only each supplier\'s latest bid', () => {
    const r = rankBids([bid(1, 1, 300, 1), bid(2, 2, 250, 2), bid(3, 1, 200, 3)]);
    assert.equal(r.length, 2);
    assert.deepEqual(r.map((x) => [x.supplier_id, x.total_amount]), [[1, 200], [2, 250]]);
  });
  test('tie on price -> earlier bid ranks higher', () => {
    const r = rankBids([bid(1, 1, 100, 5), bid(2, 2, 100, 3)]);
    assert.deepEqual(r.map((x) => x.supplier_id), [2, 1]);
  });
  test('same timestamp -> higher id is the later bid', () => {
    const r = rankBids([bid(1, 1, 300, 1), bid(2, 1, 200, 1)]);
    assert.equal(r[0].total_amount, 200);
  });
  test('input order does not matter', () => {
    const bids = [bid(1, 1, 300, 1), bid(2, 2, 100, 2), bid(3, 1, 50, 3)];
    assert.deepEqual(rankBids(bids), rankBids([...bids].reverse()));
  });
});

describe('isTriggered', () => {
  const A = rankBids([bid(1, 1, 100, 1), bid(2, 2, 200, 2)]);            // A=L1, B=L2
  const sameOrder = rankBids([bid(1, 1, 100, 1), bid(2, 2, 150, 2)]);    // B improves but stays L2
  const swapped = rankBids([bid(1, 1, 100, 1), bid(2, 2, 90, 2)]);       // B becomes L1
  const newcomerLast = rankBids([bid(1, 1, 100, 1), bid(2, 2, 200, 2), bid(3, 3, 300, 3)]);
  const newcomerMid = rankBids([bid(1, 1, 100, 1), bid(2, 2, 200, 2), bid(3, 3, 150, 3)]);

  test('BID_RECEIVED fires for any bid', () => assert.equal(isTriggered(TRIGGERS.BID_RECEIVED, A, sameOrder), true));
  test('ANY_RANK_CHANGE: no fire when order unchanged', () => assert.equal(isTriggered(TRIGGERS.ANY_RANK_CHANGE, A, sameOrder), false));
  test('ANY_RANK_CHANGE: fires on swap', () => assert.equal(isTriggered(TRIGGERS.ANY_RANK_CHANGE, A, swapped), true));
  test('ANY_RANK_CHANGE: fires on new entrant (ranking list changed)', () => assert.equal(isTriggered(TRIGGERS.ANY_RANK_CHANGE, A, newcomerLast), true));
  test('L1_CHANGE: no fire when L2/L3 reshuffle', () => assert.equal(isTriggered(TRIGGERS.L1_CHANGE, A, newcomerMid), false));
  test('L1_CHANGE: fires when L1 supplier changes', () => assert.equal(isTriggered(TRIGGERS.L1_CHANGE, A, swapped), true));
  test('L1_CHANGE: first ever bid counts as a new L1', () => assert.equal(isTriggered(TRIGGERS.L1_CHANGE, [], rankBids([bid(1, 1, 5, 1)])), true));
  test('L1_CHANGE: L1 lowering own price is not a change', () => {
    assert.equal(isTriggered(TRIGGERS.L1_CHANGE, A, rankBids([bid(1, 1, 100, 1), bid(2, 2, 200, 2), bid(3, 1, 80, 3)])), false);
  });
  test('L1 change implies rank change implies bid received (trigger hierarchy)', () => {
    assert.equal(isTriggered(TRIGGERS.ANY_RANK_CHANGE, A, swapped), true);
    assert.equal(isTriggered(TRIGGERS.BID_RECEIVED, A, swapped), true);
  });
  test('unknown trigger throws', () => assert.throws(() => isTriggered('NOPE', [], [])));
});

describe('evaluateExtension', () => {
  const any = { before: [], after: rankBids([bid(1, 1, 100, 1)]) };

  test('spec example: X=10, Y=5, bid at 5:55 -> close moves 6:00 -> 6:05', () => {
    const r = evaluateExtension({ rfq: rfq(), now: T - 5 * M, ...any });
    assert.equal(r.extended, true);
    assert.equal(r.newCloseAt, T + 5 * M);
    assert.equal(r.capped, false);
    assert.equal(r.reason, 'Bid received');
  });
  test('bid before window (5:49:59) does not extend', () => {
    assert.equal(evaluateExtension({ rfq: rfq(), now: T - 10 * M - 1000, ...any }).extended, false);
  });
  test('bid exactly at window start (5:50:00) extends', () => {
    assert.equal(evaluateExtension({ rfq: rfq(), now: T - 10 * M, ...any }).extended, true);
  });
  test('bid at/after close time never extends', () => {
    assert.equal(evaluateExtension({ rfq: rfq(), now: T, ...any }).extended, false);
  });
  test('extension is capped at forced close', () => {
    const r = evaluateExtension({ rfq: rfq({ forced_close_at: T + 2 * M }), now: T - M, ...any });
    assert.equal(r.newCloseAt, T + 2 * M);
    assert.equal(r.capped, true);
  });
  test('no extension once current close == forced close', () => {
    const r = evaluateExtension({ rfq: rfq({ current_close_at: T + 30 * M }), now: T + 29 * M, ...any });
    assert.deepEqual(r, { extended: false, reason: 'Already at forced close time' });
  });
  test('extension builds on an already-extended close time', () => {
    const r = evaluateExtension({ rfq: rfq({ current_close_at: T + 5 * M }), now: T + 2 * M, ...any });
    assert.equal(r.newCloseAt, T + 10 * M);
  });
  test('trigger not met -> no extension', () => {
    const before = rankBids([bid(1, 1, 100, 1), bid(2, 2, 200, 2)]);
    const after = rankBids([bid(1, 1, 100, 1), bid(2, 2, 150, 3)]);
    const r = evaluateExtension({ rfq: rfq({ trigger_type: TRIGGERS.L1_CHANGE }), now: T - M, before, after });
    assert.deepEqual(r, { extended: false, reason: 'Trigger condition not met' });
  });
  test('L1 reason names the suppliers (spec example: C becomes L1 at 5:59)', () => {
    const before = rankBids([bid(1, 1, 100, 1, 'A')]);
    const after = rankBids([bid(1, 1, 100, 1, 'A'), bid(2, 3, 90, 2, 'C')]);
    const r = evaluateExtension({ rfq: rfq({ trigger_type: TRIGGERS.L1_CHANGE }), now: T - M, before, after });
    assert.equal(r.reason, 'L1 changed (A → C)');
  });
  test('property: new close never exceeds forced close, never goes backwards', () => {
    for (let i = 0; i < 500; i++) {
      const forced = T + (1 + Math.floor(Math.random() * 60)) * M;
      const current = T + Math.floor(Math.random() * (forced - T + 1));
      const r = rfq({ current_close_at: current, forced_close_at: forced, trigger_window_minutes: 1 + (i % 20), extension_minutes: 1 + (i % 15) });
      const now = current - Math.floor(Math.random() * 25 * M);
      const out = evaluateExtension({ rfq: r, now, ...any });
      if (out.extended) {
        assert.ok(out.newCloseAt <= forced, 'exceeded forced close');
        assert.ok(out.newCloseAt > current, 'did not move forward');
      }
    }
  });
});

describe('auctionStatus', () => {
  test('Scheduled before start', () => assert.equal(auctionStatus(rfq(), T - 61 * M), STATUS.SCHEDULED));
  test('Active at start', () => assert.equal(auctionStatus(rfq(), T - 60 * M), STATUS.ACTIVE));
  test('Active just before close', () => assert.equal(auctionStatus(rfq(), T - 1), STATUS.ACTIVE));
  test('Closed at close time', () => assert.equal(auctionStatus(rfq(), T), STATUS.CLOSED));
  test('Force Closed when it ran until the forced close', () => {
    assert.equal(auctionStatus(rfq({ current_close_at: T + 30 * M }), T + 30 * M), STATUS.FORCE_CLOSED);
  });
  test('Extended but not to the cap -> Closed', () => {
    assert.equal(auctionStatus(rfq({ current_close_at: T + 10 * M }), T + 11 * M), STATUS.CLOSED);
  });
});

describe('validateRfq', () => {
  const good = {
    name: 'Lane', reference_id: 'R1', pickup_date: '2026-12-20',
    bid_start_at: T - M, bid_close_at: T, forced_close_at: T + M, trigger_window_minutes: 10, extension_minutes: 5, trigger_type: 'L1_CHANGE',
  };
  test('valid input -> no errors', () => assert.deepEqual(validateRfq(good), []));
  test('forced close must be > bid close (equal rejected)', () => {
    assert.match(validateRfq({ ...good, forced_close_at: T }).join(), /Forced bid close time must be later/);
  });
  test('forced close before bid close rejected', () => {
    assert.match(validateRfq({ ...good, forced_close_at: T - 1 }).join(), /Forced/);
  });
  test('close must be after start', () => assert.match(validateRfq({ ...good, bid_start_at: T }).join(), /after bid start/));
  test('required fields', () => {
    const e = validateRfq({ ...good, name: ' ', reference_id: '', pickup_date: 'x', bid_close_at: NaN });
    assert.equal(e.length, 4);
  });
  test('X and Y must be positive integers', () => {
    assert.equal(validateRfq({ ...good, trigger_window_minutes: 0, extension_minutes: 2.5 }).length, 2);
  });
  test('trigger type must be known', () => assert.match(validateRfq({ ...good, trigger_type: 'X' }).join(), /trigger/));
});

describe('validateBid', () => {
  const good = {
    supplier_name: 'A', carrier_name: 'A Co', freight_charges: 100, origin_charges: 10, destination_charges: 5,
    transit_time_days: 3, quote_validity: '2026-12-31',
  };
  const ctx = { rfq: rfq(), now: T - 30 * M, previous: undefined };
  test('valid bid -> no errors', () => assert.deepEqual(validateBid(good, ctx), []));
  test('rejected before start', () => assert.match(validateBid(good, { ...ctx, now: T - 61 * M }).join(), /not started/));
  test('rejected at close time', () => assert.match(validateBid(good, { ...ctx, now: T }).join(), /closed/));
  test('accepted within extended close', () => {
    assert.deepEqual(validateBid(good, { ...ctx, rfq: rfq({ current_close_at: T + 5 * M }), now: T + M }), []);
  });
  test('negative charges rejected', () => assert.match(validateBid({ ...good, origin_charges: -1 }, ctx).join(), /Origin charges must be 0 or more/));
  test('zero total rejected', () => {
    assert.match(validateBid({ ...good, freight_charges: 0, origin_charges: 0, destination_charges: 0 }, ctx).join(), /greater than 0/);
  });
  test('transit time must be a positive integer', () => assert.match(validateBid({ ...good, transit_time_days: 0 }, ctx).join(), /Transit/));
  test('validity in the past rejected', () => assert.match(validateBid({ ...good, quote_validity: '2026-12-07' }, ctx).join(), /past/));
  test('supplier must undercut own previous bid', () => {
    assert.match(validateBid(good, { ...ctx, previous: { total_amount: 115 } }).join(), /lower than your current bid/);
    assert.deepEqual(validateBid(good, { ...ctx, previous: { total_amount: 115.01 } }), []);
  });
  test('missing names rejected', () => assert.equal(validateBid({ ...good, supplier_name: '', carrier_name: undefined }, ctx).length, 2));
});
