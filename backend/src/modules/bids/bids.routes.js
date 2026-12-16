import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireActiveAccount } from '../../middlewares/requireActiveAccount.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { requireVerifiedBidder } from '../../middlewares/requireVerifiedBidder.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as controller from './bids.controller.js';
import {
  placeBidSchema,
  listingParamsSchema,
  bidHistoryQuerySchema,
} from './bids.schema.js';

export const bidsRouter = Router();

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

bidsRouter.post(
  '/:listingId/bids',
  noStore,
  authenticate,
  requireRole(USER_ROLES.BIDDER),
  requireActiveAccount,
  requireVerifiedBidder,
  verifyCsrf,
  (req, res, next) => req.app.locals.rateLimiters.placeBid(req, res, next),
  validateRequest({ params: listingParamsSchema, body: placeBidSchema }),
  controller.placeBid,
);

//Returns anonymized bid history
bidsRouter.get(
  '/:listingId/bids',
  noStore,
  validateRequest({
    params: listingParamsSchema,
    query: bidHistoryQuerySchema,
  }),
  controller.getBidHistory,
);
