// Pure British-auction rules. No I/O, time is always passed in (ms epoch) so every rule is unit-testable.

export const TRIGGERS = {
  BID_RECEIVED: 'BID_RECEIVED', // any bid inside the trigger window
  ANY_RANK_CHANGE: 'ANY_RANK_CHANGE', // supplier ranking order changed
  L1_CHANGE: 'L1_CHANGE', // lowest bidder changed
};

export const TRIGGER_LABELS = {
  BID_RECEIVED: 'Bid received in last X minutes',
  ANY_RANK_CHANGE: 'Any supplier rank change in last X minutes',
  L1_CHANGE: 'Lowest bidder (L1) change in last X minutes',
};

export const STATUS = {
  SCHEDULED: 'Scheduled',
  ACTIVE: 'Active',
  CLOSED: 'Closed',
  FORCE_CLOSED: 'Force Closed',
};

const MIN = 60_000;
const money = (n) => Math.round(n * 100) / 100;

export const bidTotal = (b) => money(Number(b.freight_charges) + Number(b.origin_charges) + Number(b.destination_charges));

/**
 * Rank suppliers by their latest bid. Lower total wins; a tie goes to whoever reached that price first.
 * @param bids every bid of one RFQ, any order: {supplier_id, total_amount, created_at, id}
 * @returns latest bid per supplier, sorted, each with rank (1 = L1)
 */
export function rankBids(bids) {
  const latest = new Map();
  for (const b of bids) {
    const cur = latest.get(b.supplier_id);
    if (!cur || b.created_at > cur.created_at || (b.created_at === cur.created_at && b.id > cur.id)) latest.set(b.supplier_id, b);
  }
  return [...latest.values()]
    .sort((a, b) => a.total_amount - b.total_amount || a.created_at - b.created_at || a.id - b.id)
    .map((b, i) => ({ ...b, rank: i + 1 }));
}

const order = (ranked) => ranked.map((b) => b.supplier_id).join(',');

/** Did this activity satisfy the configured trigger? before/after are rankBids() output. */
export function isTriggered(trigger, before, after) {
  switch (trigger) {
    case TRIGGERS.BID_RECEIVED:
      return true;
    case TRIGGERS.ANY_RANK_CHANGE:
      // a new entrant counts: the ranking list itself changed
      return order(before) !== order(after);
    case TRIGGERS.L1_CHANGE:
      return (before[0]?.supplier_id ?? null) !== (after[0]?.supplier_id ?? null);
    default:
      throw new Error(`Unknown trigger: ${trigger}`);
  }
}

/**
 * Decide whether a bid placed at `now` extends the auction.
 * Extension is added to the current close time (6:00 -> 6:05) and is capped at the forced close time.
 * @returns {extended:false, reason} | {extended:true, newCloseAt, capped, reason}
 */
export function evaluateExtension({ rfq, now, before, after }) {
  const close = rfq.current_close_at;
  const windowStart = close - rfq.trigger_window_minutes * MIN;
  if (now < windowStart || now >= close) return { extended: false, reason: 'Outside trigger window' };
  if (!isTriggered(rfq.trigger_type, before, after)) return { extended: false, reason: 'Trigger condition not met' };
  if (close >= rfq.forced_close_at) return { extended: false, reason: 'Already at forced close time' };

  const proposed = close + rfq.extension_minutes * MIN;
  const newCloseAt = Math.min(proposed, rfq.forced_close_at);
  const capped = proposed > rfq.forced_close_at;
  return { extended: true, newCloseAt, capped, reason: describeTrigger(rfq.trigger_type, before, after) };
}

function describeTrigger(trigger, before, after) {
  if (trigger === TRIGGERS.L1_CHANGE) {
    const from = before[0]?.supplier_name ?? 'none';
    return `L1 changed (${from} → ${after[0].supplier_name})`;
  }
  if (trigger === TRIGGERS.ANY_RANK_CHANGE) return 'Supplier ranking changed';
  return 'Bid received';
}

/** Auction status at `now`. Force Closed = the auction ran all the way to its forced close time. */
export function auctionStatus(rfq, now) {
  if (now < rfq.bid_start_at) return STATUS.SCHEDULED;
  if (now < rfq.current_close_at) return STATUS.ACTIVE;
  return rfq.current_close_at >= rfq.forced_close_at ? STATUS.FORCE_CLOSED : STATUS.CLOSED;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Validate RFQ creation input (times are ms epoch). Returns a list of error messages; empty = valid. */
export function validateRfq(r) {
  const e = [];
  if (!r.name?.trim()) e.push('RFQ name is required');
  if (!r.reference_id?.trim()) e.push('Reference ID is required');
  const times = { bid_start_at: 'Bid start', bid_close_at: 'Bid close', forced_close_at: 'Forced bid close' };
  for (const [f, label] of Object.entries(times)) if (!isNum(r[f])) e.push(`${label} date & time is required`);
  if (!isDate(r.pickup_date)) e.push('Pickup / service date is required');
  if (e.length) return e;

  if (r.bid_close_at <= r.bid_start_at) e.push('Bid close time must be after bid start time');
  if (r.forced_close_at <= r.bid_close_at) e.push('Forced bid close time must be later than bid close time');

  if (!Number.isInteger(r.trigger_window_minutes) || r.trigger_window_minutes < 1) e.push('Trigger window (X) must be a whole number of minutes, 1 or more');
  if (!Number.isInteger(r.extension_minutes) || r.extension_minutes < 1) e.push('Extension duration (Y) must be a whole number of minutes, 1 or more');
  if (!Object.values(TRIGGERS).includes(r.trigger_type)) e.push('Choose an extension trigger');
  return e;
}

/** Validate a quote. `previous` is the supplier's own latest bid on this RFQ, if any. */
export function validateBid(b, { rfq, now, previous }) {
  const e = [];
  if (!b.supplier_name?.trim()) e.push('Supplier name is required');
  if (!b.carrier_name?.trim()) e.push('Carrier name is required');
  const charges = { freight_charges: 'Freight charges', origin_charges: 'Origin charges', destination_charges: 'Destination charges' };
  for (const [f, label] of Object.entries(charges)) if (!isNum(b[f]) || b[f] < 0) e.push(`${label} must be 0 or more`);
  if (!Number.isInteger(b.transit_time_days) || b.transit_time_days < 1) e.push('Transit time must be a whole number of days, 1 or more');
  if (!isDate(b.quote_validity)) e.push('Quote validity date is required');
  if (e.length) return e;

  if (bidTotal(b) <= 0) e.push('Total quote must be greater than 0');
  if (b.quote_validity < new Date(now).toISOString().slice(0, 10)) e.push('Quote validity cannot be in the past');
  if (now < rfq.bid_start_at) e.push('Bidding has not started yet');
  else if (now >= rfq.current_close_at) e.push('Bidding is closed');
  if (previous && bidTotal(b) >= previous.total_amount)
    e.push(`New bid must be lower than your current bid (₹${previous.total_amount})`);
  return e;
}
