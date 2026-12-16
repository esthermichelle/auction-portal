import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import * as governmentBodiesController from './government-bodies.controller.js';
import {
  bodyIdParamsSchema,
  createGovernmentBodyBodySchema,
  listGovernmentBodiesQuerySchema,
  updateGovernmentBodyBodySchema,
} from './government-bodies.schema.js';

// /api/government-bodies
export const governmentBodiesRouter = Router();

governmentBodiesRouter.get(
  '/',
  validateRequest({ query: listGovernmentBodiesQuerySchema }),
  governmentBodiesController.listGovernmentBodies,
);

governmentBodiesRouter.get(
  '/:bodyId',
  validateRequest({ params: bodyIdParamsSchema }),
  governmentBodiesController.getGovernmentBodyById,
);

governmentBodiesRouter.post(
  '/',
  authenticate,
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({ body: createGovernmentBodyBodySchema }),
  governmentBodiesController.createGovernmentBody,
);

governmentBodiesRouter.patch(
  '/:bodyId',
  authenticate,
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({
    params: bodyIdParamsSchema,
    body: updateGovernmentBodyBodySchema,
  }),
  governmentBodiesController.updateGovernmentBody,
);

governmentBodiesRouter.delete(
  '/:bodyId',
  authenticate,
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({ params: bodyIdParamsSchema }),
  governmentBodiesController.deleteGovernmentBody,
);
