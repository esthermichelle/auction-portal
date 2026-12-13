import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as controller from './lots.controller.js';

export const itemsRouter = Router();

itemsRouter.patch(
  '/:id',
  authenticate,
  requireRole('SELLER', 'ADMIN'),
  validateRequest({
    params: z.object({
      id: z.coerce.number().int().positive(),
    }),
  }),
  controller.updateItem,
);
