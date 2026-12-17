import { BIDDER_TYPES } from '../../config/constants.js';
import { pool } from '../../db/pool.js';

const registrationColumns = 'bidder_id, session_id, register_date, refund_status';
const paymentColumns = `payment_id, payment_type, payment_status,
  transaction_reference, amount, payment_method, payment_date, due_date,
  bidder_id, session_id, listing_id`;

function mapRegistration(row) {
  return {
    bidderId: row.bidder_id,
    sessionId: row.session_id,
    registerDate: row.register_date,
    refundStatus: row.refund_status,
  };
}

function mapPayment(row) {
  if (row.payment_id === null) return null;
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

export async function findEligibilityContext(bidderId, sessionId, client = pool) {
  const { rows } = await client.query(
    `SELECT u.account_status, b.verification_status, b.bidder_type,
       to_char(d.tax_card_expiry_date, 'YYYY-MM-DD') AS tax_card_expiry_date,
       s.session_id, s.session_type
     FROM bidder b
     JOIN users u ON b.user_id = u.user_id
     LEFT JOIN dealer_bidder d ON b.user_id = d.user_id
     LEFT JOIN auction_session s ON s.session_id = $2
     WHERE b.user_id = $1`,
    [bidderId, sessionId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    accountStatus: row.account_status,
    verificationStatus: row.verification_status,
    bidderType: row.bidder_type,
    taxCardExpiryDate: row.tax_card_expiry_date,
    sessionId: row.session_id,
    sessionType: row.session_type,
  };
}

// SHARE allows concurrent registrations but blocks session state changes.
export async function lockRegistrationSession(sessionId, client) {
  const { rows } = await client.query(
    `WITH locked AS MATERIALIZED (
       SELECT session_id, session_status, deposit_amount, start_time, end_time
       FROM auction_session WHERE session_id = $1 FOR SHARE
     )
     SELECT session_id, session_status, deposit_amount,
       (start_time <= NOW() OR start_time <= clock_timestamp()) AS has_started,
       (end_time <= NOW() OR end_time <= clock_timestamp()) AS has_ended
     FROM locked`,
    [sessionId],
  );
  const row = rows[0];
  return row ? {
    sessionId: row.session_id,
    sessionStatus: row.session_status,
    depositAmount: row.deposit_amount,
    hasStarted: row.has_started,
    hasEnded: row.has_ended,
  } : null;
}

export async function insertParticipation(bidderId, sessionId, client) {
  const { rows } = await client.query(
    `INSERT INTO participates_in (bidder_id, session_id, refund_status)
     VALUES ($1, $2, 'HELD')
     ON CONFLICT (bidder_id, session_id) DO NOTHING
     RETURNING ${registrationColumns}`,
    [bidderId, sessionId],
  );
  return rows[0] ? mapRegistration(rows[0]) : null;
}

export async function lockParticipation(bidderId, sessionId, client) {
  const { rows } = await client.query(
    `SELECT ${registrationColumns}
     FROM participates_in
     WHERE bidder_id = $1 AND session_id = $2
     FOR UPDATE`,
    [bidderId, sessionId],
  );
  return rows[0] ? mapRegistration(rows[0]) : null;
}

// Caller must already hold PARTICIPATES_IN FOR UPDATE in canonical lock order.
export async function promoteLockedDepositToEligible(
  bidderId,
  sessionId,
  client,
) {
  const { rows } = await client.query(
    `UPDATE participates_in p
     SET refund_status = 'ELIGIBLE'
     WHERE p.bidder_id = $1
       AND p.session_id = $2
       AND p.refund_status = 'HELD'
       AND NOT EXISTS (
         SELECT 1
         FROM auction_listing al
         WHERE al.session_id = $2
           AND al.winner_bidder_id = $1
           AND al.listing_status NOT IN ('PAID', 'REJECTED')
       )
     RETURNING ${registrationColumns}`,
    [bidderId, sessionId],
  );

  return rows[0] ? mapRegistration(rows[0]) : null;
}

// Locks PARTICIPATES_IN first so concurrent settlements in the same session
// read a fresh post-commit snapshot and cannot suffer write skew.
export async function markDepositEligibleIfSettled(
  bidderId,
  sessionId,
  client,
) {
  const participation = await lockParticipation(bidderId, sessionId, client);
  if (!participation || participation.refundStatus !== 'HELD') {
    return participation;
  }

  return (
    (await promoteLockedDepositToEligible(bidderId, sessionId, client)) ??
    participation
  );
}

export async function markParticipationRefunded(bidderId, sessionId, client) {
  const { rows } = await client.query(
    `UPDATE participates_in
     SET refund_status = 'REFUNDED'
     WHERE bidder_id = $1 AND session_id = $2 AND refund_status = 'ELIGIBLE'
     RETURNING ${registrationColumns}`,
    [bidderId, sessionId],
  );
  return rows[0] ? mapRegistration(rows[0]) : null;
}

export async function markParticipationForfeited(bidderId, sessionId, client) {
  const { rows } = await client.query(
    `UPDATE participates_in
     SET refund_status = 'FORFEITED'
     WHERE bidder_id = $1
       AND session_id = $2
       AND refund_status IN ('HELD', 'ELIGIBLE')
     RETURNING ${registrationColumns}`,
    [bidderId, sessionId],
  );
  return rows[0] ? mapRegistration(rows[0]) : null;
}

export async function insertDeposit({ bidderId, sessionId, amount, paymentMethod, transactionReference }, client) {
  const { rows } = await client.query(
    `INSERT INTO payment (payment_type, payment_status, amount, bidder_id,
       session_id, payment_date, payment_method, transaction_reference)
     VALUES ('DEPOSIT', 'PAID', $1, $2, $3, NOW(), $4, $5)
     ON CONFLICT (bidder_id, session_id)
       WHERE payment_type = 'DEPOSIT' AND payment_status IN ('PENDING', 'PAID')
     DO NOTHING
     RETURNING ${paymentColumns}`,
    [amount, bidderId, sessionId, paymentMethod, transactionReference],
  );
  return rows[0] ? mapPayment(rows[0]) : null;
}

const readColumns = `p.bidder_id, p.session_id, p.register_date, p.refund_status,
  s.session_type, s.session_status, s.start_time, s.end_time, s.deposit_amount,
  d.payment_id, d.payment_type, d.payment_status, d.transaction_reference,
  d.amount, d.payment_method, d.payment_date, d.due_date, d.listing_id`;
const readFrom = `FROM participates_in p
  JOIN auction_session s ON s.session_id = p.session_id
  LEFT JOIN payment d ON d.bidder_id = p.bidder_id AND d.session_id = p.session_id
    AND d.payment_type = 'DEPOSIT' AND d.payment_status = 'PAID'`;

function mapParticipation(row) {
  return {
    registration: mapRegistration(row),
    payment: mapPayment(row),
    session: {
      sessionId: row.session_id,
      sessionType: row.session_type,
      sessionStatus: row.session_status,
      startTime: row.start_time,
      endTime: row.end_time,
      depositAmount: row.deposit_amount,
    },
  };
}

export async function findParticipation(bidderId, sessionId, client = pool) {
  const { rows } = await client.query(
    `SELECT ${readColumns} ${readFrom}
     WHERE p.bidder_id = $1 AND p.session_id = $2`,
    [bidderId, sessionId],
  );
  return rows[0] ? mapParticipation(rows[0]) : null;
}

export async function listParticipations(bidderId, { page, limit }, client = pool) {
  // Count and page share a single statement snapshot, including empty pages.
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { rows } = await client.query(
    `WITH totals AS (
       SELECT COUNT(*) AS total_items FROM participates_in WHERE bidder_id = $1
     ), page_rows AS (
       SELECT ${readColumns} ${readFrom}
       WHERE p.bidder_id = $1
       ORDER BY p.register_date DESC, p.session_id DESC LIMIT $2 OFFSET $3
     )
     SELECT totals.total_items, page_rows.bidder_id, page_rows.session_id,
       page_rows.register_date, page_rows.refund_status, page_rows.session_type,
       page_rows.session_status, page_rows.start_time, page_rows.end_time,
       page_rows.deposit_amount, page_rows.payment_id, page_rows.payment_type,
       page_rows.payment_status, page_rows.transaction_reference, page_rows.amount,
       page_rows.payment_method, page_rows.payment_date, page_rows.due_date,
       page_rows.listing_id
     FROM totals LEFT JOIN page_rows ON true
     ORDER BY page_rows.register_date DESC, page_rows.session_id DESC`,
    [bidderId, limit, offset],
  );
  return {
    items: rows.filter((row) => row.session_id !== null).map(mapParticipation),
    totalItems: Number(rows[0].total_items),
  };
}

function mapSessionParticipationRow(row) {
  const bidder = {
    email: row.email,
    username: row.username,
    bidderType: row.bidder_type,
    accountStatus: row.account_status,
  };

  if (row.bidder_type === BIDDER_TYPES.INDIVIDUAL) {
    bidder.fname = row.fname;
    bidder.lname = row.lname;
  } else if (row.bidder_type === BIDDER_TYPES.DEALER) {
    bidder.companyName = row.company_name;
  }

  return {
    bidderId: row.bidder_id,
    sessionId: row.session_id,
    registerDate: row.register_date,
    refundStatus: row.refund_status,
    bidder,
    payment:
      row.payment_id !== null
        ? {
            paymentId: row.payment_id,
            amount: row.amount,
            paymentStatus: row.payment_status,
            paymentDate: row.payment_date,
            transactionReference: row.transaction_reference,
          }
        : null,
  };
}

export async function listSessionParticipations(
  sessionId,
  { refundStatus = null, limit, offset },
  client = pool,
) {
  // Count and page share a single statement snapshot, including empty pages.
  // Explicit user columns omit users.password.
  const { rows } = await client.query(
    `WITH filtered AS (
       SELECT
         p.bidder_id,
         p.session_id,
         p.register_date,
         p.refund_status
       FROM participates_in p
       WHERE p.session_id = $1
         AND ($2::text IS NULL OR p.refund_status = $2)
     ), page AS (
       SELECT bidder_id, session_id, register_date, refund_status
       FROM filtered
       ORDER BY register_date DESC, bidder_id DESC
       LIMIT $3 OFFSET $4::bigint
     )
     SELECT
       totals.total_items,
       p.bidder_id,
       p.session_id,
       p.register_date,
       p.refund_status,
       u.email,
       u.username,
       u.account_status,
       b.bidder_type,
       ib.fname,
       ib.lname,
       db.company_name,
       d.payment_id,
       d.amount,
       d.payment_status,
       d.payment_date,
       d.transaction_reference
     FROM (SELECT COUNT(*) AS total_items FROM filtered) totals
     LEFT JOIN page p ON TRUE
     LEFT JOIN users u ON u.user_id = p.bidder_id
     LEFT JOIN bidder b ON b.user_id = p.bidder_id
     LEFT JOIN individual_bidder ib ON ib.user_id = b.user_id
     LEFT JOIN dealer_bidder db ON db.user_id = b.user_id
     LEFT JOIN payment d
       ON d.bidder_id = p.bidder_id
       AND d.session_id = p.session_id
       AND d.payment_type = 'DEPOSIT'
       AND d.payment_status = 'PAID'
     ORDER BY p.register_date DESC, p.bidder_id DESC`,
    [sessionId, refundStatus, limit, offset],
  );

  return {
    totalItems: Number(rows[0].total_items),
    items: rows
      .filter((row) => row.bidder_id !== null)
      .map(mapSessionParticipationRow),
  };
}
