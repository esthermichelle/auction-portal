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
  userIdParamsSchema,
} from './users.schema.js';

// /api/users
export const usersRouter = Router();

usersRouter.use(authenticate);

// TODO: Implement GET /api/users (paginated Admin user directory) after confirming filter and response needs with the frontend team.

//full profile for any logged in user
// /me before /:userId so Express does not treat "me" as a :userId param.
usersRouter.get('/me', usersController.getMe);

//admin creates other admins
usersRouter.post(
  '/admins',
  requireRole(USER_ROLES.ADMIN),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({ body: createAdminBodySchema }),
  usersController.createAdmin,
);

//admin creates sellers
usersRouter.post(
  '/sellers',
  requireRole(USER_ROLES.ADMIN),
  requireActiveAccount,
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
