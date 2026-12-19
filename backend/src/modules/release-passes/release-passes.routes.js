import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import * as controller from './release-passes.controller.js';
import {
  listMyReleasePassesQuerySchema,
  releasePassListingParamsSchema,
  verifyReleasePassParamsSchema,
} from './release-passes.schema.js';

// Mounted at /api because endpoints span /listings, /users/me, and /release-passes.
export const releasePassesRouter = Router();

releasePassesRouter.post(
  '/listings/:listingId/release-pass',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({ params: releasePassListingParamsSchema }),
  controller.issueReleasePass,
);

// Deliberately omits requireActiveAccount so DEFAULTED bidders can still
// retrieve release passes for already-PAID lots.
releasePassesRouter.get(
  '/listings/:listingId/release-pass',
  authenticate,
  requireRole(USER_ROLES.BIDDER, USER_ROLES.SELLER, USER_ROLES.ADMIN),
  validateRequest({ params: releasePassListingParamsSchema }),
  controller.getListingReleasePass,
);

// Same access as the JSON route above, as an Arabic PDF download.
releasePassesRouter.get(
  '/listings/:listingId/release-pass/pdf',
  authenticate,
  requireRole(USER_ROLES.BIDDER, USER_ROLES.SELLER, USER_ROLES.ADMIN),
  validateRequest({ params: releasePassListingParamsSchema }),
  controller.getListingReleasePassPdf,
);

releasePassesRouter.get(
  '/users/me/release-passes',
  authenticate,
  requireRole(USER_ROLES.BIDDER),
  validateRequest({ query: listMyReleasePassesQuerySchema }),
  controller.getMyReleasePasses,
);

releasePassesRouter.get(
  '/release-passes/verify/:code',
  authenticate,
  requireRole(USER_ROLES.SELLER, USER_ROLES.ADMIN),
  validateRequest({ params: verifyReleasePassParamsSchema }),
  controller.verifyReleasePass,
);
