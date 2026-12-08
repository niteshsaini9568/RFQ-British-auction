// One Postgres interface for both environments:
//  - DATABASE_URL set (production, e.g. Render Postgres): node-postgres pool.
//  - otherwise (local dev, tests): PGlite, real Postgres running in-process (dataDir = folder on disk, omitted = in-memory).
const INT8 = 20; // BIGINT columns hold ms timestamps and COUNT(*): return them as JS numbers

export async function openDb({ url, dataDir } = {}) {
  if (url) {
    const { default: pg } = await import('pg');
    pg.types.setTypeParser(INT8, Number);
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    return {
      query: (sql, params) => pool.query(sql, params),
      exec: (sql) => pool.query(sql),
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const out = await fn((sql, params) => c.query(sql, params));
          await c.query('COMMIT');
          return out;
        } catch (e) {
          await c.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          c.release();
        }
      },
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite(dataDir, { parsers: { [INT8]: Number } });
  return {
    query: (sql, params) => pg.query(sql, params),
    exec: (sql) => pg.exec(sql),
    tx: (fn) => pg.transaction((t) => fn((sql, params) => t.query(sql, params))),
    close: () => pg.close(),
  };
}
