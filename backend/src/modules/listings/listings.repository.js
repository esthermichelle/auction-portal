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

// --- Winner Decision Locks & Writes ---

const DECISION_LISTING_COLUMNS = `
  listing_id,
  session_id,
  lot_id,
  starting_price,
  min_bid_increment,
  listing_status,
  winner_bidder_id,
  winning_price,
  win_date,
  approved_by_seller_id,
  approval_date,
  approval_status
`;

function mapDecisionListingRow(row) {
  return {
    listingId: row.listing_id,
    sessionId: row.session_id,
    lotId: row.lot_id,
    startingPrice: row.starting_price,
    minBidIncrement: row.min_bid_increment,
    listingStatus: row.listing_status,
    winnerBidderId: row.winner_bidder_id,
    winningPrice: row.winning_price,
    winDate: row.win_date,
    approvedBySellerId: row.approved_by_seller_id,
    approvalDate: row.approval_date,
    approvalStatus: row.approval_status,
  };
}

function mapPaymentRow(row) {
  return {
    paymentId: row.payment_id,
    paymentType: row.payment_type,
    paymentStatus: row.payment_status,
    transactionReference: row.transaction_reference,
    amount: row.amount,
    paymentMethod: row.payment_method,
    paymentDate: row.payment_date,
    dueDate: row.due_date,
    bidderId: row.bidder_id,
    sessionId: row.session_id,
    listingId: row.listing_id,
  };
}

export async function findListingSessionId(listingId, client = pool) {
  const { rows } = await client.query(
    'SELECT session_id FROM auction_listing WHERE listing_id = $1',
    [listingId],
  );
  return rows[0]?.session_id ?? null;
}

export async function lockSessionForDecision(sessionId, client) {
  const { rows } = await client.query(
    `SELECT session_id, seller_id, session_status
     FROM auction_session
     WHERE session_id = $1
     FOR SHARE`,
    [sessionId],
  );
  return rows[0]
    ? {
        sessionId: rows[0].session_id,
        sellerId: rows[0].seller_id,
        sessionStatus: rows[0].session_status,
      }
    : null;
}

export async function lockListingForDecision(sessionId, listingId, client) {
  const { rows } = await client.query(
    `SELECT ${DECISION_LISTING_COLUMNS}
     FROM auction_listing
     WHERE listing_id = $1 AND session_id = $2
     FOR UPDATE`,
    [listingId, sessionId],
  );
  return rows[0] ? mapDecisionListingRow(rows[0]) : null;
}

export async function lockUserAccountStatus(userId, client) {
  const { rows } = await client.query(
    `SELECT user_id, account_status
     FROM users
     WHERE user_id = $1
     FOR SHARE`,
    [userId],
  );
  return rows[0]
    ? { userId: rows[0].user_id, accountStatus: rows[0].account_status }
    : null;
}

export async function approveListingWinner({ listingId, sellerId }, client) {
  const { rows } = await client.query(
    `UPDATE auction_listing
     SET
       approval_status = 'APPROVED',
       approved_by_seller_id = $2,
       approval_date = NOW(),
       listing_status = 'AWAITING_DOWN_PAYMENT'
     WHERE listing_id = $1
     RETURNING ${DECISION_LISTING_COLUMNS}`,
    [listingId, sellerId],
  );
  return rows[0] ? mapDecisionListingRow(rows[0]) : null;
}

// Compute 30% / 70% strictly in SQL NUMERIC so down + final === winning_price
// down to the exact piastre; NOW() matches approveListingWinner's approval_date
// to microsecond precision within the same transaction.
export async function insertListingInstallments(
  {
    listingId,
    bidderId,
    winningPrice,
    downPaymentDueDays,
    finalBalanceDueDays,
  },
  client,
) {
  const { rows } = await client.query(
    `WITH amounts AS (
       SELECT
         ROUND($1::numeric * 0.30, 2) AS down_amount,
         $1::numeric - ROUND($1::numeric * 0.30, 2) AS final_amount
     )
     INSERT INTO payment (
       payment_type,
       payment_status,
       amount,
       due_date,
       bidder_id,
       listing_id
     )
     SELECT
       'DOWN_PAYMENT',
       'PENDING',
       down_amount,
       NOW() + make_interval(days => $4::int),
       $2::bigint,
       $3::bigint
     FROM amounts
     UNION ALL
     SELECT
       'FINAL_BALANCE',
       'PENDING',
       final_amount,
       NOW() + make_interval(days => $5::int),
       $2::bigint,
       $3::bigint
     FROM amounts
     RETURNING
       payment_id,
       payment_type,
       payment_status,
       transaction_reference,
       amount,
       payment_method,
       payment_date,
       due_date,
       bidder_id,
       session_id,
       listing_id`,
    [
      winningPrice,
      bidderId,
      listingId,
      downPaymentDueDays,
      finalBalanceDueDays,
    ],
  );
  return rows.map(mapPaymentRow);
}

export async function rejectListingWinner({ listingId, sellerId }, client) {
  const { rows } = await client.query(
    `UPDATE auction_listing
     SET
       approval_status = 'REJECTED',
       approved_by_seller_id = $2,
       approval_date = NOW(),
       listing_status = 'REJECTED'
     WHERE listing_id = $1
     RETURNING ${DECISION_LISTING_COLUMNS}`,
    [listingId, sellerId],
  );
  return rows[0] ? mapDecisionListingRow(rows[0]) : null;
}

// --- Bidder Wins Read ---

function toIsoOrNull(value) {
  return value ? new Date(value).toISOString() : null;
}

function mapWinInstallment(installment) {
  return {
    paymentId: installment.payment_id,
    paymentType: installment.payment_type,
    paymentStatus: installment.payment_status,
    amount: installment.amount,
    dueDate: toIsoOrNull(installment.due_date),
    paymentDate: toIsoOrNull(installment.payment_date),
    transactionReference: installment.transaction_reference ?? null,
  };
}

function mapWonListingRow(row) {
  return {
    listingId: row.listing_id,
    sessionId: row.session_id,
    sessionType: row.session_type,
    lotId: row.lot_id,
    lotType: row.lot_type,
    winningPrice: row.winning_price,
    winDate: row.win_date,
    listingStatus: row.listing_status,
    approvalStatus: row.approval_status,
    approvalDate: row.approval_date,
    installments: row.installments.map(mapWinInstallment),
  };
}

export async function listWonListingsByBidder(
  bidderId,
  { listingStatus = null, limit, offset },
  client = pool,
) {
  // Count and page share a single statement snapshot, including empty pages.
  // Aggregating installments via jsonb_agg avoids join fan-out on count/rows.
  const { rows } = await client.query(
    `WITH filtered AS (
       SELECT
         al.listing_id,
         al.session_id,
         al.lot_id,
         al.winning_price,
         al.win_date,
         al.listing_status,
         al.approval_status,
         al.approval_date
       FROM auction_listing al
       WHERE al.winner_bidder_id = $1
         AND ($2::text IS NULL OR al.listing_status = $2)
     ), page AS (
       SELECT
         listing_id,
         session_id,
         lot_id,
         winning_price,
         win_date,
         listing_status,
         approval_status,
         approval_date
       FROM filtered
       ORDER BY win_date DESC NULLS LAST, listing_id DESC
       LIMIT $3 OFFSET $4::bigint
     )
     SELECT
       totals.total_items,
       w.listing_id,
       w.session_id,
       s.session_type,
       w.lot_id,
       l.lot_type,
       w.winning_price,
       w.win_date,
       w.listing_status,
       w.approval_status,
       w.approval_date,
       COALESCE((
         SELECT jsonb_agg(
           jsonb_build_object(
             'payment_id', p.payment_id::text,
             'payment_type', p.payment_type,
             'payment_status', p.payment_status,
             'amount', p.amount::text,
             'due_date', p.due_date,
             'payment_date', p.payment_date,
             'transaction_reference', p.transaction_reference
           )
           ORDER BY p.payment_id ASC
         )
         FROM payment p
         WHERE p.listing_id = w.listing_id
           AND p.payment_type IN ('DOWN_PAYMENT', 'FINAL_BALANCE')
       ), '[]'::jsonb) AS installments
     FROM (SELECT COUNT(*) AS total_items FROM filtered) totals
     LEFT JOIN page w ON TRUE
     LEFT JOIN auction_session s ON s.session_id = w.session_id
     LEFT JOIN lot l ON l.lot_id = w.lot_id
     ORDER BY w.win_date DESC NULLS LAST, w.listing_id DESC`,
    [bidderId, listingStatus, limit, offset],
  );

  return {
    totalItems: Number(rows[0].total_items),
    items: rows
      .filter((row) => row.listing_id !== null)
      .map(mapWonListingRow),
  };
}
