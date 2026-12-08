/** Backend base URL. Empty in development, where Vite proxies /api to the local backend (see vite.config.js). */
const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/**
 * Calls the backend: GET without a body, POST (JSON) with one.
 * Throws an Error with `status` (0 = no response) and `errors`, every message the server returned.
 */
export async function api(path, body) {
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, body === undefined ? undefined : {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    const message = 'Cannot reach the server. Please try again in a moment.';
    throw Object.assign(new Error(message), { status: 0, errors: [message] });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data.error ?? `Request failed (${res.status})`;
    throw Object.assign(new Error(message), { status: res.status, errors: data.errors ?? [message] });
  }
  return data;
}

/** True when the server is unreachable or restarting (e.g. a sleeping free-tier host), so retrying makes sense. */
export const isServerUnavailable = (error) => error.status === 0 || error.status >= 500;
