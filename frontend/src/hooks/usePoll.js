import { useCallback, useEffect, useState } from 'react';
import { api, isServerUnavailable } from '../api/client.js';

/**
 * Fetches `path` now and every `ms` milliseconds so auctions stay live.
 * While the server is unavailable and nothing has loaded yet, `error` stays null so the page keeps its loading state
 * and the next poll retries.
 * ponytail: polling; switch to SSE/WebSocket if there are many concurrent viewers.
 */
export function usePoll(path, ms = 2000) {
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(() => api(path).then(
    (data) => setState({ data, error: null }),
    (e) => setState((s) => ({ ...s, error: isServerUnavailable(e) && !s.data ? null : e.message })),
  ), [path]);

  useEffect(() => {
    load();
    const timer = setInterval(load, ms);
    return () => clearInterval(timer);
  }, [load, ms]);

  return { ...state, reload: load };
}
