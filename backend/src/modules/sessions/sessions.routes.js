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
  sessionListingParamsSchema,
  updateSessionSchema,
  addListingSchema,
  updateListingSchema,
  cancelSessionSchema,
  returnSessionSchema,
  suspendSessionSchema,
  resumeSessionSchema,
  extendSessionSchema,
} from './sessions.schema.js';
import {
  createSession,
  updateSession,
  deleteSession,
  createListing,
  updateListing,
  deleteListing,
  getSessions,
  getSessionDetails,
  getManagementSessions,
  getManagementSessionDetails,
  submitSession,
  approveSession,
  returnSession,
  joinSessionMonitor,
  leaveSessionMonitor,
  suspendSession,
  resumeSession,
  extendSession,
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

//lets a seller Edit any of his draft session's settings
sessionsRouter.patch(
  '/:id',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: updateSessionSchema }),
  updateSession,
);

sessionsRouter.delete(
  '/:id',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  deleteSession,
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

//Edit a draft listing's pricing
sessionsRouter.patch(
  '/:id/listings/:listingId',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({
    params: sessionListingParamsSchema,
    body: updateListingSchema,
  }),
  updateListing,
);

//Remove a lot from a draft session
//hard-deleting that draft listing row and flipping its lot back to AVAILABLE
sessionsRouter.delete(
  '/:id/listings/:listingId',
  authenticate,
  requireRole('SELLER'),
  verifyCsrf,
  validateRequest({ params: sessionListingParamsSchema }),
  deleteListing,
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

//Return session from PENDING_APPROVAL => DRAFT for seller edits
sessionsRouter.post(
  '/:id/return',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: returnSessionSchema }),
  returnSession,
);

//Admin session monitoring (join / leave)
sessionsRouter.post(
  '/:id/monitors',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  joinSessionMonitor,
);

sessionsRouter.delete(
  '/:id/monitors',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema }),
  leaveSessionMonitor,
);

//Live incident controls endpoints: suspend,
sessionsRouter.post(
  '/:id/suspend',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: suspendSessionSchema }),
  suspendSession,
);

//resume (SUSPENDED -> LIVE)
sessionsRouter.post(
  '/:id/resume',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: resumeSessionSchema }),
  resumeSession,
);

//extend end_time
sessionsRouter.patch(
  '/:id/extend',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: extendSessionSchema }),
  extendSession,
);

sessionsRouter.post(
  '/:id/cancel',
  authenticate,
  requireRole('ADMIN'),
  verifyCsrf,
  validateRequest({ params: sessionParamsSchema, body: cancelSessionSchema }),
  cancelSession,
);

//admin? returns all sellers' sessions
//seller? returns only his own sessions
//get a list of all sessions: SCHEDULED, LIVE, SUSPENDED, CLOSED, CANCELLED, DRAFT, PENDING_APPROVAL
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

//returns all sessions of status: SCHEDULED, LIVE, SUSPENDED, CLOSED, CANCELLED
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
