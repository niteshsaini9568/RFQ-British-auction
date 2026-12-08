import { readFileSync } from 'node:fs';
import { openDb } from '../db/client.js';
import {
  auctionStatus, bidTotal, evaluateExtension, rankBids, validateBid, validateRfq, TRIGGER_LABELS,
} from '../domain/auction.js';
import { computeMetrics } from '../domain/metrics.js';
import { NotFoundError, ValidationError } from '../utils/errors.js';

const SCHEMA = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');

const BIDS_SQL = `SELECT b.*, s.name AS supplier_name FROM bids b JOIN suppliers s ON s.id = b.supplier_id`;

/**
 * The whole application service (async, PostgreSQL). `clock` is injectable so tests control time.
 * Each bid runs in one transaction that locks the RFQ row (SELECT ... FOR UPDATE), so concurrent bids on the
 * same auction are serialized even across several server instances.
 * @param {{url?: string, dataDir?: string, clock?: () => number}} opts  url = Postgres connection string; else PGlite
 */
export async function createService({ url, dataDir, clock = () => Date.now() } = {}) {
  const db = await openDb({ url, dataDir });
  await db.exec(SCHEMA);

  const log = (q, rfqId, type, message, details, at) =>
    q('INSERT INTO activity_log (rfq_id, type, message, details, created_at) VALUES ($1, $2, $3, $4, $5)',
      [rfqId, type, message, details ? JSON.stringify(details) : null, at]);

  const getRow = async (q, id, lock = false) => {
    const { rows: [r] } = await q(`SELECT * FROM rfqs WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
    if (!r) throw new NotFoundError(`RFQ ${id} not found`);
    return r;
  };
  const bidsOf = async (q, rfqId) => (await q(`${BIDS_SQL} WHERE b.rfq_id = $1 ORDER BY b.created_at, b.id`, [rfqId])).rows;
  const extensionCount = async (q, rfqId) =>
    (await q("SELECT COUNT(*) AS n FROM activity_log WHERE rfq_id = $1 AND type = 'TIME_EXTENDED'", [rfqId])).rows[0].n;

  async function createRfq(input) {
    const r = normalizeRfq(input);
    const errors = validateRfq(r);
    if (!errors.length && r.bid_close_at <= clock()) errors.push('Bid close time must be in the future');
    if (errors.length) throw new ValidationError(errors);

    const now = clock();
    const duplicate = () => new ValidationError([`Reference ID "${r.reference_id}" already exists`]);
    try {
      const id = await db.tx(async (q) => {
        const { rows } = await q(`
          INSERT INTO rfqs (reference_id, name, pickup_date, bid_start_at, bid_close_at, current_close_at, forced_close_at,
            trigger_window_minutes, extension_minutes, trigger_type, created_at)
          VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (reference_id) DO NOTHING RETURNING id`,
          [r.reference_id, r.name, r.pickup_date, r.bid_start_at, r.bid_close_at, r.forced_close_at,
            r.trigger_window_minutes, r.extension_minutes, r.trigger_type, now]);
        if (!rows.length) throw duplicate();
        const { id } = rows[0];
        await log(q, id, 'RFQ_CREATED',
          `RFQ created. X=${r.trigger_window_minutes} min, Y=${r.extension_minutes} min, trigger: ${TRIGGER_LABELS[r.trigger_type]}`, null, now);
        return id;
      });
      return await getRfq(id);
    } catch (e) {
      throw e.code === '23505' ? duplicate() : e;
    }
  }

  async function submitBid(rfqId, input) {
    const b = normalizeBid(input);
    const out = await db.tx(async (q) => {
      const rfq = await getRow(q, rfqId, true); // row lock: one bid at a time per auction
      const now = clock();
      const all = await bidsOf(q, rfqId);
      const before = rankBids(all);
      const supplier = b.supplier_name
        ? (await q('SELECT * FROM suppliers WHERE lower(name) = lower($1)', [b.supplier_name])).rows[0] : null;
      const previous = supplier && before.find((x) => x.supplier_id === supplier.id);
      const errors = validateBid(b, { rfq, now, previous });
      if (errors.length) throw new ValidationError(errors);

      const supplierId = supplier?.id ?? (await q(`
        INSERT INTO suppliers (name) VALUES ($1)
        ON CONFLICT ((lower(name))) DO UPDATE SET name = suppliers.name RETURNING id`, [b.supplier_name])).rows[0].id;
      const total = bidTotal(b);
      const { rows: [{ id: bidId }] } = await q(`
        INSERT INTO bids (rfq_id, supplier_id, carrier_name, freight_charges, origin_charges, destination_charges,
          total_amount, transit_time_days, quote_validity, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [rfqId, supplierId, b.carrier_name, b.freight_charges, b.origin_charges, b.destination_charges,
          total, b.transit_time_days, b.quote_validity, now]);
      const after = rankBids([...all, { id: bidId, supplier_id: supplierId, supplier_name: b.supplier_name, total_amount: total, created_at: now }]);
      const rank = after.find((x) => x.supplier_id === supplierId).rank;

      await log(q, rfqId, 'BID_SUBMITTED', `${b.supplier_name} bid ${total.toFixed(2)} (now L${rank})`,
        { supplier: b.supplier_name, total, rank, previous: previous?.total_amount ?? null }, now);

      const ext = evaluateExtension({ rfq, now, before, after });
      if (ext.extended) {
        await q('UPDATE rfqs SET current_close_at = $1 WHERE id = $2', [ext.newCloseAt, rfqId]);
        await log(q, rfqId, 'TIME_EXTENDED',
          `Close time extended ${fmt(rfq.current_close_at)} → ${fmt(ext.newCloseAt)}. Reason: ${ext.reason}${ext.capped ? ' (capped at forced close time)' : ''}`,
          { from: rfq.current_close_at, to: ext.newCloseAt, reason: ext.reason, capped: ext.capped, trigger: rfq.trigger_type }, now);
      }
      return { bid_id: bidId, rank, extension: ext };
    });
    return { ...out, rfq: await getRfq(rfqId) };
  }

  function summarize(rfq, bids, extension_count, now) {
    const ranked = rankBids(bids);
    return {
      ...rfq,
      status: auctionStatus(rfq, now),
      lowest_bid: ranked[0]?.total_amount ?? null,
      lowest_bidder: ranked[0]?.supplier_name ?? null,
      bid_count: bids.length,
      supplier_count: ranked.length,
      extension_count,
    };
  }

  async function listRfqs() {
    const now = clock();
    const q = db.query;
    const [{ rows }, { rows: bids }, { rows: exts }] = await Promise.all([
      q('SELECT * FROM rfqs ORDER BY created_at DESC, id DESC'),
      q(`${BIDS_SQL} ORDER BY b.created_at, b.id`),
      q("SELECT rfq_id, COUNT(*) AS n FROM activity_log WHERE type = 'TIME_EXTENDED' GROUP BY rfq_id"),
    ]);
    const extBy = new Map(exts.map((e) => [e.rfq_id, e.n]));
    return rows.map((r) => summarize(r, bids.filter((b) => b.rfq_id === r.id), extBy.get(r.id) ?? 0, now));
  }

  async function getRfq(id) {
    const q = db.query;
    const rfq = await getRow(q, id);
    const [bids, ext, { rows: activity }] = await Promise.all([
      bidsOf(q, id), extensionCount(q, id),
      q('SELECT * FROM activity_log WHERE rfq_id = $1 ORDER BY created_at DESC, id DESC', [id]),
    ]);
    const now = clock();
    return { ...summarize(rfq, bids, ext, now), server_time: now, ranking: rankBids(bids), bids, activity };
  }

  /** Success metrics: bids per RFQ and price improvement, extended vs non-extended auctions. */
  async function metrics() {
    const [rfqs, { rows: bids }] = await Promise.all([listRfqs(), db.query(`${BIDS_SQL} ORDER BY b.created_at, b.id`)]);
    return computeMetrics(rfqs, bids);
  }

  const isEmpty = async () => (await db.query('SELECT 1 FROM rfqs LIMIT 1')).rows.length === 0;
  const reset = () => db.exec('TRUNCATE activity_log, bids, suppliers, rfqs RESTART IDENTITY');

  return { createRfq, submitBid, listRfqs, getRfq, metrics, isEmpty, reset, query: db.query, close: db.close };
}

const fmt = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
const str = (v) => (typeof v === 'string' ? v.trim() : v);
const num = (v) => (v === '' || v == null ? NaN : Number(v));
const time = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v ? Date.parse(v) : NaN);

function normalizeRfq(i = {}) {
  return {
    name: str(i.name), reference_id: str(i.reference_id), pickup_date: str(i.pickup_date),
    bid_start_at: time(i.bid_start_at), bid_close_at: time(i.bid_close_at), forced_close_at: time(i.forced_close_at),
    trigger_window_minutes: num(i.trigger_window_minutes), extension_minutes: num(i.extension_minutes), trigger_type: i.trigger_type,
  };
}

function normalizeBid(i = {}) {
  return {
    supplier_name: str(i.supplier_name), carrier_name: str(i.carrier_name),
    freight_charges: num(i.freight_charges), origin_charges: num(i.origin_charges), destination_charges: num(i.destination_charges),
    transit_time_days: num(i.transit_time_days), quote_validity: str(i.quote_validity),
  };
}
