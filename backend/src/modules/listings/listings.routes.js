import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import {
  approveListingWinner,
  getListingDetails,
  rejectListingWinner,
} from './listings.controller.js';
import { listingParamsSchema } from './listings.schema.js';

export const listingsRouter = Router();

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

// /api/listings
listingsRouter.get(
  '/:listingId',
  noStore,
  validateRequest({ params: listingParamsSchema }),
  getListingDetails,
);

listingsRouter.post(
  '/:listingId/approve-winner',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({ params: listingParamsSchema }),
  approveListingWinner,
);

listingsRouter.post(
  '/:listingId/reject-winner',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({ params: listingParamsSchema }),
  rejectListingWinner,
);
