import { Router } from 'express';

import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import { validateRequest } from '../../middlewares/validateRequest.js';

import {
  createSessionSchema,
  sessionParamsSchema,
  addListingSchema,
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

// Seller: create a draft session
sessionsRouter.post(
  '/',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({ body: createSessionSchema }),
  createSession,
);

// Seller: add a listing to a draft
sessionsRouter.post(
  '/:id/listings',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({
    params: sessionParamsSchema,
    body: addListingSchema,
  }),
  createListing,
);

// Seller: submit session for approval
sessionsRouter.post(
  '/:id/submit',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  submitSession,
);

// Admin: approve session
sessionsRouter.post(
  '/:id/approve',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  approveSession,
);

// Admin: cancel session
sessionsRouter.post(
  '/:id/cancel',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  cancelSession,
);

// Protected management routes
sessionsRouter.get(
  '/manage',
  authenticate,
  requireRole('SELLER', 'ADMIN'),
  getManagementSessions,
);

sessionsRouter.get(
  '/manage/:id',
  authenticate,
  requireRole('SELLER', 'ADMIN'),
  validateRequest({ params: sessionParamsSchema }),
  getManagementSessionDetails,
);

// Public routes
sessionsRouter.get('/', getSessions);

sessionsRouter.get(
  '/:id',
  validateRequest({ params: sessionParamsSchema }),
  getSessionDetails,
);
