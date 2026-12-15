import { pool } from '../../db/pool.js';

export async function findEligibilityContext(
  bidderId,
  sessionId,
  client = pool,
) {
  const { rows } = await client.query(
    `SELECT
       u.account_status,
       b.verification_status,
       b.bidder_type,
       to_char(d.tax_card_expiry_date, 'YYYY-MM-DD') AS tax_card_expiry_date,
       s.session_id
     FROM bidder b
     JOIN users u ON b.user_id = u.user_id
     LEFT JOIN dealer_bidder d ON b.user_id = d.user_id
     LEFT JOIN auction_session s ON s.session_id = $2
     WHERE b.user_id = $1`,
    [bidderId, sessionId],
  );

  const row = rows[0];

  if (!row) {
    return null;
  }

  return {
    accountStatus: row.account_status,
    verificationStatus: row.verification_status,
    bidderType: row.bidder_type,
    taxCardExpiryDate: row.tax_card_expiry_date,
    sessionId: row.session_id,
  };
}