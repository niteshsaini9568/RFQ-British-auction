import { describe, test, expect, vi, afterEach } from 'vitest';
import { countdown, money, toLocalInput } from '../src/utils/format.js';
import { api } from '../src/api/client.js';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('countdown', () => {
  test.each([
    [-5, '0s'], [0, '0s'], [999, '0s'], [1000, '1s'], [59_000, '59s'], [60_000, '1m 00s'],
    [125_000, '2m 05s'], [3_600_000, '1h 00m 00s'], [3_725_000, '1h 02m 05s'],
  ])('%i ms -> %s', (ms, out) => expect(countdown(ms)).toBe(out));
});

describe('formatting', () => {
  test('money', () => {
    expect(money(null)).toBe('—');
    expect(money(1234567.5)).toBe('₹12,34,567.50');
    expect(money(0)).toBe('₹0.00');
  });
  test('toLocalInput round-trips through Date parsing', () => {
    const ms = new Date(2026, 11, 8, 18, 5).getTime();
    expect(toLocalInput(ms)).toBe('2026-12-08T18:05');
    expect(new Date(toLocalInput(ms)).getTime()).toBe(ms);
  });
});

describe('api client', () => {
  test('GET returns JSON', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ a: 1 }) });
    vi.stubGlobal('fetch', f);
    expect(await api('/x')).toEqual({ a: 1 });
    expect(f).toHaveBeenCalledWith('/api/x', undefined);
  });
  test('POST sends JSON body', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', f);
    await api('/x', { b: 2 });
    expect(f.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"b":2}' });
  });
  test('error responses throw with the server error list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'a; b', errors: ['a', 'b'] }) }));
    await expect(api('/x')).rejects.toMatchObject({ message: 'a; b', errors: ['a', 'b'] });
  });
  test('production: calls the backend at VITE_API_URL (trailing slash ignored)', async () => {
    vi.stubEnv('VITE_API_URL', 'https://rfq-api.onrender.com/');
    vi.resetModules();
    const { api: deployedApi } = await import('../src/api/client.js');
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', f);
    await deployedApi('/rfqs');
    expect(f).toHaveBeenCalledWith('https://rfq-api.onrender.com/api/rfqs', undefined);
  });
  test('non-JSON error body still throws a useful error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, json: async () => { throw new Error('html'); } }));
    await expect(api('/x')).rejects.toMatchObject({ message: 'Request failed (502)' });
  });
});
