import { pool } from '../db/pool.js';

export async function checkEligibility(bidderId, sessionId, client = pool) {
  const result = await client.query(
    `SELECT u.account_status, b.verification_status, b.bidder_type, d.tax_card_expiry_date, s.session_id,
        s.end_time, d.tax_card_expiry_date > (s.end_time AT TIME ZONE 'Africa/Cairo')::date AS tax_card_valid
    FROM bidder b
    JOIN users u ON b.user_id = u.user_id
    LEFT JOIN dealer_bidder d ON b.user_id = d.user_id
    LEFT JOIN auction_session s ON s.session_id = $2
    WHERE b.user_id = $1`,
    [bidderId, sessionId],
  );
  if (result.rows.length === 0) {
    return {
      eligible: false,
      reasons: ['Bidder not found'],
    };
  }

  const bidder = result.rows[0];

  if (bidder.session_id === null) {
    return {
      eligible: false,
      reasons: ['Auction session not found'],
    };
  }

  const reasons = [];

  if (bidder.account_status !== 'ACTIVE') {
    reasons.push('Account is not active');
  }

  if (bidder.verification_status !== 'VERIFIED') {
    reasons.push('Bidder is not verified');
  }

  if (bidder.bidder_type === 'DEALER' && bidder.tax_card_valid !== true) {
    reasons.push('Tax card must expire after the auction session ends');
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}
