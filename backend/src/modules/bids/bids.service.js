import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import { buildPaginationMeta, DEFAULT_PAGE, DEFAULT_LIMIT } from '../../utils/common.schema.js';
import { publishBidPlaced } from '../../realtime/realtime.events.js';
import { checkEligibility } from '../participations/participations.service.js';
import { placeBidSchema } from './bids.schema.js';
import * as repository from './bids.repository.js';

function ensureBidContext(context) {
  if (!context) throw new AppError(404, 'Auction listing not found');
  if (context.sessionStatus !== 'LIVE' || context.listingStatus !== 'LIVE' || !context.withinTime) {
    throw new AppError(409, 'Auction is not accepting bids');
  }
  if (context.refundStatus === null) {
    throw new AppError(403, 'You must register for this auction session first');
  }
  if (context.refundStatus !== 'HELD' || !context.hasPaidDeposit) {
    throw new AppError(403, 'A valid paid session deposit is required');
  }
}

function mapBidError(error) {
  if (error.code === '23505' && error.constraint === 'uq_bid_listing_amount') {
    return new AppError(409, 'An equal bid already exists');
  }
  if (['55P03', '40P01', '40001', '57014'].includes(error.code)) {
    return new AppError(503, 'Auction is temporarily busy. Refresh the current bid and try again.');
  }
  return error;
}

export async function placeBid(bidderId, listingId, data) {
  // Also protect callers outside HTTP (e.g. other services).
  const parsed = placeBidSchema.safeParse(data);
  if (!parsed.success) throw new AppError(400, 'Invalid bid amount or confirmation');
  const { bidAmount, confirmSelfOutbid } = parsed.data;

  let sessionId;
  let minimumNextBid;
  try {
    const bid = await withTransaction(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query("SET LOCAL statement_timeout = '10s'");

      // Cheap plain-read precheck before holding the contested listing lock.
      const initial = await repository.findBidContext(listingId, bidderId, client);
      ensureBidContext(initial);
      const listing = await repository.lockListing(listingId, client);
      if (!listing || listing.sessionId !== initial.sessionId) {
        throw new AppError(404, 'Auction listing not found or changed');
      }

      // Recheck after waiting, including cancellation, expiry and deposits.
      const context = await repository.findBidContext(listingId, bidderId, client);
      ensureBidContext(context);
      const eligibility = await checkEligibility(bidderId, context.sessionId, client);
      if (!eligibility.eligible) {
        throw new AppError(403, 'Bidder is not eligible', eligibility.reasons);
      }

      const price = await repository.readBidPrice(listingId, bidAmount, client);
      if (!price.validPricing) throw new AppError(409, 'Invalid auction pricing configuration');
      if (!price.meetsMinimum) {
        throw new AppError(409, 'Bid amount is below the required minimum', {
          minimumNextBid: price.minimumNextBid,
        });
      }
      if (price.highestBidderId !== null && String(price.highestBidderId) === String(bidderId) && !confirmSelfOutbid) {
        throw new AppError(409, 'Confirm before raising your own highest bid', {
          code: 'SELF_OUTBID_CONFIRMATION_REQUIRED',
          highestBidId: price.highestBidId,
          highestBidAmount: price.highestBidAmount,
          minimumNextBid: price.minimumNextBid,
        });
      }

      const bid = await repository.insertBid({ listingId, bidderId, bidAmount }, client);
      if (!bid) throw new AppError(409, 'Auction is not accepting bids');
      sessionId = context.sessionId;
      minimumNextBid = price.minimumNextBidAfterBid;
      return bid;
    });
    // After COMMIT only; publishing never throws.
    publishBidPlaced({ sessionId, minimumNextBid, ...bid });
    return bid;
  } catch (error) {
    throw mapBidError(error);
  }
}

export async function getBidHistory(listingId, { page = DEFAULT_PAGE, limit = DEFAULT_LIMIT } = {}) {
  const result = await repository.readBidHistory(listingId, { page, limit });
  if (!result) throw new AppError(404, 'Auction listing not found');
  const { totalItems, ...history } = result;
  return { ...history, pagination: buildPaginationMeta({ page, limit, totalItems }) };
}
