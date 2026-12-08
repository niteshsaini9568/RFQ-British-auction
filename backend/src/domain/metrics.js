// Success metrics (assignment section 4). Pure: computed from RFQ summaries and their bids.
import { rankBids } from './auction.js';

const round2 = (n) => Math.round(n * 100) / 100;
const average = (xs) => (xs.length ? round2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const dropPct = (from, to) => (from && to != null ? round2((100 * (from - to)) / from) : null);
const known = (xs) => xs.filter((x) => x != null);

/**
 * Bids per RFQ and price improvement, extended vs non-extended auctions.
 * @param rfqs listRfqs() rows (need id, bid_close_at, extension_count, status)
 * @param bids every bid, oldest first
 */
export function computeMetrics(rfqs, bids) {
  const bidsByRfq = Map.groupBy(bids, (b) => b.rfq_id);

  const rows = rfqs.map((rfq) => {
    const list = bidsByRfq.get(rfq.id) ?? [];
    const firstBid = list[0]?.total_amount ?? null;
    const lowestBid = rankBids(list)[0]?.total_amount ?? null;
    const lowestAtOriginalClose = rankBids(list.filter((b) => b.created_at < rfq.bid_close_at))[0]?.total_amount ?? null;
    return {
      id: rfq.id,
      reference_id: rfq.reference_id,
      name: rfq.name,
      status: rfq.status,
      extended: rfq.extension_count > 0,
      extension_count: rfq.extension_count,
      bid_count: list.length,
      bids_after_original_close: list.filter((b) => b.created_at >= rfq.bid_close_at).length,
      first_bid: firstBid,
      lowest_bid: lowestBid,
      price_drop_pct: dropPct(firstBid, lowestBid),
      saved_after_original_close_pct: rfq.extension_count > 0 ? dropPct(lowestAtOriginalClose, lowestBid) : null,
    };
  });

  const summary = (group) => ({
    rfqs: group.length,
    avg_bids_per_rfq: average(group.map((r) => r.bid_count)),
    avg_price_drop_pct: average(known(group.map((r) => r.price_drop_pct))),
  });
  const extended = rows.filter((r) => r.extended);

  return {
    extended: { ...summary(extended), avg_saved_after_original_close_pct: average(known(extended.map((r) => r.saved_after_original_close_pct))) },
    not_extended: summary(rows.filter((r) => !r.extended)),
    rfqs: rows,
  };
}
