import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';

/**
 * Fetches `path` now and every `ms` milliseconds so auctions stay live.
 * ponytail: polling; switch to SSE/WebSocket if there are many concurrent viewers.
 */
export function usePoll(path, ms = 2000) {
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(() => api(path).then(
    (data) => setState({ data, error: null }),
    (e) => setState((s) => ({ ...s, error: e.message })),
  ), [path]);

  useEffect(() => {
    load();
    const timer = setInterval(load, ms);
    return () => clearInterval(timer);
  }, [load, ms]);

  return { ...state, reload: load };
}
