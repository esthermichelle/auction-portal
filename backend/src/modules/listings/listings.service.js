import { AppError } from '../../errors/AppError.js';
import * as lotsRepository from '../lots/lots.repository.js';
import * as listingsRepository from './listings.repository.js';

export async function getPublicListing(listingId) {
  const listing = await listingsRepository.findPublicListingById(listingId);
  if (!listing) {
    throw new AppError(404, 'Auction listing not found');
  }

  const lot = await lotsRepository.findLotById(listing.lotId);

  return {
    listingId: listing.listingId,
    sessionId: listing.sessionId,
    lotId: listing.lotId,
    startingPrice: listing.startingPrice,
    minBidIncrement: listing.minBidIncrement,
    listingStatus: listing.listingStatus,
    winningPrice: listing.winningPrice,
    winDate: listing.winDate,
    approvalStatus: listing.approvalStatus,
    session: listing.session,
    lot,
    bidSummary: listing.bidSummary,
  };
}
