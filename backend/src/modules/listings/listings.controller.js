import { env } from '../../config/env.js';
import {
  approveWinner,
  getPublicListing,
  listMyWins,
  rejectWinner,
} from './listings.service.js';

export async function getMyWins(req, res) {
  const result = await listMyWins(req.user.userId, req.validated.query);
  res.status(200).json(result);
}

export async function getListingDetails(req, res) {
  const listing = await getPublicListing(req.validated.params.listingId);
  res.status(200).json(listing);
}

export async function approveListingWinner(req, res) {
  const config = req.app.locals.config ?? env;
  const result = await approveWinner(
    req.user.userId,
    req.validated.params.listingId,
    config,
  );
  res.status(200).json(result);
}

export async function rejectListingWinner(req, res) {
  const result = await rejectWinner(
    req.user.userId,
    req.validated.params.listingId,
  );
  res.status(200).json(result);
}
