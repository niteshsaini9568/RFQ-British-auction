// Integration tests: real HTTP server on an ephemeral port, real Express routes, in-memory DB, fake clock.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app.js';
import { createService } from '../../src/services/rfq.service.js';

const M = 60_000;
const T = Date.parse('2026-12-08T18:00:00Z');
let now = T - 120 * M;
let server, base, svc;

before(async () => {
  svc = await createService({ url: process.env.TEST_DATABASE_URL, clock: () => now });
  server = createApp(svc, { corsOrigins: ['https://rfq.example.app'] }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server.close(); await svc.close(); });

const call = async (method, path, body) => {
  const res = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const rfqBody = (o = {}) => ({
  name: 'Mumbai → Pune', reference_id: `API-${Math.random()}`, pickup_date: '2026-12-20',
  bid_start_at: new Date(T - 60 * M).toISOString(), bid_close_at: new Date(T).toISOString(), forced_close_at: new Date(T + 10 * M).toISOString(),
  trigger_window_minutes: 10, extension_minutes: 5, trigger_type: 'BID_RECEIVED', ...o,
});
const quote = (supplier_name, total) => ({
  supplier_name, carrier_name: 'C', freight_charges: total, origin_charges: 0, destination_charges: 0, transit_time_days: 1, quote_validity: '2026-12-31',
});

describe('API', () => {
  test('GET /health', async () => assert.equal((await call('GET', '/health')).body.ok, true));
  test('CORS: allowed origin gets headers and preflight, others do not', async () => {
    const allowed = await fetch(`${base}/rfqs`, { headers: { origin: 'https://rfq.example.app' } });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://rfq.example.app');
    const other = await fetch(`${base}/rfqs`, { headers: { origin: 'https://evil.example' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
    const preflight = await fetch(`${base}/rfqs`, { method: 'OPTIONS', headers: { origin: 'https://rfq.example.app', 'access-control-request-method': 'POST' } });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);
  });

  test('POST /rfqs 201 then GET /rfqs/:id', async () => {
    now = T - 120 * M;
    const c = await call('POST', '/rfqs', rfqBody({ reference_id: 'API-OK' }));
    assert.equal(c.status, 201);
    const g = await call('GET', `/rfqs/${c.body.id}`);
    assert.equal(g.status, 200);
    assert.equal(g.body.reference_id, 'API-OK');
    assert.equal(typeof g.body.server_time, 'number');
  });

  test('POST /rfqs 400 with every validation error listed', async () => {
    now = T - 120 * M;
    const r = await call('POST', '/rfqs', rfqBody({ name: '', forced_close_at: new Date(T).toISOString() }));
    assert.equal(r.status, 400);
    assert.ok(Array.isArray(r.body.errors));
    assert.ok(r.body.errors.some((e) => /RFQ name/.test(e)));
  });

  test('malformed JSON -> 400, not 500', async () => {
    assert.equal((await call('POST', '/rfqs', '{bad json')).status, 400);
  });
  test('unknown id -> 404, bad id -> 400, unknown route -> 404', async () => {
    assert.equal((await call('GET', '/rfqs/99999')).status, 404);
    assert.equal((await call('GET', '/rfqs/abc')).status, 400);
    assert.equal((await call('GET', '/nope')).status, 404);
    assert.equal((await call('POST', '/rfqs/99999/bids', quote('A', 1))).status, 404);
  });

  test('full flow: bid -> extension -> listing -> metrics', async () => {
    now = T - 120 * M;
    const { body: rfq } = await call('POST', '/rfqs', rfqBody());
    now = T - 30 * M;
    assert.equal((await call('POST', `/rfqs/${rfq.id}/bids`, quote('A', 500))).status, 201);
    now = T - M;
    const b = await call('POST', `/rfqs/${rfq.id}/bids`, quote('B', 450));
    assert.equal(b.status, 201);
    assert.equal(b.body.rank, 1);
    assert.equal(b.body.extension.extended, true);
    assert.equal(b.body.rfq.current_close_at, T + 5 * M);

    const bad = await call('POST', `/rfqs/${rfq.id}/bids`, quote('B', 460));
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /lower than your current bid/);

    const list = await call('GET', '/rfqs');
    const row = list.body.find((x) => x.id === rfq.id);
    assert.equal(row.lowest_bid, 450);
    assert.equal(row.status, 'Active');
    assert.equal(row.current_close_at, T + 5 * M);

    now = T + 10 * M;
    assert.equal((await call('GET', `/rfqs/${rfq.id}`)).body.status, 'Closed');
    const m = await call('GET', '/metrics');
    assert.equal(m.status, 200);
    assert.ok(m.body.rfqs.some((x) => x.id === rfq.id && x.extended && x.bid_count === 2));
  });

  test('concurrent bids are serialized: every bid recorded once, ranking consistent', async () => {
    now = T - 120 * M;
    const { body: rfq } = await call('POST', '/rfqs', rfqBody());
    now = T - 30 * M;
    const res = await Promise.all(Array.from({ length: 25 }, (_, i) => call('POST', `/rfqs/${rfq.id}/bids`, quote(`S${i}`, 1000 - i))));
    assert.ok(res.every((r) => r.status === 201));
    const d = (await call('GET', `/rfqs/${rfq.id}`)).body;
    assert.equal(d.bids.length, 25);
    assert.deepEqual(d.ranking.map((x) => x.rank), Array.from({ length: 25 }, (_, i) => i + 1));
    assert.equal(d.ranking[0].supplier_name, 'S24');
  });
});
