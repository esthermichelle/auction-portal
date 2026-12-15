import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import { checkEligibility } from '../../services/eligibility.service.js';

// Translate known PostgreSQL errors into safe API responses.
function mapBidError(error) {
  switch (error.code) {
    case 'P5901':
      return new AppError(404, 'Auction listing not found');

    case 'P5902':
      return new AppError(409, 'Auction is not accepting bids');

    case 'P5903':
      return new AppError(403, 'Bidder is not eligible');

    case 'P5904':
      return new AppError(
        403,
        'You must register for this auction session first',
      );

    case 'P5905':
      return new AppError(
        403,
        'A valid paid session deposit is required',
      );

    case 'P5906':
      return new AppError(
        409,
        'Bid amount is below the required minimum',
        {
          minimum_bid: error.detail,
        },
      );

    case 'P5907':
      return new AppError(500, 'Invalid transaction configuration');

    case 'P5908':
    case '22003':
      return new AppError(400, 'Invalid bid amount');

    case 'P5909':
      return new AppError(409, 'Invalid auction pricing configuration');

    case '23505':
      if (error.constraint === 'uq_bid_listing_amount') {
        return new AppError(409, 'An equal bid already exists');
      }
      return error;

    case '55P03':
    case '40P01':
    case '40001':
    case '57014':
      return new AppError(
        503,
        'Auction is temporarily busy. Refresh the current bid and try again.',
      );

    default:
      return error;
  }
}


// Place a bid using a single database transaction.
export async function placeBid(bidderId, data) {
  const { listing_id, bid_amount } = data;

  try {
    return await withTransaction(async (client) => {

      await client.query(
        'SET TRANSACTION ISOLATION LEVEL READ COMMITTED',
      );

      await client.query(
        "SET LOCAL lock_timeout = '5s'",
      );

      await client.query(
        "SET LOCAL statement_timeout = '10s'",
      );

      // Lock the session before checking eligibility.
      // This coordinates bidding with session cancellation.
      const listingResult = await client.query(
        `SELECT s.session_id
         FROM auction_listing al
         JOIN auction_session s
           ON s.session_id = al.session_id
         WHERE al.listing_id = $1
         FOR SHARE OF s`,
        [listing_id],
      );

      if (listingResult.rows.length === 0) {
        throw new AppError(404, 'Auction listing not found');
      }

      const sessionId = listingResult.rows[0].session_id;

      // Reuse the eligibility service from Issue #55.
      const eligibility = await checkEligibility(
        bidderId,
        sessionId,
        client,
      );

      if (!eligibility.eligible) {
        throw new AppError(
          403,
          'Bidder is not eligible',
          eligibility.reasons,
        );
      }

      // The database trigger enforces the remaining rules:
      // live status, time, registration, deposit,
      // minimum increment, concurrency and timestamp.
      const result = await client.query(
        `INSERT INTO bid (
           listing_id,
           bidder_id,
           bid_amount
         )
         VALUES ($1, $2, $3)
         RETURNING
           bid_id,
           listing_id,
           bidder_id,
           bid_amount,
           bid_timestamp`,
        [listing_id, bidderId, bid_amount],
      );

      return result.rows[0];
    });

  } catch (error) {
    throw mapBidError(error);
  }
}


// Retrieve the current highest bid using the database view.
export async function getCurrentBid(listingId) {
  const result = await pool.query(
    `SELECT
       cb.listing_id,
       cb.session_id,
       cb.starting_price,
       cb.min_bid_increment,
       cb.current_bid_id,
       cb.current_bid_amount,
       cb.current_bid_timestamp,
       cb.minimum_next_bid,
       al.listing_status,
       s.session_status,
       s.start_time,
       s.end_time
     FROM auction_listing_current_bid cb
     JOIN auction_listing al
       ON al.listing_id = cb.listing_id
     JOIN auction_session s
       ON s.session_id = cb.session_id
     WHERE cb.listing_id = $1
       AND s.session_status IN (
         'SCHEDULED', 'LIVE', 'SUSPENDED', 'CLOSED'
       )
       AND al.listing_status <> 'CANCELLED'`,
    [listingId],
  );

  if (result.rows.length === 0) {
    throw new AppError(404, 'Auction listing not found');
  }

  return result.rows[0];
}


// Retrieve paginated bid history without exposing bidder identities.
export async function getBidHistory(listingId, pagination) {
  const { limit, offset } = pagination;

  const result = await pool.query(
    `SELECT
       al.listing_id,

       COALESCE(
         (
           SELECT jsonb_agg(
             jsonb_build_object(
               'bid_id', history.bid_id::TEXT,
               'bid_amount', history.bid_amount::TEXT,
               'bid_timestamp', history.bid_timestamp
             )
             ORDER BY
               history.bid_timestamp DESC,
               history.bid_id DESC
           )
           FROM (
             SELECT
               b.bid_id,
               b.bid_amount,
               b.bid_timestamp
             FROM bid b
             WHERE b.listing_id = al.listing_id
             ORDER BY
               b.bid_timestamp DESC,
               b.bid_id DESC
             LIMIT $2
             OFFSET $3
           ) AS history
         ),
         '[]'::JSONB
       ) AS bids

     FROM auction_listing al
     JOIN auction_session s
       ON s.session_id = al.session_id
     WHERE al.listing_id = $1
       AND s.session_status IN (
         'SCHEDULED', 'LIVE', 'SUSPENDED', 'CLOSED'
       )
       AND al.listing_status <> 'CANCELLED'`,
    [listingId, limit, offset],
  );

  if (result.rows.length === 0) {
    throw new AppError(404, 'Auction listing not found');
  }

  return {
    listing_id: result.rows[0].listing_id,
    bids: result.rows[0].bids,
    limit,
    offset,
  };
}
