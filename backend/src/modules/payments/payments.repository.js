import { pool } from '../../db/pool.js';

const PAYMENT_COLUMNS = `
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
  listing_id
`;

function mapPayment(row) {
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

function mapLockedInstallment(row) {
  return {
    ...mapPayment(row),
    isExpired: Boolean(row.is_expired),
  };
}

// --- Reads ---

export async function findPaymentById(paymentId, client = pool) {
  const { rows } = await client.query(
    `SELECT ${PAYMENT_COLUMNS}
     FROM payment
     WHERE payment_id = $1`,
    [paymentId],
  );
  return rows[0] ? mapPayment(rows[0]) : null;
}

export async function listPaymentsByBidder(
  bidderId,
  { paymentType = null, paymentStatus = null, limit, offset },
  client = pool,
) {
  const { rows } = await client.query(
    `WITH filtered AS (
       SELECT ${PAYMENT_COLUMNS}
       FROM payment
       WHERE bidder_id = $1
         AND ($2::text IS NULL OR payment_type = $2)
         AND ($3::text IS NULL OR payment_status = $3)
     ), page AS (
       SELECT ${PAYMENT_COLUMNS}
       FROM filtered
       ORDER BY payment_id DESC
       LIMIT $4 OFFSET $5::bigint
     )
     SELECT totals.total_items, p.*
     FROM (SELECT COUNT(*) AS total_items FROM filtered) totals
     LEFT JOIN page p ON TRUE
     ORDER BY p.payment_id DESC`,
    [bidderId, paymentType, paymentStatus, limit, offset],
  );

  return {
    totalItems: Number(rows[0].total_items),
    items: rows.filter((row) => row.payment_id !== null).map(mapPayment),
  };
}

export async function findPaymentSettlementContext(paymentId, client = pool) {
  const { rows } = await client.query(
    `SELECT
       p.payment_id,
       p.payment_type,
       p.bidder_id,
       p.listing_id,
       al.session_id,
       al.lot_id
     FROM payment p
     LEFT JOIN auction_listing al ON al.listing_id = p.listing_id
     WHERE p.payment_id = $1`,
    [paymentId],
  );
  if (!rows[0]) {
    return null;
  }
  return {
    paymentId: rows[0].payment_id,
    paymentType: rows[0].payment_type,
    bidderId: rows[0].bidder_id,
    listingId: rows[0].listing_id,
    sessionId: rows[0].session_id,
    lotId: rows[0].lot_id,
  };
}

// --- Locks & Writes ---

export async function lockListingInstallments(listingId, client) {
  const { rows } = await client.query(
    `SELECT
       ${PAYMENT_COLUMNS},
       (due_date IS NULL OR due_date < NOW()) AS is_expired
     FROM payment
     WHERE listing_id = $1
     ORDER BY payment_id ASC
     FOR UPDATE`,
    [listingId],
  );
  return rows.map(mapLockedInstallment);
}

export async function markPaymentPaid(
  { paymentId, paymentMethod, transactionReference },
  client,
) {
  const { rows } = await client.query(
    `UPDATE payment
     SET
       payment_status = 'PAID',
       payment_date = NOW(),
       payment_method = $2,
       transaction_reference = $3
     WHERE payment_id = $1
     RETURNING ${PAYMENT_COLUMNS}`,
    [paymentId, paymentMethod, transactionReference],
  );
  return rows[0] ? mapPayment(rows[0]) : null;
}

export async function updateListingStatus(listingId, listingStatus, client) {
  const { rows } = await client.query(
    `UPDATE auction_listing
     SET listing_status = $2
     WHERE listing_id = $1
     RETURNING
       listing_id,
       session_id,
       lot_id,
       listing_status,
       winner_bidder_id,
       winning_price,
       approval_status`,
    [listingId, listingStatus],
  );
  if (!rows[0]) {
    return null;
  }
  return {
    listingId: rows[0].listing_id,
    sessionId: rows[0].session_id,
    lotId: rows[0].lot_id,
    listingStatus: rows[0].listing_status,
    winnerBidderId: rows[0].winner_bidder_id,
    winningPrice: rows[0].winning_price,
    approvalStatus: rows[0].approval_status,
  };
}

export async function markLotSold(lotId, client) {
  const { rows } = await client.query(
    `UPDATE lot
     SET lot_status = 'SOLD'
     WHERE lot_id = $1
     RETURNING lot_id, lot_status`,
    [lotId],
  );
  return rows[0]
    ? { lotId: rows[0].lot_id, lotStatus: rows[0].lot_status }
    : null;
}

// --- Overdue Default Locks & Writes ---

// Locks the target listing plus any other pending-approval or unsettled
// listings for the same bidder/session in listing_id order so concurrent
// approveWinner and payInstallment calls serialize cleanly without deadlocks.
export async function lockBidderSessionListingsForDefault(
  { sessionId, bidderId, targetListingId },
  client,
) {
  const { rows } = await client.query(
    `SELECT
       listing_id,
       session_id,
       lot_id,
       listing_status,
       winner_bidder_id
     FROM auction_listing
     WHERE session_id = $1
       AND winner_bidder_id = $2
       AND (
         listing_id = $3
         OR listing_status IN (
           'PENDING_APPROVAL',
           'AWAITING_DOWN_PAYMENT',
           'AWAITING_FINAL_PAYMENT'
         )
       )
     ORDER BY listing_id ASC
     FOR UPDATE`,
    [sessionId, bidderId, targetListingId],
  );

  return rows.map((row) => ({
    listingId: row.listing_id,
    sessionId: row.session_id,
    lotId: row.lot_id,
    listingStatus: row.listing_status,
    winnerBidderId: row.winner_bidder_id,
  }));
}

export async function lockInstallmentsForListings(listingIds, client) {
  if (listingIds.length === 0) {
    return [];
  }

  const { rows } = await client.query(
    `SELECT
       ${PAYMENT_COLUMNS},
       (due_date IS NOT NULL AND due_date < NOW()) AS is_overdue
     FROM payment
     WHERE listing_id = ANY($1::bigint[])
     ORDER BY payment_id ASC
     FOR UPDATE`,
    [listingIds],
  );

  return rows.map((row) => ({
    ...mapPayment(row),
    isOverdue: Boolean(row.is_overdue),
  }));
}

export async function applyDefaultToInstallments(
  { overduePaymentId, listingIds },
  client,
) {
  const { rows } = await client.query(
    `UPDATE payment
     SET payment_status = CASE
       WHEN payment_id = $1 THEN 'OVERDUE'
       WHEN payment_status = 'PENDING' THEN 'CANCELLED'
       WHEN payment_status = 'PAID' AND payment_type = 'DOWN_PAYMENT' THEN 'FORFEITED'
       ELSE payment_status
     END
     WHERE listing_id = ANY($2::bigint[])
       AND (
         payment_id = $1
         OR payment_status = 'PENDING'
         OR (payment_status = 'PAID' AND payment_type = 'DOWN_PAYMENT')
       )
     RETURNING ${PAYMENT_COLUMNS}`,
    [overduePaymentId, listingIds],
  );

  return rows.map(mapPayment);
}

export async function markListingsDefaulted(listingIds, client) {
  const { rows } = await client.query(
    `UPDATE auction_listing
     SET listing_status = 'DEFAULTED'
     WHERE listing_id = ANY($1::bigint[])
     RETURNING listing_id, lot_id, listing_status`,
    [listingIds],
  );

  return rows.map((row) => ({
    listingId: row.listing_id,
    lotId: row.lot_id,
    listingStatus: row.listing_status,
  }));
}
