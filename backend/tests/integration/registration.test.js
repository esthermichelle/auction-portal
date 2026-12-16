import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';
import { createAdmin, createBidder, createSession } from '../helpers/factories.js';
import { registerForSession } from '../../src/modules/participations/participations.service.js';
import { cancelAuctionSession } from '../../src/modules/sessions/sessions.service.js';

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

// Create a valid upcoming auction session
async function createValidSession(overrides = {}) {
  return createSession({
    startTime: new Date(Date.now() + 3600000).toISOString(),
    endTime: new Date(Date.now() + 86400000).toISOString(),
    sessionStatus: 'SCHEDULED',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    ...overrides,
  });
}

describe('Session registration', () => {
  // Test 1: Successful registration
  it('registers an eligible bidder successfully', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();

    const result = await registerForSession(userId, sessionId);

    expect(result.registration.refundStatus).toBe('HELD');
    expect(result.payment.paymentType).toBe('DEPOSIT');
    expect(result.payment.paymentStatus).toBe('PAID');
    expect(result.payment.amount).toBe('5000.00');
    expect(result.payment.paymentMethod).toBe('SIMULATED');
    expect(result.payment.transactionReference).toMatch(/^SIM-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(result.payment.listingId).toBeNull();
    expect(result.payment.dueDate).toBeNull();
  });

  // Test 2: Ineligible bidder
  it('rejects an ineligible bidder', async () => {
    const { userId } = await createBidder({ accountStatus: 'DEFAULTED' });
    const { sessionId } = await createValidSession();

    await expect(
      registerForSession(userId, sessionId),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  // Test 3: Duplicate registration
  it('rejects duplicate registration', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();

    await registerForSession(userId, sessionId);

    await expect(
      registerForSession(userId, sessionId),
    ).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  // Test 4: Missing session
  it('rejects registration for a missing session', async () => {
    const { userId } = await createBidder();

    await expect(
      registerForSession(userId, 999999),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  // Test 5: Expired session
  it('rejects registration after the session ends', async () => {
    const { userId } = await createBidder();

    const { sessionId } = await createSession({
      startTime: new Date(Date.now() - 86400000).toISOString(),
      endTime: new Date(Date.now() - 3600000).toISOString(),
      sessionStatus: 'LIVE',
    });

    await expect(
      registerForSession(userId, sessionId),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'Auction session has ended',
    });
  });

  // Test 6: Cancelled session
  it('rejects registration for a cancelled session', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();

    await pool.query(
      `UPDATE auction_session
       SET session_status = 'CANCELLED'
       WHERE session_id = $1`,
      [sessionId],
    );

    await expect(
      registerForSession(userId, sessionId),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'Auction session is not open for registration',
    });
  });
  // Test 7: Concurrent registration
  it('prevents concurrent duplicate registrations', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();

    const results = await Promise.allSettled([
      registerForSession(userId, sessionId),
      registerForSession(userId, sessionId),
    ]);

    const successful = results.filter(
      (result) => result.status === 'fulfilled',
    );

    const failed = results.filter((result) => result.status === 'rejected');

    expect(successful.length).toBe(1);
    expect(failed.length).toBe(1);
    expect(failed[0].reason.statusCode).toBe(409);

    const registrations = await pool.query(
      `SELECT 1
     FROM participates_in
     WHERE bidder_id = $1 AND session_id = $2`,
      [userId, sessionId],
    );

    const payments = await pool.query(
      `SELECT 1
     FROM payment
     WHERE bidder_id = $1
     AND session_id = $2
     AND payment_type = 'DEPOSIT'`,
      [userId, sessionId],
    );

    expect(registrations.rows.length).toBe(1);
    expect(payments.rows.length).toBe(1);
  });

  // Test 8: Rollback when deposit insertion fails
  it('rolls back registration when a deposit already exists', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();

    // Create an existing deposit
    await pool.query(
      `INSERT INTO payment
      (payment_type, payment_status, amount,
       bidder_id, session_id, payment_date)
     VALUES ('DEPOSIT', 'PAID', 5000, $1, $2, NOW())`,
      [userId, sessionId],
    );

    await expect(
      registerForSession(userId, sessionId),
    ).rejects.toMatchObject({
      statusCode: 409,
    });

    const registrations = await pool.query(
      `SELECT 1
     FROM participates_in
     WHERE bidder_id = $1 AND session_id = $2`,
      [userId, sessionId],
    );

    const payments = await pool.query(
      `SELECT 1
     FROM payment
     WHERE bidder_id = $1
     AND session_id = $2
     AND payment_type = 'DEPOSIT'`,
      [userId, sessionId],
    );

    expect(registrations.rows.length).toBe(0);
    expect(payments.rows.length).toBe(1);
  });
  it.each(['DRAFT', 'PENDING_APPROVAL', 'LIVE', 'SUSPENDED', 'CLOSED', 'CANCELLED'])(
    'rejects registration for %s', async (sessionStatus) => {
      const { userId } = await createBidder();
      const { sessionId } = await createValidSession({ sessionStatus });
      await expect(registerForSession(userId, sessionId)).rejects.toMatchObject({ statusCode: 409 });
    },
  );

  it('rejects a scheduled session whose start time has already passed', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();
    await pool.query("UPDATE auction_session SET start_time = NOW() - INTERVAL '1 minute' WHERE session_id = $1", [sessionId]);
    await expect(registerForSession(userId, sessionId)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('allows two distinct eligible bidders to register concurrently with distinct references', async () => {
    const first = await createBidder();
    const second = await createBidder();
    const { sessionId } = await createValidSession();
    const [a, b] = await Promise.all([
      registerForSession(first.userId, sessionId),
      registerForSession(second.userId, sessionId),
    ]);
    expect(a.payment.transactionReference).not.toBe(b.payment.transactionReference);
  });

  it('rejects an individual in a bulk and scrap session without creating records', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession({ sessionType: 'BULK_AND_SCRAP' });
    await expect(registerForSession(userId, sessionId)).rejects.toMatchObject({ statusCode: 403 });
    const registrations = await pool.query('SELECT 1 FROM participates_in WHERE bidder_id = $1 AND session_id = $2', [userId, sessionId]);
    const payments = await pool.query('SELECT 1 FROM payment WHERE bidder_id = $1 AND session_id = $2', [userId, sessionId]);
    expect(registrations.rowCount).toBe(0);
    expect(payments.rowCount).toBe(0);
  });

  it('allows a verified dealer in a bulk and scrap session', async () => {
    const { userId } = await createBidder({ bidderType: 'DEALER' });
    const { sessionId } = await createValidSession({ sessionType: 'BULK_AND_SCRAP' });
    const result = await registerForSession(userId, sessionId);
    expect(result.registration.refundStatus).toBe('HELD');
  });
  it('keeps deposit and refund state consistent when cancellation races registration', async () => {
    const { userId } = await createBidder();
    const { userId: adminId } = await createAdmin();
    const { sessionId } = await createValidSession();
    const [registration, cancellation] = await Promise.allSettled([
      registerForSession(userId, sessionId),
      cancelAuctionSession(adminId, sessionId, 'Test cancellation'),
    ]);
    expect(cancellation.status).toBe('fulfilled');
    const { rows: sessions } = await pool.query('SELECT session_status FROM auction_session WHERE session_id = $1', [sessionId]);
    expect(sessions[0].session_status).toBe('CANCELLED');
    const { rows: participations } = await pool.query('SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2', [userId, sessionId]);
    const { rows: payments } = await pool.query('SELECT payment_status FROM payment WHERE bidder_id = $1 AND session_id = $2', [userId, sessionId]);
    if (registration.status === 'fulfilled') {
      expect(participations).toEqual([{ refund_status: 'ELIGIBLE' }]);
      expect(payments).toEqual([{ payment_status: 'PAID' }]);
    } else {
      expect(registration.reason.statusCode).toBe(409);
      expect(participations).toEqual([]);
      expect(payments).toEqual([]);
    }
  });
});
