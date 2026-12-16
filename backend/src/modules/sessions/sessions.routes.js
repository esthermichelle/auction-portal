import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { requireActiveAccount } from '../../middlewares/requireActiveAccount.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { paginationQuerySchema } from '../../utils/common.schema.js';
import {
  createSessionSchema,
  sessionParamsSchema,
  addListingSchema,
  cancelSessionSchema,
} from './sessions.schema.js';
import {
  createSession,
  createListing,
  getSessions,
  getSessionDetails,
  getManagementSessions,
  getManagementSessionDetails,
  submitSession,
  approveSession,
  cancelSession,
} from './sessions.controller.js';

export const sessionsRouter = Router();

sessionsRouter.post(
  '/',
  authenticate,
  requireRole('SELLER'),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({ body: createSessionSchema }),
  createSession,
);
sessionsRouter.post(
  '/:id/listings',
  authenticate,
  requireRole('SELLER'),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: addListingSchema }),
  createListing,
);
sessionsRouter.post(
  '/:id/submit',
  authenticate,
  requireRole('SELLER'),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  submitSession,
);
sessionsRouter.post(
  '/:id/approve',
  authenticate,
  requireRole('ADMIN'),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  approveSession,
);
sessionsRouter.post(
  '/:id/cancel',
  authenticate,
  requireRole('ADMIN'),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: cancelSessionSchema }),
  cancelSession,
);

sessionsRouter.get(
  '/manage',
  authenticate,
  requireRole('SELLER', 'ADMIN'),
  validateRequest({ query: paginationQuerySchema }),
  getManagementSessions,
);
sessionsRouter.get(
  '/manage/:id',
  authenticate,
  requireRole('SELLER', 'ADMIN'),
  validateRequest({ params: sessionParamsSchema }),
  getManagementSessionDetails,
);
sessionsRouter.get(
  '/',
  validateRequest({ query: paginationQuerySchema }),
  getSessions,
);
sessionsRouter.get(
  '/:id',
  validateRequest({ params: sessionParamsSchema }),
  getSessionDetails,
);
