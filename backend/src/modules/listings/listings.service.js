import {
  APPROVAL_STATUSES,
  LISTING_STATUSES,
  SESSION_STATUSES,
  USER_ACCOUNT_STATUSES,
} from '../../config/constants.js';
import { env } from '../../config/env.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import {
  buildPaginationMeta,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
} from '../../utils/common.schema.js';
import * as lotsRepository from '../lots/lots.repository.js';
import * as participationsRepository from '../participations/participations.repository.js';
import * as sessionsRepository from '../sessions/sessions.repository.js';
import * as listingsRepository from './listings.repository.js';

export async function listMyWins(
  bidderId,
  { page = DEFAULT_PAGE, limit = DEFAULT_LIMIT, listingStatus = null } = {},
) {
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { items, totalItems } =
    await listingsRepository.listWonListingsByBidder(bidderId, {
      listingStatus,
      limit,
      offset,
    });

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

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

async function requireOwnedPendingListing(sellerId, listingId, client) {
  const sessionId = await listingsRepository.findListingSessionId(
    listingId,
    client,
  );
  if (!sessionId) {
    throw new AppError(404, 'Auction listing not found');
  }

  // Lock order: AUCTION_SESSION -> AUCTION_LISTING.
  const session = await listingsRepository.lockSessionForDecision(
    sessionId,
    client,
  );
  if (!session) {
    throw new AppError(404, 'Auction session not found');
  }
  if (String(session.sellerId) !== String(sellerId)) {
    throw new AppError(403, 'You do not own this auction session');
  }

  const listing = await listingsRepository.lockListingForDecision(
    sessionId,
    listingId,
    client,
  );
  if (!listing) {
    throw new AppError(404, 'Auction listing not found');
  }

  const isPendingDecision =
    session.sessionStatus === SESSION_STATUSES.CLOSED &&
    listing.listingStatus === LISTING_STATUSES.PENDING_APPROVAL &&
    listing.approvalStatus === APPROVAL_STATUSES.PENDING &&
    listing.winnerBidderId !== null &&
    listing.winningPrice !== null;

  if (!isPendingDecision) {
    throw new AppError(409, 'Listing is not awaiting winner approval');
  }

  return { session, listing };
}

export async function approveWinner(sellerId, listingId, config = env) {
  return withTransaction(async (client) => {
    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> USER.
    const { listing } = await requireOwnedPendingListing(
      sellerId,
      listingId,
      client,
    );

    const winner = await listingsRepository.lockUserAccountStatus(
      listing.winnerBidderId,
      client,
    );
    if (!winner || winner.accountStatus !== USER_ACCOUNT_STATUSES.ACTIVE) {
      throw new AppError(
        409,
        'Cannot approve winner because their account is not active',
      );
    }

    const updatedListing = await listingsRepository.approveListingWinner(
      { listingId, sellerId },
      client,
    );
    const payments = await listingsRepository.insertListingInstallments(
      {
        listingId,
        bidderId: listing.winnerBidderId,
        winningPrice: listing.winningPrice,
        downPaymentDueDays: config.downPaymentDueDays,
        finalBalanceDueDays: config.finalBalanceDueDays,
      },
      client,
    );

    return { listing: updatedListing, payments };
  });
}

export async function rejectWinner(sellerId, listingId) {
  return withTransaction(async (client) => {
    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> LOT -> PARTICIPATES_IN.
    const { session, listing } = await requireOwnedPendingListing(
      sellerId,
      listingId,
      client,
    );

    await lotsRepository.lockLotById(listing.lotId, client);
    const updatedListing = await listingsRepository.rejectListingWinner(
      { listingId, sellerId },
      client,
    );
    await sessionsRepository.releaseLots([listing.lotId], client);
    await participationsRepository.markDepositEligibleIfSettled(
      listing.winnerBidderId,
      session.sessionId,
      client,
    );

    return { listing: updatedListing };
  });
}
