import { pool } from '../../src/db/pool.js';
import { placeBid, getBidHistory } from '../../src/modules/bids/bids.service.js';

import {
  createBidder,
  createSession,
  createListing,
  createLot,
} from './factories.js';

export async function createLiveAuction({
  session = {},
  listing = {},
} = {}) {
  // Use database time to avoid clock differences.
  const { rows } = await pool.query(
    'SELECT clock_timestamp() AS current_time',
  );

  const now = rows[0].current_time.getTime();

  const auctionSession = await createSession({
    startTime: new Date(now - 3600000).toISOString(),
    endTime: new Date(now + 3600000).toISOString(),
    sessionStatus: 'LIVE',
    sessionType: 'SINGLE_VEHICLES',
    depositAmount: '5000.00',
    ...session,
  });

  const lot = await createLot({
    lotStatus: 'LISTED',
  });

  const auctionListing = await createListing({
    sessionId: auctionSession.sessionId,
    lotId: lot.lotId,
    startingPrice: '10000.00',
    minBidIncrement: '500.00',
    listingStatus: 'LIVE',
    ...listing,
  });

  return {
    ...auctionSession,
    ...auctionListing,
  };
}

export async function registerBidder(
  bidderId,
  sessionId,
  {
    refundStatus = 'HELD',
    paymentStatus = 'PAID',
    depositAmount = '5000.00',
    withPayment = true,
  } = {},
) {
  await pool.query(
    `INSERT INTO participates_in (
       bidder_id, session_id, refund_status
     )
     VALUES ($1, $2, $3)`,
    [bidderId, sessionId, refundStatus],
  );

  if (withPayment) {
    await pool.query(
      `INSERT INTO payment (
         payment_type,
         payment_status,
         amount,
         bidder_id,
         session_id,
         payment_date
       )
       VALUES (
         'DEPOSIT', $1, $2, $3, $4,
         CASE WHEN $1 = 'PAID' THEN NOW() ELSE NULL END
       )`,
      [
        paymentStatus,
        depositAmount,
        bidderId,
        sessionId,
      ],
    );
  }
}

export async function createRegisteredBidder(
  sessionId,
  bidderOverrides = {},
  registrationOverrides = {},
) {
  const bidder = await createBidder(bidderOverrides);

  await registerBidder(
    bidder.userId,
    sessionId,
    registrationOverrides,
  );

  return bidder;
}

// Seed bids through the real business service, not the removed trigger.
export async function insertBid(bidderId, listingId, amount) {
  return placeBid(bidderId, listingId, { bidAmount: amount, confirmSelfOutbid: true });
}

export async function countBids(listingId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::INTEGER AS total
     FROM bid
     WHERE listing_id = $1`,
    [listingId],
  );

  return rows[0].total;
}

export async function getCurrentBid(listingId) {
  return getBidHistory(listingId);
}
