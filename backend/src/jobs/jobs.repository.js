import { pool } from '../db/pool.js';

// Plain reads that only pick candidates. Each service locks and re-checks the
// row inside its own transaction, so a stale or concurrent pick is harmless.

export async function findEndedLiveSessionIds(limit, client = pool) {
  const { rows } = await client.query(
    `SELECT session_id FROM auction_session
     WHERE session_status = 'LIVE' AND end_time <= now()
     ORDER BY end_time, session_id
     LIMIT $1`,
    [limit],
  );
  return rows.map((row) => row.session_id);
}

export async function findOverdueInstallmentIds(limit, client = pool) {
  const { rows } = await client.query(
    `SELECT payment_id FROM payment
     WHERE payment_status = 'PENDING'
       AND payment_type IN ('DOWN_PAYMENT', 'FINAL_BALANCE')
       AND due_date < now()
     ORDER BY due_date, payment_id
     LIMIT $1`,
    [limit],
  );
  return rows.map((row) => row.payment_id);
}

export async function findExpiredVerifiedDealerIds(limit, client = pool) {
  const { rows } = await client.query(
    `SELECT b.user_id FROM bidder b
     JOIN dealer_bidder db ON db.user_id = b.user_id
     WHERE b.verification_status = 'VERIFIED'
       AND db.tax_card_expiry_date < (now() AT TIME ZONE 'UTC')::date
     ORDER BY b.user_id
     LIMIT $1`,
    [limit],
  );
  return rows.map((row) => row.user_id);
}
