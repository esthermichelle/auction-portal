import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import {
  approveListingWinner,
  getListingDetails,
  getMyWins,
  rejectListingWinner,
} from './listings.controller.js';
import {
  listingParamsSchema,
  listMyWinsQuerySchema,
} from './listings.schema.js';

// Mounted at /api because endpoints span /users/me/wins and /listings/*.
export const listingsRouter = Router();

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

// Deliberately omits requireActiveAccount and requireVerifiedBidder so
// DEFAULTED bidders retain read-only access and Dealers with expired tax cards
// can still view and settle won lots.
listingsRouter.get(
  '/users/me/wins',
  noStore,
  authenticate,
  requireRole(USER_ROLES.BIDDER),
  validateRequest({ query: listMyWinsQuerySchema }),
  getMyWins,
);

listingsRouter.get(
  '/listings/:listingId',
  noStore,
  validateRequest({ params: listingParamsSchema }),
  getListingDetails,
);

listingsRouter.post(
  '/listings/:listingId/approve-winner',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({ params: listingParamsSchema }),
  approveListingWinner,
);

listingsRouter.post(
  '/listings/:listingId/reject-winner',
  authenticate,
  requireRole(USER_ROLES.SELLER),
  verifyCsrf,
  validateRequest({ params: listingParamsSchema }),
  rejectListingWinner,
);
