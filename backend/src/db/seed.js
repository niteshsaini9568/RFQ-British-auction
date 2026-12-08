// Demo data. Uses a fake clock to "replay" bids at past times, so the demo shows extensions and every status.
// `svc` must use a clock that returns the time passed to `setNow` (null = real time).
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { createService } from '../services/rfq.service.js';

export async function seedDemo(svc, setNow) {
  const M = 60_000;
  const H = 60 * M;
  const day = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  const quote = (supplier_name, total, extra = {}) => ({
    supplier_name, carrier_name: `${supplier_name} Logistics`, freight_charges: total * 0.7, origin_charges: total * 0.2,
    destination_charges: total * 0.1, transit_time_days: 4, quote_validity: day(30), ...extra,
  });
  const at = async (t, fn) => { setNow(t); return fn(); };

  const real = Date.now();

  // 1) Closed in the past after being extended twice (L1 trigger)
  const t0 = real - 3 * 60 * M;
  const a = await at(t0 - M, () => svc.createRfq({
    name: 'Mumbai → Delhi FTL (20 tons)', reference_id: 'RFQ-1001', pickup_date: day(5),
    bid_start_at: t0, bid_close_at: t0 + 60 * M, forced_close_at: t0 + 80 * M,
    trigger_window_minutes: 10, extension_minutes: 5, trigger_type: 'L1_CHANGE',
  }));
  await at(t0 + 5 * M, () => svc.submitBid(a.id, quote('Alpha', 52000)));
  await at(t0 + 20 * M, () => svc.submitBid(a.id, quote('Bravo', 50500)));
  await at(t0 + 52 * M, () => svc.submitBid(a.id, quote('Charlie', 49800)));  // L1 change in window → extend to +65
  await at(t0 + 61 * M, () => svc.submitBid(a.id, quote('Alpha', 49000)));    // L1 change → +70
  await at(t0 + 66 * M, () => svc.submitBid(a.id, quote('Bravo', 49500)));    // no L1 change → no extension

  // 2) Force closed: kept extending until capped at forced close (any-bid trigger)
  const t1 = real - 2 * 60 * M;
  const b = await at(t1 - M, () => svc.createRfq({
    name: 'Chennai Port → Bengaluru (40ft container)', reference_id: 'RFQ-1002', pickup_date: day(7),
    bid_start_at: t1, bid_close_at: t1 + 30 * M, forced_close_at: t1 + 40 * M,
    trigger_window_minutes: 5, extension_minutes: 4, trigger_type: 'BID_RECEIVED',
  }));
  await at(t1 + 2 * M, () => svc.submitBid(b.id, quote('Delta', 30000)));
  await at(t1 + 27 * M, () => svc.submitBid(b.id, quote('Echo', 29500)));     // → +34
  await at(t1 + 31 * M, () => svc.submitBid(b.id, quote('Delta', 29000)));    // → +38
  await at(t1 + 36 * M, () => svc.submitBid(b.id, quote('Echo', 28700)));     // → +40 (capped)

  // 3) Live auction: stays open for 23 hours (forced close at 24 h), X=5, Y=3, any rank change
  const d = await at(real - 30 * M, () => svc.createRfq({
    name: 'Ahmedabad → Kolkata Reefer', reference_id: 'RFQ-1003', pickup_date: day(10),
    bid_start_at: real - 20 * M, bid_close_at: real + 23 * H, forced_close_at: real + 24 * H,
    trigger_window_minutes: 5, extension_minutes: 3, trigger_type: 'ANY_RANK_CHANGE',
  }));
  await at(real - 15 * M, () => svc.submitBid(d.id, quote('Foxtrot', 64000)));
  await at(real - 8 * M, () => svc.submitBid(d.id, quote('Golf', 63000)));

  // 4) Scheduled auction: opens after the live one closes, so both statuses stay visible for a day
  await at(real, () => svc.createRfq({
    name: 'Delhi → Jaipur Express', reference_id: 'RFQ-1004', pickup_date: day(12),
    bid_start_at: real + 24 * H, bid_close_at: real + 26 * H, forced_close_at: real + 27 * H,
    trigger_window_minutes: 10, extension_minutes: 5, trigger_type: 'BID_RECEIVED',
  }));
  setNow(null);
}

/**
 * Service with demo data loaded when the database is empty (first start of a fresh database).
 * ponytail: if several instances start on an empty database at once, only the first seed succeeds (unique reference
 * IDs); run `npm run seed` as a deploy step instead if you scale out.
 */
export async function createDemoService(opts = {}) {
  let now = null;
  const svc = await createService({ ...opts, clock: () => now ?? Date.now() });
  if (await svc.isEmpty()) await seedDemo(svc, (t) => { now = t; });
  return svc;
}

// `npm run seed`: wipe the database (DATABASE_URL, or the local PGlite folder) and load fresh demo data.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let now = null;
  const svc = await createService({ url: config.databaseUrl, dataDir: config.localDataDir, clock: () => now ?? Date.now() });
  await svc.reset();
  await seedDemo(svc, (t) => { now = t; });
  for (const r of await svc.listRfqs()) console.log(`${r.reference_id}  ${r.status.padEnd(12)} bids=${r.bid_count} ext=${r.extension_count}`);
  await svc.close();
}
