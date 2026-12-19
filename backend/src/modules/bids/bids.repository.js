import { pool } from '../../db/pool.js';

function mapBid(row) {
  return {
    bidId: row.bid_id,
    listingId: row.listing_id,
    bidderId: row.bidder_id,
    bidAmount: row.bid_amount,
    bidTimestamp: row.bid_timestamp,
  };
}

// Plain reads: never lock session, participation, payment or user rows here.
export async function findBidContext(listingId, bidderId, client = pool) {
  const { rows } = await client.query(
    `SELECT al.session_id, al.listing_status, s.session_status,
       (s.start_time <= statement_timestamp() AND s.end_time > statement_timestamp()) AS within_time,
       pi.refund_status,
       EXISTS (
         SELECT 1 FROM payment p
         WHERE p.bidder_id = $2 AND p.session_id = s.session_id
           AND p.payment_type = 'DEPOSIT' AND p.payment_status = 'PAID'
           AND p.amount = s.deposit_amount AND p.amount <> 'NaN'::numeric
       ) AS has_paid_deposit
     FROM auction_listing al
     JOIN auction_session s ON s.session_id = al.session_id
     LEFT JOIN participates_in pi ON pi.session_id = s.session_id AND pi.bidder_id = $2
     WHERE al.listing_id = $1`,
    [listingId, bidderId],
  );
  const row = rows[0];
  return row ? {
    sessionId: row.session_id,
    listingStatus: row.listing_status,
    sessionStatus: row.session_status,
    withinTime: row.within_time,
    refundStatus: row.refund_status,
    hasPaidDeposit: row.has_paid_deposit,
  } : null;
}

export async function lockListing(listingId, client) {
  const { rows } = await client.query(
    'SELECT listing_id, session_id FROM auction_listing WHERE listing_id = $1 FOR UPDATE',
    [listingId],
  );
  return rows[0] ? { listingId: rows[0].listing_id, sessionId: rows[0].session_id } : null;
}

// Run in a separate statement AFTER acquiring the listing lock, so READ
// COMMITTED sees bids committed by the previous lock holder. No JS floats.
export async function readBidPrice(listingId, bidAmount, client) {
  const { rows } = await client.query(
    `SELECT h.bid_id, h.bidder_id, h.bid_amount,
       COALESCE(h.bid_amount + al.min_bid_increment, al.starting_price)::text AS minimum_next_bid,
       ($2::numeric(14, 2) + al.min_bid_increment)::text AS minimum_next_bid_after_bid,
       ($2::numeric >= COALESCE(h.bid_amount + al.min_bid_increment, al.starting_price)) AS meets_minimum,
       (al.starting_price > 0 AND al.starting_price <> 'NaN'::numeric
        AND al.min_bid_increment > 0 AND al.min_bid_increment <> 'NaN'::numeric
        AND (h.bid_amount IS NULL OR (h.bid_amount > 0 AND h.bid_amount <> 'NaN'::numeric))) AS valid_pricing
     FROM auction_listing al
     LEFT JOIN LATERAL (
       SELECT bid_id, bidder_id, bid_amount FROM bid
       WHERE listing_id = al.listing_id ORDER BY bid_amount DESC LIMIT 1
     ) h ON true
     WHERE al.listing_id = $1`,
    [listingId, bidAmount],
  );
  const row = rows[0];
  return {
    highestBidId: row.bid_id,
    highestBidderId: row.bidder_id,
    highestBidAmount: row.bid_amount,
    minimumNextBid: row.minimum_next_bid,
    minimumNextBidAfterBid: row.minimum_next_bid_after_bid,
    meetsMinimum: row.meets_minimum,
    validPricing: row.valid_pricing,
  };
}

// Check the actual database clock again at insertion, not transaction-start NOW().
export async function insertBid({ listingId, bidderId, bidAmount }, client) {
  const { rows } = await client.query(
    `WITH bid_clock AS MATERIALIZED (SELECT clock_timestamp() AS ts)
     INSERT INTO bid (listing_id, bidder_id, bid_amount, bid_timestamp)
     SELECT al.listing_id, $2, $3, bid_clock.ts
     FROM auction_listing al
     JOIN auction_session s ON s.session_id = al.session_id
     CROSS JOIN bid_clock
     WHERE al.listing_id = $1 AND al.listing_status = 'LIVE' AND s.session_status = 'LIVE'
       AND s.start_time <= bid_clock.ts AND s.end_time > bid_clock.ts
     RETURNING bid_id, listing_id, bidder_id, bid_amount, bid_timestamp`,
    [listingId, bidderId, bidAmount],
  );
  return rows[0] ? mapBid(rows[0]) : null;
}

// Highest bid, total and page use one snapshot; even an empty page has totals.
export async function readBidHistory(listingId, { page, limit }, client = pool) {
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { rows } = await client.query(
    `SELECT al.listing_id, al.session_id, al.starting_price, al.min_bid_increment,
       al.listing_status, s.session_status, s.start_time, s.end_time,
       h.bid_id AS highest_bid_id, h.bid_amount AS highest_bid_amount,
       h.bid_timestamp AS highest_bid_timestamp,
       COALESCE(h.bid_amount + al.min_bid_increment, al.starting_price)::text AS minimum_next_bid,
       (SELECT COUNT(*) FROM bid WHERE listing_id = al.listing_id) AS total_items,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
           'bidId', b.bid_id::text, 'bidAmount', b.bid_amount::text, 'bidTimestamp', b.bid_timestamp
         ) ORDER BY b.bid_timestamp DESC, b.bid_id DESC)
         FROM (SELECT bid_id, bid_amount, bid_timestamp FROM bid
           WHERE listing_id = al.listing_id ORDER BY bid_timestamp DESC, bid_id DESC
           LIMIT $2 OFFSET $3::bigint) b
       ), '[]'::jsonb) AS bids
     FROM auction_listing al
     JOIN auction_session s ON s.session_id = al.session_id
     LEFT JOIN LATERAL (
       SELECT bid_id, bid_amount, bid_timestamp FROM bid
       WHERE listing_id = al.listing_id ORDER BY bid_amount DESC LIMIT 1
     ) h ON true
     WHERE al.listing_id = $1 AND s.session_status NOT IN ('DRAFT', 'PENDING_APPROVAL')`,
    [listingId, limit, offset],
  );
  const row = rows[0];
  return row ? {
    listingId: row.listing_id,
    sessionId: row.session_id,
    startingPrice: row.starting_price,
    minBidIncrement: row.min_bid_increment,
    listingStatus: row.listing_status,
    sessionStatus: row.session_status,
    startTime: row.start_time,
    endTime: row.end_time,
    highestBidId: row.highest_bid_id,
    highestBidAmount: row.highest_bid_amount,
    highestBidTimestamp: row.highest_bid_timestamp,
    minimumNextBid: row.minimum_next_bid,
    totalItems: Number(row.total_items),
    bids: row.bids,
  } : null;
}
