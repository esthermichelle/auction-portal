import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import * as lotsController from './lots.controller.js';
import {
  addLotItemBodySchema,
  createLotBodySchema,
  listLotsQuerySchema,
  lotIdParamsSchema,
  updateLotBodySchema,
} from './lots.schema.js';

// /api/lots
export const lotsRouter = Router();

lotsRouter.get(
  '/',
  validateRequest({ query: listLotsQuerySchema }),
  lotsController.listLots,
);

lotsRouter.get(
  '/:lotId',
  validateRequest({ params: lotIdParamsSchema }),
  lotsController.getLotById,
);

//creates a lot + its items
lotsRouter.post(
  '/',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({ body: createLotBodySchema }),
  lotsController.createLot,
);

lotsRouter.patch(
  '/:lotId',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({
    params: lotIdParamsSchema,
    body: updateLotBodySchema,
  }),
  lotsController.updateLotYard, //yardId is the only editable attribute
  //yardId lives on items, but we assumed that items in a lot share one yard
);

lotsRouter.delete(
  '/:lotId',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({ params: lotIdParamsSchema }),
  lotsController.deleteLot,
);

//appends 1 additional item to an already-existing lot
lotsRouter.post(
  '/:lotId/items',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({
    params: lotIdParamsSchema,
    body: addLotItemBodySchema,
  }),
  lotsController.addItemToLot,
);
