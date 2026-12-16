import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import * as lotsController from './lots.controller.js';
import { itemIdParamsSchema, updateItemBodySchema } from './lots.schema.js';

// /api/items
export const itemsRouter = Router();

itemsRouter.patch(
  '/:itemId',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({
    params: itemIdParamsSchema,
    body: updateItemBodySchema,
  }),
  lotsController.updateItem,
);

itemsRouter.delete(
  '/:itemId',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({ params: itemIdParamsSchema }),
  lotsController.deleteItem,
);
