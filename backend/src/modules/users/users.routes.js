import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireActiveAccount } from '../../middlewares/requireActiveAccount.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import * as usersController from './users.controller.js';
import {
  createAdminBodySchema,
  createSellerBodySchema,
  listUsersQuerySchema,
  resubmitVerificationBodySchema,
  updateBidderVerificationBodySchema,
  updateUserStatusBodySchema,
  userIdParamsSchema,
} from './users.schema.js';

// /api/users
export const usersRouter = Router();

usersRouter.use(authenticate);

//admin views paginated user directory with optional filters and search
usersRouter.get(
  '/',
  requireRole(USER_ROLES.ADMIN),
  validateRequest({ query: listUsersQuerySchema }),
  usersController.listUsers,
);

// gets full profile for any logged in user
// /me before /:userId so Express does not treat "me" as a :userId param.
usersRouter.get('/me', usersController.getMe);

//bidder resubmits or fixes verification documents (resets status to PENDING)
usersRouter.patch(
  '/me/verification',
  requireRole(USER_ROLES.BIDDER),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({ body: resubmitVerificationBodySchema }),
  usersController.resubmitMyVerification,
);

//admin creates other admins
usersRouter.post(
  '/admins',
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({ body: createAdminBodySchema }),
  usersController.createAdmin,
);

//admin creates sellers
usersRouter.post(
  '/sellers',
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({ body: createSellerBodySchema }),
  usersController.createSeller,
);

//admin views certain user
usersRouter.get(
  '/:userId',
  requireRole(USER_ROLES.ADMIN),
  validateRequest({ params: userIdParamsSchema }),
  usersController.getUserById,
);

//admin transitions SELLER/BIDDER account status (blocks ADMIN targets)
usersRouter.patch(
  '/:userId/status',
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({
    params: userIdParamsSchema,
    body: updateUserStatusBodySchema,
  }),
  usersController.updateUserStatus,
);

//admin approves or rejects a bidder's verification
usersRouter.patch(
  '/:userId/verification',
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({
    params: userIdParamsSchema,
    body: updateBidderVerificationBodySchema,
  }),
  usersController.updateBidderVerification,
);
