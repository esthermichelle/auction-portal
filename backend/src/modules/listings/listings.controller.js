import { getPublicListing } from './listings.service.js';

export async function getListingDetails(req, res) {
  const listing = await getPublicListing(req.validated.params.listingId);
  res.status(200).json(listing);
}
