import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as controller from './lots.controller.js';

const idParams = z.object({
  id: z.coerce.number().int().positive(),
});

export const lotsRouter = Router();

lotsRouter.post(
  '/',
  authenticate,
  requireRole('SELLER', 'ADMIN'),
  controller.createLot,
);

lotsRouter.get(
  '/',
  authenticate,
  validateRequest({
    query: z.object({ status: z.string().optional() }),
  }),
  controller.listLots,
);

lotsRouter.get(
  '/:id',
  authenticate,
  validateRequest({ params: idParams }),
  controller.getLot,
);

lotsRouter.post(
  '/:id/withdraw',
  authenticate,
  requireRole('SELLER', 'ADMIN'),
  validateRequest({ params: idParams }),
  controller.withdrawLot,
);
