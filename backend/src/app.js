import express from 'express';
import { cors } from './middleware/cors.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { rfqRoutes } from './routes/rfq.routes.js';

/** Builds the Express app around a ready service (see services/rfq.service.js). */
export function createApp(service, { corsOrigins = [] } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors(corsOrigins));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: Date.now() }));
  app.use('/api/rfqs', rfqRoutes(service));
  app.get('/api/metrics', async (_req, res) => res.json(await service.metrics()));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
