import { Router } from 'express';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { getListingDetails } from './listings.controller.js';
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
