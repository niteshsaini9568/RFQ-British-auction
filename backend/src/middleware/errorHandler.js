/** JSON 404 for unknown API routes. */
export function notFound(_req, res) {
  res.status(404).json({ error: 'Not found' });
}

/** Maps thrown errors to JSON responses. Unexpected errors are logged and hidden from the client. */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  const status = err.status ?? (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message, errors: err.errors });
}
