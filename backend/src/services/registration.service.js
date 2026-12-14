import { withTransaction } from '../db/pool.js';
import { AppError } from '../errors/AppError.js';

export async function registerForSession(
  bidderId,
  sessionId,
  checkEligibility,
) {
  if (typeof checkEligibility !== 'function') {
    throw new TypeError('Eligibility service is required');
  }

  return withTransaction(async (client) => {
    const sessionResult = await client.query(
      `SELECT session_id, deposit_amount, end_time, session_status
       FROM auction_session
       WHERE session_id = $1
       FOR SHARE`,
      [sessionId],
    );

    if (sessionResult.rows.length === 0) {
      throw new AppError(404, 'Auction session not found');
    }

    const session = sessionResult.rows[0];
    // Check whether the auction has ended
    if (new Date(session.end_time) <= new Date()) {
      throw new AppError(409, 'Auction session has ended');
    }
    // Check session status
    if (!['SCHEDULED', 'LIVE'].includes(session.session_status)) {
      throw new AppError(409, 'Auction session is not open for registration');
    }
    // Check bidder eligibility
    const eligibility = await checkEligibility(bidderId, sessionId, client);

    if (!eligibility.eligible) {
      throw new AppError(403, 'Bidder is not eligible', eligibility.reasons);
    }

    // Check duplicate registration
    const existingRegistration = await client.query(
      `SELECT 1
    FROM participates_in
    WHERE bidder_id = $1
    AND session_id = $2`,
      [bidderId, sessionId],
    );

    if (existingRegistration.rows.length > 0) {
      throw new AppError(409, 'Bidder already registered');
    }
    // Insert participation record
    const registrationResult = await client.query(
      `INSERT INTO participates_in (bidder_id, session_id, refund_status)
    VALUES ($1, $2, 'HELD')
    ON CONFLICT (bidder_id, session_id) DO NOTHING
    RETURNING *`,
      [bidderId, sessionId],
    );

    if (registrationResult.rows.length === 0) {
      throw new AppError(409, 'Bidder already registered');
    }

    // Insert deposit payment
    const paymentResult = await client.query(
      `INSERT INTO payment(payment_type, payment_status, amount, bidder_id, session_id, payment_date)
    VALUES ('DEPOSIT', 'PAID', $1, $2, $3, NOW())
    ON CONFLICT (bidder_id, session_id)
    WHERE payment_type = 'DEPOSIT'
    AND payment_status IN ('PENDING', 'PAID')
    DO NOTHING
    RETURNING *`,
      [session.deposit_amount, bidderId, sessionId],
    );

    if (paymentResult.rows.length === 0) {
      throw new AppError(409, 'A deposit already exists for this session');
    }
    // Return registration details
    return {
      registration: registrationResult.rows[0],
      payment: paymentResult.rows[0],
    };
  });
}
