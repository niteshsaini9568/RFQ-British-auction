import { Router } from 'express';

const parseId = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw Object.assign(new Error('Invalid RFQ id'), { status: 400 });
  return id;
};

/** /api/rfqs: auction listing, creation, details and bid submission. */
export function rfqRoutes(service) {
  const router = Router();
  router.get('/', async (_req, res) => res.json(await service.listRfqs()));
  router.post('/', async (req, res) => res.status(201).json(await service.createRfq(req.body)));
  router.get('/:id', async (req, res) => res.json(await service.getRfq(parseId(req))));
  router.post('/:id/bids', async (req, res) => res.status(201).json(await service.submitBid(parseId(req), req.body)));
  return router;
}
