import { fileURLToPath } from 'node:url';

/** Runtime configuration, read once from the environment. See .env.example. */
export const config = {
  port: Number(process.env.PORT ?? 4000),
  isProduction: process.env.NODE_ENV === 'production',
  /** PostgreSQL connection string. When empty, a local embedded Postgres (PGlite) is used. */
  databaseUrl: process.env.DATABASE_URL || undefined,
  /** Folder for the embedded local database (development only). */
  localDataDir: fileURLToPath(new URL('../pgdata', import.meta.url)),
  /** Browser origins allowed to call the API, e.g. the Vercel frontend URL. */
  corsOrigins: (process.env.CORS_ORIGIN ?? '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean),
};
