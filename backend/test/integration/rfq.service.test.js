// Module tests: service + real Postgres (in-memory PGlite) + controllable clock. Covers full auction lifecycles.
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../../src/services/rfq.service.js';
import { ValidationError, NotFoundError } from '../../src/utils/errors.js';

const M = 60_000;
const T = Date.parse('2026-12-08T18:00:00Z'); // 6:00 PM close
let now, svc;
const at = (t) => { now = t; };
const quote = (supplier_name, total, o = {}) => ({
  supplier_name, carrier_name: `${supplier_name} Carrier`, freight_charges: total, origin_charges: 0, destination_charges: 0,
  transit_time_days: 2, quote_validity: '2026-12-31', ...o,
});
const create = (o = {}) => svc.createRfq({
  name: 'Lane', reference_id: `R-${Math.random()}`, pickup_date: '2026-12-20',
  bid_start_at: T - 60 * M, bid_close_at: T, forced_close_at: T + 15 * M,
  trigger_window_minutes: 10, extension_minutes: 5, trigger_type: 'BID_RECEIVED', ...o,
});

// One in-memory Postgres (PGlite) for the file, emptied before each test.
before(async () => { svc = await createService({ url: process.env.TEST_DATABASE_URL, clock: () => now }); });
beforeEach(async () => { now = T - 2 * 60 * M; await svc.reset(); });
after(() => svc.close());

describe('createRfq', () => {
  test('stores RFQ; current close starts at bid close; logs creation', async () => {
    const r = await create({ reference_id: 'RFQ-1' });
    assert.equal(r.current_close_at, T);
    assert.equal(r.status, 'Scheduled');
    assert.equal(r.activity.length, 1);
    assert.equal(r.activity[0].type, 'RFQ_CREATED');
    assert.match(r.activity[0].message, /X=10 min, Y=5 min/);
  });
  test('accepts ISO date strings and numeric strings from forms', async () => {
    const r = await svc.createRfq({
      name: 'Form', reference_id: 'F1', pickup_date: '2026-12-20', bid_start_at: '2026-12-08T17:00:00Z',
      bid_close_at: '2026-12-08T18:00:00Z', forced_close_at: '2026-12-08T18:30:00Z',
      trigger_window_minutes: '10', extension_minutes: '5', trigger_type: 'L1_CHANGE',
    });
    assert.equal(r.bid_close_at, T);
    assert.equal(r.trigger_window_minutes, 10);
  });
  test('duplicate reference id rejected', async () => {
    await create({ reference_id: 'DUP' });
    await assert.rejects(() => create({ reference_id: 'DUP' }), (e) => e instanceof ValidationError && /already exists/.test(e.message));
  });
  test('forced close <= bid close rejected', async () => {
    await assert.rejects(() => create({ forced_close_at: T }), ValidationError);
  });
  test('close time in the past rejected', async () => {
    at(T + 1);
    await assert.rejects(() => create(), /must be in the future/);
  });
  test('unknown RFQ -> NotFoundError', () => assert.rejects(() => svc.getRfq(999), NotFoundError));
});

describe('submitBid basics', () => {
  test('rejects bid before start and after close', async () => {
    const r = await create();
    await assert.rejects(() => svc.submitBid(r.id, quote('A', 100)), /not started/);
    at(T);
    await assert.rejects(() => svc.submitBid(r.id, quote('A', 100)), /closed/);
  });
  test('ranking L1..Ln, details page data, supplier upsert (case-insensitive)', async () => {
    const r = await create();
    at(T - 50 * M); await svc.submitBid(r.id, quote('A', 300));
    at(T - 49 * M); await svc.submitBid(r.id, quote('B', 100));
    at(T - 48 * M); await svc.submitBid(r.id, quote('C', 200));
    at(T - 47 * M); await svc.submitBid(r.id, quote('a', 50)); // same supplier "A"
    const d = await svc.getRfq(r.id);
    assert.deepEqual(d.ranking.map((x) => [x.supplier_name, x.rank, x.total_amount]), [['A', 1, 50], ['B', 2, 100], ['C', 3, 200]]);
    assert.equal(d.bids.length, 4);
    assert.equal(d.supplier_count, 3);
    assert.equal(d.lowest_bid, 50);
    assert.equal(d.lowest_bidder, 'A');
    assert.equal(d.ranking[0].carrier_name, 'a Carrier');
    assert.equal(d.ranking[0].quote_validity, '2026-12-31');
  });
  test('supplier cannot raise or repeat own price', async () => {
    const r = await create();
    at(T - 50 * M); await svc.submitBid(r.id, quote('A', 100));
    await assert.rejects(() => svc.submitBid(r.id, quote('A', 100)), /lower than your current bid/);
    await assert.rejects(() => svc.submitBid(r.id, quote('A', 120)), /lower than your current bid/);
  });
  test('failed bid leaves no trace (transaction rollback)', async () => {
    const r = await create();
    at(T - 50 * M);
    await assert.rejects(() => svc.submitBid(r.id, quote('A', -5)));
    const d = await svc.getRfq(r.id);
    assert.equal(d.bids.length, 0);
    assert.equal(d.activity.length, 1);
  });
  test('total = freight + origin + destination', async () => {
    const r = await create();
    at(T - 50 * M);
    const out = await svc.submitBid(r.id, quote('A', 0, { freight_charges: 1000, origin_charges: 150.25, destination_charges: 49.75 }));
    assert.equal(out.rfq.lowest_bid, 1200);
  });
  test('bid outside trigger window does not extend', async () => {
    const r = await create();
    at(T - 11 * M);
    const out = await svc.submitBid(r.id, quote('A', 100));
    assert.equal(out.extension.extended, false);
    assert.equal(out.rfq.current_close_at, T);
  });
});

describe('extension scenarios (spec section 6)', () => {
  test('6.3a bid received at 5:55 -> 6:05, logged with reason', async () => {
    const r = await create();
    at(T - 5 * M);
    const out = await svc.submitBid(r.id, quote('A', 100));
    assert.equal(out.rfq.current_close_at, T + 5 * M);
    const ext = out.rfq.activity.find((a) => a.type === 'TIME_EXTENDED');
    assert.equal(ext.details.reason, 'Bid received');
    assert.equal(ext.details.from, T);
    assert.equal(ext.details.to, T + 5 * M);
    assert.match(ext.message, /18:00 UTC → 2026-12-08 18:05 UTC/);
  });
  test('6.3b rank change: improving without changing order does not extend; overtaking does', async () => {
    const r = await create({ trigger_type: 'ANY_RANK_CHANGE' });
    at(T - 30 * M); await svc.submitBid(r.id, quote('A', 100));
    at(T - 29 * M); await svc.submitBid(r.id, quote('B', 200));
    at(T - 3 * M);
    assert.equal((await svc.submitBid(r.id, quote('B', 150))).extension.extended, false);
    at(T - 2 * M); // 5:58 B underbids A
    const out = await svc.submitBid(r.id, quote('B', 90));
    assert.equal(out.extension.extended, true);
    assert.equal(out.rfq.current_close_at, T + 5 * M);
  });
  test('6.3c L1 change: only a new lowest bidder extends', async () => {
    const r = await create({ trigger_type: 'L1_CHANGE' });
    at(T - 30 * M); await svc.submitBid(r.id, quote('A', 100));
    at(T - 29 * M); await svc.submitBid(r.id, quote('B', 200));
    at(T - 5 * M); await svc.submitBid(r.id, quote('C', 150)); // L2 change only
    assert.equal((await svc.getRfq(r.id)).current_close_at, T);
    at(T - M); // 5:59 C becomes L1
    const out = await svc.submitBid(r.id, quote('C', 95));
    assert.equal(out.rfq.current_close_at, T + 5 * M);
    assert.equal(out.extension.reason, 'L1 changed (A → C)');
  });
  test('chained extensions are capped at forced close -> Force Closed', async () => {
    const r = await create({ forced_close_at: T + 12 * M });
    at(T - M); await svc.submitBid(r.id, quote('A', 100));        // -> 6:05
    at(T + 4 * M); await svc.submitBid(r.id, quote('B', 99));     // -> 6:10
    at(T + 9 * M);
    const out = await svc.submitBid(r.id, quote('A', 98));        // -> 6:15 proposed, capped 6:12
    assert.equal(out.rfq.current_close_at, T + 12 * M);
    assert.equal(out.extension.capped, true);
    assert.match(out.rfq.activity[0].message, /capped at forced close/);
    at(T + 11 * M);
    assert.equal((await svc.submitBid(r.id, quote('B', 97))).extension.reason, 'Already at forced close time');
    at(T + 12 * M);
    await assert.rejects(() => svc.submitBid(r.id, quote('A', 1)), /closed/);
    assert.equal((await svc.getRfq(r.id)).status, 'Force Closed');
    assert.equal((await svc.getRfq(r.id)).extension_count, 3);
  });
  test('extension lets a late bidder in that would otherwise be rejected', async () => {
    const r = await create();
    at(T - M); await svc.submitBid(r.id, quote('A', 100));
    at(T + 2 * M);
    await assert.doesNotReject(() => svc.submitBid(r.id, quote('B', 90)));
  });
  test('extended then quiet -> Closed (not Force Closed)', async () => {
    const r = await create();
    at(T - M); await svc.submitBid(r.id, quote('A', 100));
    at(T + 5 * M);
    assert.equal((await svc.getRfq(r.id)).status, 'Closed');
  });
  test('invariant: under random bidding, close time stays within [bid_close, forced_close]', async () => {
    for (const trigger_type of ['BID_RECEIVED', 'ANY_RANK_CHANGE', 'L1_CHANGE']) {
      at(T - 120 * M);
      const r = await create({ trigger_type, forced_close_at: T + 20 * M });
      const prices = { A: 1000, B: 1000, C: 1000, D: 1000 };
      for (let t = T - 15 * M; t < T + 25 * M; t += 20_000) {
        at(t);
        const s = 'ABCD'[Math.floor(Math.random() * 4)];
        prices[s] -= 1 + Math.floor(Math.random() * 20);
        try { await svc.submitBid(r.id, quote(s, prices[s])); } catch (e) { assert.match(e.message, /closed/); }
        const d = await svc.getRfq(r.id);
        assert.ok(d.current_close_at >= T && d.current_close_at <= T + 20 * M);
      }
    }
  });
});

describe('listing + activity log', () => {
  test('listing exposes the required columns', async () => {
    const r = await create({ reference_id: 'LIST-1' });
    at(T - 30 * M); await svc.submitBid(r.id, quote('A', 500));
    const [row] = (await svc.listRfqs());
    for (const k of ['name', 'reference_id', 'lowest_bid', 'current_close_at', 'forced_close_at', 'status']) assert.ok(k in row, k);
    assert.equal(row.lowest_bid, 500);
    assert.equal(row.status, 'Active');
  });
  test('activity log is newest-first and has bids + extensions with reasons', async () => {
    const r = await create();
    at(T - 30 * M); await svc.submitBid(r.id, quote('A', 100));
    at(T - 2 * M); await svc.submitBid(r.id, quote('B', 90));
    const types = (await svc.getRfq(r.id)).activity.map((a) => a.type);
    assert.deepEqual(types, ['TIME_EXTENDED', 'BID_SUBMITTED', 'BID_SUBMITTED', 'RFQ_CREATED']);
  });
});

describe('database constraints (defence in depth)', () => {
  test('DB rejects current_close beyond forced close even if code is bypassed', async () => {
    const r = await create();
    await assert.rejects(() => svc.query('UPDATE rfqs SET current_close_at = $1 WHERE id = $2', [T + 16 * M, r.id]), /check constraint/);
  });
  test('DB rejects forced close <= bid close', async () => {
    await assert.rejects(() => svc.query(`INSERT INTO rfqs (reference_id, name, pickup_date, bid_start_at, bid_close_at, current_close_at, forced_close_at, trigger_window_minutes, extension_minutes, trigger_type, created_at)
      VALUES ('x','x','2026-12-12', 1, 10, 10, 10, 5, 5, 'BID_RECEIVED', 0)`), /check constraint/);
  });
});

describe('demo data', () => {
  test('demo service has one auction in every status and runs on real time afterwards', async () => {
    const { createDemoService } = await import('../../src/db/seed.js');
    const demo = await createDemoService();
    assert.deepEqual((await demo.listRfqs()).map((r) => r.status).sort(), ['Active', 'Closed', 'Force Closed', 'Scheduled']);
    assert.ok(Math.abs((await demo.getRfq(1)).server_time - Date.now()) < 5000);
    await demo.close();
  });
});

describe('demo data lifetime', () => {
  test('an Active and a Scheduled auction remain 22h59m after seeding', async () => {
    const { seedDemo } = await import('../../src/db/seed.js');
    const seededAt = Date.now();
    let fake = null;
    const demo = await createService({ clock: () => fake ?? seededAt + 23 * 60 * M - M });
    await seedDemo(demo, (t) => { fake = t; });
    const statuses = (await demo.listRfqs()).map((r) => r.status);
    assert.ok(statuses.includes('Active') && statuses.includes('Scheduled'), statuses.join());
    await demo.close();
  });
});

describe('success metrics', () => {
  test('an extended auction is measured against a non-extended one', async () => {
    const ext = await create();
    at(T - 30 * M); await svc.submitBid(ext.id, quote('A', 1000));
    at(T - 2 * M); await svc.submitBid(ext.id, quote('B', 950)); // in window -> close moves to 6:05
    at(T + 2 * M); await svc.submitBid(ext.id, quote('A', 900)); // only possible thanks to the extension
    at(T - 120 * M);
    const plain = await create();
    at(T - 30 * M); await svc.submitBid(plain.id, quote('X', 1000));

    const m = await svc.metrics();
    const e = m.rfqs.find((r) => r.id === ext.id);
    assert.deepEqual([e.bid_count, e.bids_after_original_close, e.lowest_bid, e.saved_after_original_close_pct], [3, 1, 900, 5.26]);
    assert.equal(m.extended.avg_bids_per_rfq, 3);
    assert.equal(m.not_extended.avg_bids_per_rfq, 1);
  });
});
