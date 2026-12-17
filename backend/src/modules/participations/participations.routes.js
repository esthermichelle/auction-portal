import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { requireActiveAccount } from '../../middlewares/requireActiveAccount.js';
import { requireVerifiedBidder } from '../../middlewares/requireVerifiedBidder.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { paginationQuerySchema } from '../../utils/common.schema.js';
import {
  listSessionParticipationsQuerySchema,
  participationParamsSchema,
} from './participations.schema.js';
import * as controller from './participations.controller.js';

// Mounted at /api because the module exposes both session and user resources.
export const participationsRouter = Router();

participationsRouter.post(
  '/sessions/:sessionId/register',
  authenticate,
  requireRole(USER_ROLES.BIDDER),
  requireActiveAccount,
  requireVerifiedBidder,
  verifyCsrf,
  validateRequest({ params: participationParamsSchema }),
  controller.register,
);

//Lets the signed-in Bidder check their own registration, and the main session details
participationsRouter.get(
  '/sessions/:sessionId/participation',
  authenticate,
  requireRole(USER_ROLES.BIDDER),
  validateRequest({ params: participationParamsSchema }),
  controller.getMyParticipation,
);

//Lists all sessions the signed-in Bidder has registered
participationsRouter.get(
  '/users/me/participations',
  authenticate,
  requireRole(USER_ROLES.BIDDER),
  validateRequest({ query: paginationQuerySchema }),
  controller.getMyParticipations,
);

//Lists all bidder participations for a session (Admin deposit refund view)
participationsRouter.get(
  '/sessions/:sessionId/participations',
  authenticate,
  requireRole(USER_ROLES.ADMIN),
  validateRequest({
    params: participationParamsSchema,
    query: listSessionParticipationsQuerySchema,
  }),
  controller.getSessionParticipations,
);
