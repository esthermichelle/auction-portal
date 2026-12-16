import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
// import { requireActiveAccount } from '../../middlewares/requireActiveAccount.js';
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

// /api/sessions

//inserts session details
sessionsRouter.post(
  '/',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({ body: createSessionSchema }),
  createSession,
);

//Attach an AVAILABLE lot to a DRAFT session
sessionsRouter.post(
  '/:id/listings',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: addListingSchema }),
  createListing,
);

//updates session status: DRAFT -> PENDING_APPROVAL
//meaning: submit session for admin approval
sessionsRouter.post(
  '/:id/submit',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  submitSession,
);

//Move session from PENDING_APPROVAL => SCHEDULED
sessionsRouter.post(
  '/:id/approve',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  approveSession,
);

//
sessionsRouter.post(
  '/:id/cancel',
  authenticate,
  requireRole('ADMIN'),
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
