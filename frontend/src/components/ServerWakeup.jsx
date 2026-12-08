import { useEffect, useState } from 'react';
import { api } from '../api/client.js';

const RETRY_MS = 2000;
const SHOW_AFTER_MS = 400; // a server that is already awake answers before the loader appears (no flash)

/**
 * Shows a full-screen loader until the backend answers /api/health, then renders the app.
 * The backend only answers once its database is connected, so the app never opens against a sleeping server.
 */
export function ServerWakeup({ children }) {
  const [ready, setReady] = useState(false);
  const [startedAt] = useState(Date.now);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer;
    const check = () => api('/health').then(
      () => { if (!cancelled) setReady(true); },
      () => { if (!cancelled) timer = setTimeout(check, RETRY_MS); },
    );
    check();
    return () => { cancelled = true; clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (ready) return undefined;
    const tick = setInterval(() => setElapsed(Date.now() - startedAt), 250);
    return () => clearInterval(tick);
  }, [ready, startedAt]);

  if (ready) return children;
  if (elapsed < SHOW_AFTER_MS) return null;

  const seconds = Math.floor(elapsed / 1000);
  return (
    <main className="wakeup" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <h1>Connecting to the server…</h1>
      <p>The server sleeps when idle and takes up to a minute to start. This page opens automatically when it is ready.</p>
      {seconds >= 3 && <p className="wakeup-time">{seconds}s</p>}
    </main>
  );
}
