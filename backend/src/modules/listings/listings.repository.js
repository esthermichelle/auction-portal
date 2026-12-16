import { pool } from '../../db/pool.js';

function mapPublicListingRow(row) {
  return {
    listingId: row.listing_id,
    sessionId: row.session_id,
    lotId: row.lot_id,
    startingPrice: row.starting_price,
    minBidIncrement: row.min_bid_increment,
    listingStatus: row.listing_status,
    winningPrice: row.winning_price,
    winDate: row.win_date,
    approvalStatus: row.approval_status,
    session: {
      sessionId: row.session_id,
      sessionType: row.session_type,
      sessionStatus: row.session_status,
      startTime: row.start_time,
      endTime: row.end_time,
      depositAmount: row.deposit_amount,
    },
    bidSummary: {
      bidCount: row.bid_count,
      highestBidId: row.highest_bid_id,
      highestBidAmount: row.highest_bid_amount,
      highestBidTimestamp: row.highest_bid_timestamp,
      minimumNextBid: row.minimum_next_bid,
    },
  };
}

// Explicit column list omits winner_bidder_id, approved_by_seller_id, and
// bid.bidder_id so private actor identities never enter the public payload.
export async function findPublicListingById(listingId, client = pool) {
  const { rows } = await client.query(
    `SELECT
       al.listing_id,
       al.session_id,
       al.lot_id,
       al.starting_price,
       al.min_bid_increment,
       al.listing_status,
       al.winning_price,
       al.win_date,
       al.approval_status,
       s.session_type,
       s.session_status,
       s.start_time,
       s.end_time,
       s.deposit_amount,
       h.bid_id AS highest_bid_id,
       h.bid_amount AS highest_bid_amount,
       h.bid_timestamp AS highest_bid_timestamp,
       COALESCE(
         h.bid_amount + al.min_bid_increment,
         al.starting_price
       )::text AS minimum_next_bid,
       (SELECT COUNT(*)::int FROM bid WHERE listing_id = al.listing_id) AS bid_count
     FROM auction_listing al
     JOIN auction_session s ON s.session_id = al.session_id
     LEFT JOIN LATERAL (
       SELECT bid_id, bid_amount, bid_timestamp
       FROM bid
       WHERE listing_id = al.listing_id
       ORDER BY bid_amount DESC, bid_timestamp ASC, bid_id ASC
       LIMIT 1
     ) h ON true
     WHERE al.listing_id = $1
       AND s.session_status NOT IN ('DRAFT', 'PENDING_APPROVAL')`,
    [listingId],
  );

  return rows[0] ? mapPublicListingRow(rows[0]) : null;
}
