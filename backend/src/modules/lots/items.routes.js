import { Router } from 'express';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as controller from './lots.controller.js';
import { idParams } from './idParam.js';

export const itemsRouter = Router();

itemsRouter.patch(
  '/:id',
  authenticate,
  requireRole('SELLER', 'ADMIN'),
  validateRequest({ params: idParams }),
  controller.updateItem,
);
