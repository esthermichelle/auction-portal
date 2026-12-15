import { Router } from 'express';

import { authenticate } from '../../middlewares/authenticate.js';
import { requireActiveAccount } from '../../middlewares/requireActiveAccount.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import { validateRequest } from '../../middlewares/validateRequest.js';

import * as bidsController from './bids.controller.js';

import {
  placeBidSchema,
  listingParamsSchema,
  bidHistoryQuerySchema,
} from './bids.schema.js';

export const bidsRouter = Router();

// Auction prices change frequently.
bidsRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Place a new bid.
bidsRouter.post(
  '/',
  authenticate,
  requireRole('BIDDER'),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({
    body: placeBidSchema,
  }),
  bidsController.placeBid,
);

// Public current highest bid.
bidsRouter.get(
  '/listings/:id/current',
  validateRequest({
    params: listingParamsSchema,
  }),
  bidsController.getCurrentBid,
);

// Public bid history.
bidsRouter.get(
  '/listings/:id/history',
  validateRequest({
    params: listingParamsSchema,
    query: bidHistoryQuerySchema,
  }),
  bidsController.getBidHistory,
);
