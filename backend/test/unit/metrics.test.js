// Unit tests: success metrics (assignment section 4).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeMetrics } from '../../src/domain/metrics.js';

const CLOSE = 1_000_000;
const rfq = (id, extension_count) => ({ id, reference_id: `R${id}`, name: `Lane ${id}`, status: 'Closed', bid_close_at: CLOSE, extension_count });
const bid = (id, rfq_id, supplier_id, total_amount, created_at) => ({ id, rfq_id, supplier_id, supplier_name: `S${supplier_id}`, total_amount, created_at });

describe('computeMetrics', () => {
  const rfqs = [rfq(1, 1), rfq(2, 0), rfq(3, 0)];
  const bids = [
    // RFQ 1, extended: 1000 -> 950 before the original close, 900 after it (won in the extension)
    bid(1, 1, 1, 1000, CLOSE - 300), bid(2, 1, 2, 950, CLOSE - 100), bid(3, 1, 1, 900, CLOSE + 50),
    // RFQ 2, not extended: 500 -> 490
    bid(4, 2, 1, 500, CLOSE - 300), bid(5, 2, 2, 490, CLOSE - 200),
  ]; // RFQ 3: no bids

  const m = computeMetrics(rfqs, bids);

  test('per-RFQ figures', () => {
    const [r1, r2, r3] = m.rfqs;
    assert.deepEqual(
      [r1.bid_count, r1.bids_after_original_close, r1.first_bid, r1.lowest_bid, r1.price_drop_pct, r1.saved_after_original_close_pct],
      [3, 1, 1000, 900, 10, 5.26],
    );
    assert.deepEqual([r2.price_drop_pct, r2.saved_after_original_close_pct, r2.extended], [2, null, false]);
    assert.deepEqual([r3.bid_count, r3.first_bid, r3.price_drop_pct], [0, null, null]);
  });
  test('extended vs not extended: bids per RFQ and price drop (RFQs without bids excluded from price averages)', () => {
    assert.deepEqual(m.extended, { rfqs: 1, avg_bids_per_rfq: 3, avg_price_drop_pct: 10, avg_saved_after_original_close_pct: 5.26 });
    assert.deepEqual(m.not_extended, { rfqs: 2, avg_bids_per_rfq: 1, avg_price_drop_pct: 2 });
  });
  test('no data -> nulls, no crash', () => {
    assert.deepEqual(computeMetrics([], []).extended, { rfqs: 0, avg_bids_per_rfq: null, avg_price_drop_pct: null, avg_saved_after_original_close_pct: null });
  });
});
