// Server wake-up: the app waits (with a loader) for a sleeping backend instead of showing errors.
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { ServerWakeup } from '../src/components/ServerWakeup.jsx';
import AuctionListPage from '../src/pages/AuctionListPage.jsx';
import { api, isServerUnavailable } from '../src/api/client.js';

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const down = { ok: false, status: 503, json: async () => { throw new Error('html'); } };
let fetchMock;
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('api client: unavailable server', () => {
  test('network failure -> status 0 with a readable message', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api('/rfqs')).rejects.toMatchObject({ status: 0, errors: ['Cannot reach the server. Please try again in a moment.'] });
  });
  test('only network errors and 5xx count as "server unavailable"', () => {
    expect([0, 502, 503].map((status) => isServerUnavailable({ status }))).toEqual([true, true, true]);
    expect([400, 404].map((status) => isServerUnavailable({ status }))).toEqual([false, false]);
  });
});

describe('ServerWakeup', () => {
  test('awake server: app renders without showing the loader', async () => {
    fetchMock.mockResolvedValue(ok({ ok: true }));
    render(<ServerWakeup><p>app</p></ServerWakeup>);
    expect(await screen.findByText('app')).toBeTruthy();
    expect(screen.queryByText(/Connecting to the server/)).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('/api/health', undefined);
  });
  test('sleeping server: loader with elapsed time, retries, then opens the app', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(down).mockResolvedValue(ok({ ok: true }));
    render(<ServerWakeup><p>app</p></ServerWakeup>);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole('status').textContent).toMatch(/Connecting to the server/);
    expect(screen.queryByText('app')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByText(/^\ds$/)).toBeTruthy(); // elapsed seconds
    expect(screen.queryByText('app')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(await screen.findByText('app')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('pages while the server is restarting', () => {
  test('list keeps loading (no error) on 503, then shows data when the server is back', async () => {
    fetchMock.mockResolvedValueOnce(down).mockResolvedValue(ok([]));
    render(<AuctionListPage />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.queryByRole('alert')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(await screen.findByText('No auctions yet')).toBeTruthy();
  });
});
