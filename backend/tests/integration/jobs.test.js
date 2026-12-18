import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { env } from '../../src/config/env.js';
import { pool } from '../../src/db/pool.js';
import { createJobRunner } from '../../src/jobs/jobRunner.js';
import { jobTasks } from '../../src/jobs/jobs.tasks.js';
import { expireDealerTaxCard } from '../../src/modules/users/users.service.js';

import {
  createLiveAuction,
  createRegisteredBidder,
  insertBid,
  registerBidder,
} from '../helpers/bids-fixtures.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createBidder,
  createListing,
  createLot,
  createSession,
} from '../helpers/factories.js';
import {
  createAuth,
  expirePayment,
  seedWonListing,
} from '../helpers/payments-fixtures.js';

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

function createTestRunner() {
  return createJobRunner({
    tasks: jobTasks,
    intervalMs: 60_000,
    context: { config: env },
    logger: { log: vi.fn(), error: vi.fn() },
  });
}

// Creates a SCHEDULED session with one SCHEDULED listing, times relative to
// the database clock (hours; negative = in the past).
async function createScheduledSession(startOffsetHours, endOffsetHours) {
  const { sessionId } = await createSession({
    sessionStatus: 'SCHEDULED',
    sessionType: 'SINGLE_VEHICLES',
  });
  await pool.query(
    `UPDATE auction_session
     SET start_time = now() + make_interval(hours => $2),
         end_time = now() + make_interval(hours => $3)
     WHERE session_id = $1`,
    [sessionId, startOffsetHours, endOffsetHours],
  );
  const lot = await createLot({ lotStatus: 'LISTED' });
  const { listingId } = await createListing({
    sessionId,
    lotId: lot.lotId,
    listingStatus: 'SCHEDULED',
  });
  return { sessionId, listingId, lotId: lot.lotId };
}

async function endSession(sessionId) {
  await pool.query(
    `UPDATE auction_session
     SET end_time = clock_timestamp() - INTERVAL '1 second'
     WHERE session_id = $1`,
    [sessionId],
  );
}

async function one(sql, params) {
  const { rows } = await pool.query(sql, params);
  return rows[0];
}

async function sessionLogActions(sessionId) {
  const { rows } = await pool.query(
    `SELECT a.action_type, a.actor_type, a.admin_id
     FROM audit_log a JOIN session_log s ON s.log_id = a.log_id
     WHERE s.session_id = $1 ORDER BY a.log_id`,
    [sessionId],
  );
  return rows;
}

async function userLogs(userId, actionType) {
  const { rows } = await pool.query(
    `SELECT a.actor_type, a.admin_id, a.action_description,
            u.previous_account_status, u.new_account_status
     FROM audit_log a JOIN user_log u ON u.log_id = a.log_id
     WHERE u.target_user_id = $1 AND a.action_type = $2`,
    [userId, actionType],
  );
  return rows;
}

async function countAuditRows() {
  return Number((await one('SELECT COUNT(*) AS n FROM audit_log')).n);
}

describe('background jobs: one runner pass', () => {
  it('opens due sessions and leaves future ones alone', async () => {
    const due = await createScheduledSession(-1, 1);
    const future = await createScheduledSession(1, 2);

    const results = await createTestRunner().runOnce();

    expect(results['open-due-sessions']).toEqual({ processed: 1 });
    expect(
      (
        await one(
          'SELECT session_status FROM auction_session WHERE session_id = $1',
          [due.sessionId],
        )
      ).session_status,
    ).toBe('LIVE');
    expect(
      (
        await one(
          'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
          [due.listingId],
        )
      ).listing_status,
    ).toBe('LIVE');
    expect(
      (
        await one(
          'SELECT session_status FROM auction_session WHERE session_id = $1',
          [future.sessionId],
        )
      ).session_status,
    ).toBe('SCHEDULED');
    expect(await sessionLogActions(due.sessionId)).toEqual([
      { action_type: 'OPEN_SESSION', actor_type: 'SYSTEM', admin_id: null },
    ]);
  });

  it('opens and then closes a session whose whole window passed while SCHEDULED', async () => {
    const missed = await createScheduledSession(-3, -1);
    const bidder = await createBidder();
    await registerBidder(bidder.userId, missed.sessionId);

    await createTestRunner().runOnce();

    expect(
      (
        await one(
          'SELECT session_status FROM auction_session WHERE session_id = $1',
          [missed.sessionId],
        )
      ).session_status,
    ).toBe('CLOSED');
    expect(
      await one(
        `SELECT al.listing_status, l.lot_status FROM auction_listing al
         JOIN lot l ON l.lot_id = al.lot_id WHERE al.listing_id = $1`,
        [missed.listingId],
      ),
    ).toEqual({ listing_status: 'UNSOLD', lot_status: 'AVAILABLE' });
    expect(
      (
        await one(
          'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
          [bidder.userId, missed.sessionId],
        )
      ).refund_status,
    ).toBe('ELIGIBLE');
    expect(
      (await sessionLogActions(missed.sessionId)).map((r) => r.action_type),
    ).toEqual(['OPEN_SESSION', 'CLOSE_SESSION']);
  });

  it('closes LIVE sessions past end_time and picks the winner', async () => {
    const { sessionId, listingId } = await createLiveAuction();
    const winner = await createRegisteredBidder(sessionId);
    await insertBid(winner.userId, listingId, '10000.00');
    await endSession(sessionId);

    const results = await createTestRunner().runOnce();

    expect(results['close-ended-sessions']).toMatchObject({
      processed: 1,
      failed: 0,
    });
    expect(
      await one(
        'SELECT listing_status, winner_bidder_id FROM auction_listing WHERE listing_id = $1',
        [listingId],
      ),
    ).toEqual({
      listing_status: 'PENDING_APPROVAL',
      winner_bidder_id: String(winner.userId),
    });
    expect((await sessionLogActions(sessionId)).at(-1)).toEqual({
      action_type: 'CLOSE_SESSION',
      actor_type: 'SYSTEM',
      admin_id: null,
    });
  });

  it('defaults overdue installments with a SYSTEM AUTO_DEFAULT_BIDDER log', async () => {
    const { bidder, listing, downPayment } = await seedWonListing();
    await expirePayment(downPayment.paymentId);

    const results = await createTestRunner().runOnce();

    expect(results['process-overdue-payments']).toMatchObject({
      processed: 1,
      failed: 0,
    });
    expect(
      (
        await one('SELECT payment_status FROM payment WHERE payment_id = $1', [
          downPayment.paymentId,
        ])
      ).payment_status,
    ).toBe('OVERDUE');
    expect(
      (
        await one(
          'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
          [listing.listingId],
        )
      ).listing_status,
    ).toBe('DEFAULTED');
    expect(
      (
        await one('SELECT account_status FROM users WHERE user_id = $1', [
          bidder.userId,
        ])
      ).account_status,
    ).toBe('DEFAULTED');
    expect(await userLogs(bidder.userId, 'AUTO_DEFAULT_BIDDER')).toHaveLength(
      1,
    );
  });

  it('expires VERIFIED dealers whose tax card date passed, and only those', async () => {
    const expired = await createBidder({
      bidderType: 'DEALER',
      taxCardExpiryDate: '2020-01-01',
    });
    const valid = await createBidder({
      bidderType: 'DEALER',
      taxCardExpiryDate: '2099-12-31',
    });
    const pending = await createBidder({
      bidderType: 'DEALER',
      taxCardExpiryDate: '2020-01-01',
      verificationStatus: 'PENDING',
    });
    const individual = await createBidder();

    const results = await createTestRunner().runOnce();

    expect(results['expire-dealer-tax-cards']).toEqual({
      processed: 1,
      skipped: 0,
      failed: 0,
    });
    const status = async (u) =>
      (
        await one('SELECT verification_status FROM bidder WHERE user_id = $1', [
          u.userId,
        ])
      ).verification_status;
    expect(await status(expired)).toBe('EXPIRED');
    expect(await status(valid)).toBe('VERIFIED');
    expect(await status(pending)).toBe('PENDING');
    expect(await status(individual)).toBe('VERIFIED');

    const logs = await userLogs(expired.userId, 'EXPIRE_DEALER_TAX_CARD');
    expect(logs).toEqual([
      {
        actor_type: 'SYSTEM',
        admin_id: null,
        action_description:
          'Dealer tax card expired on 2020-01-01; verification VERIFIED -> EXPIRED',
        previous_account_status: null,
        new_account_status: null,
      },
    ]);
  });

  it('deletes login sessions past their absolute or idle timeout and keeps live ones', async () => {
    const user = await createBidder();
    const absolute = await createAuth(user.userId);
    const idle = await createAuth(user.userId);
    const live = await createAuth(user.userId);
    await pool.query(
      `UPDATE user_sessions
       SET created_at = now() - INTERVAL '10 hours',
           expires_at = now() - INTERVAL '1 minute'
       WHERE session_id = $1`,
      [absolute.sessionId],
    );
    await pool.query(
      `UPDATE user_sessions
       SET last_active_at = now() - make_interval(mins => $2)
       WHERE session_id = $1`,
      [idle.sessionId, env.sessionIdleTimeoutMinutes + 1],
    );

    const results = await createTestRunner().runOnce();

    expect(results['delete-expired-login-sessions']).toEqual({ processed: 2 });
    const { rows } = await pool.query('SELECT session_id FROM user_sessions');
    expect(rows.map((r) => r.session_id)).toEqual([live.sessionId]);
  });

  it('is idempotent: a second pass changes nothing and writes no audit rows', async () => {
    await createScheduledSession(-3, -1);
    const { sessionId, listingId } = await createLiveAuction();
    const bidder = await createRegisteredBidder(sessionId);
    await insertBid(bidder.userId, listingId, '10000.00');
    await endSession(sessionId);
    const { downPayment } = await seedWonListing();
    await expirePayment(downPayment.paymentId);
    await createBidder({
      bidderType: 'DEALER',
      taxCardExpiryDate: '2020-01-01',
    });

    const runner = createTestRunner();
    await runner.runOnce();
    const auditAfterFirst = await countAuditRows();
    const second = await runner.runOnce();

    expect(await countAuditRows()).toBe(auditAfterFirst);
    expect(second).toEqual({
      'open-due-sessions': { processed: 0 },
      'close-ended-sessions': { processed: 0, skipped: 0, failed: 0 },
      'process-overdue-payments': { processed: 0, skipped: 0, failed: 0 },
      'expire-dealer-tax-cards': { processed: 0, skipped: 0, failed: 0 },
      'delete-expired-login-sessions': { processed: 0 },
    });
  });

  it('two runners racing on the same rows produce one change each', async () => {
    const { sessionId } = await createLiveAuction();
    await endSession(sessionId);
    const dealer = await createBidder({
      bidderType: 'DEALER',
      taxCardExpiryDate: '2020-01-01',
    });

    const [a, b] = await Promise.all([
      createTestRunner().runOnce(),
      createTestRunner().runOnce(),
    ]);

    for (const name of ['close-ended-sessions', 'expire-dealer-tax-cards']) {
      expect(a[name].processed + b[name].processed).toBe(1);
      expect(a[name].failed + b[name].failed).toBe(0);
    }
    expect(
      (await sessionLogActions(sessionId)).filter(
        (r) => r.action_type === 'CLOSE_SESSION',
      ),
    ).toHaveLength(1);
    expect(
      await userLogs(dealer.userId, 'EXPIRE_DEALER_TAX_CARD'),
    ).toHaveLength(1);
  });
});

describe('expireDealerTaxCard', () => {
  it('is a no-op for unknown users and non-bidders', async () => {
    expect(await expireDealerTaxCard('999999999')).toEqual({ expired: false });
  });
});
