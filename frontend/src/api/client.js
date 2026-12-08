/** Backend base URL. Empty in development, where Vite proxies /api to the local backend (see vite.config.js). */
const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/**
 * Calls the backend: GET without a body, POST (JSON) with one.
 * Throws an Error whose `errors` holds every message the server returned.
 */
export async function api(path, body) {
  const res = await fetch(`${API_URL}/api${path}`, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data.error ?? `Request failed (${res.status})`;
    throw Object.assign(new Error(message), { errors: data.errors ?? [message] });
  }
  return data;
}
