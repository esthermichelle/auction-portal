import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import * as auditRepository from '../../src/modules/audit/audit.repository.js';
import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';
import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';
import { registerBidder } from '../helpers/bids-fixtures.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
  createSession,
} from '../helpers/factories.js';

const app = createApp();

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

async function createAuth(userId) {
  const tokens = generateSessionTokens();
  await createAuthSession({
    sessionId: tokens.sessionId,
    secretHash: tokens.secretHash,
    csrfToken: tokens.csrfToken,
    userId,
    absoluteTimeoutHours: 8,
  });

  return {
    cookie: `${getSessionCookieName('test')}=${tokens.cookieValue}`,
    csrfToken: tokens.csrfToken,
  };
}

function post(path, auth) {
  return request(app)
    .post(path)
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken);
}

async function seedParticipation(refundStatus = 'ELIGIBLE') {
  const admin = await createAdmin();
  const seller = await createSeller();
  const bidder = await createBidder();
  const session = await createSession({
    sellerId: seller.userId,
    sessionStatus: 'CLOSED',
    depositAmount: '5000.00',
  });
  await registerBidder(bidder.userId, session.sessionId, {
    refundStatus,
    depositAmount: '5000.00',
  });

  return { admin, seller, bidder, session };
}

async function getUserLogs(targetUserId) {
  const { rows } = await pool.query(
    `SELECT
       a.actor_type,
       a.admin_id,
       a.action_type,
       a.action_description,
       ul.target_user_id,
       ul.previous_account_status,
       ul.new_account_status
     FROM user_log ul
     JOIN audit_log a ON a.log_id = ul.log_id
     WHERE ul.target_user_id = $1
     ORDER BY a.log_id`,
    [targetUserId],
  );
  return rows;
}

describe('POST /api/sessions/:sessionId/participations/:bidderId/refund', () => {
  it('marks an ELIGIBLE deposit as REFUNDED and writes an ADMIN REFUND_DEPOSIT audit log', async () => {
    const { admin, bidder, session } = await seedParticipation('ELIGIBLE');
    const adminAuth = await createAuth(admin.userId);

    const res = await post(
      `/api/sessions/${session.sessionId}/participations/${bidder.userId}/refund`,
      adminAuth,
    )
      .send({ reason: 'Bank transfer #TRX-4410 confirmed' })
      .expect(200);

    expect(res.body.registration).toMatchObject({
      bidderId: bidder.userId,
      sessionId: session.sessionId,
      refundStatus: 'REFUNDED',
    });

    const {
      rows: [part],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [bidder.userId, session.sessionId],
    );
    expect(part.refund_status).toBe('REFUNDED');

    // Original DEPOSIT payment stays PAID.
    const {
      rows: [deposit],
    } = await pool.query(
      `SELECT payment_status FROM payment WHERE bidder_id = $1 AND session_id = $2 AND payment_type = 'DEPOSIT'`,
      [bidder.userId, session.sessionId],
    );
    expect(deposit.payment_status).toBe('PAID');

    const logs = await getUserLogs(bidder.userId);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      actor_type: 'ADMIN',
      admin_id: admin.userId,
      action_type: 'REFUND_DEPOSIT',
      action_description: 'Bank transfer #TRX-4410 confirmed',
      target_user_id: bidder.userId,
      previous_account_status: null,
      new_account_status: null,
    });
  });

  it('allows omitting the optional body/reason when confirming a refund', async () => {
    const { admin, bidder, session } = await seedParticipation('ELIGIBLE');
    const adminAuth = await createAuth(admin.userId);

    const res = await post(
      `/api/sessions/${session.sessionId}/participations/${bidder.userId}/refund`,
      adminAuth,
    ).expect(200);

    expect(res.body.registration.refundStatus).toBe('REFUNDED');
    const logs = await getUserLogs(bidder.userId);
    expect(logs).toHaveLength(1);
    expect(logs[0].action_type).toBe('REFUND_DEPOSIT');
  });

  it.each(['HELD', 'REFUNDED', 'FORFEITED'])(
    'rejects refunding a participation in %s status (409)',
    async (refundStatus) => {
      const { admin, bidder, session } = await seedParticipation(refundStatus);
      const adminAuth = await createAuth(admin.userId);

      await post(
        `/api/sessions/${session.sessionId}/participations/${bidder.userId}/refund`,
        adminAuth,
      ).expect(409);

      expect(await getUserLogs(bidder.userId)).toEqual([]);
    },
  );

  it('enforces ADMIN role, auth, CSRF, validation, and 404s', async () => {
    const { admin, seller, bidder, session } =
      await seedParticipation('ELIGIBLE');
    const adminAuth = await createAuth(admin.userId);
    const sellerAuth = await createAuth(seller.userId);
    const bidderAuth = await createAuth(bidder.userId);
    const path = `/api/sessions/${session.sessionId}/participations/${bidder.userId}/refund`;

    await request(app).post(path).expect(401);
    await request(app).post(path).set('Cookie', adminAuth.cookie).expect(403);
    await post(path, sellerAuth).expect(403);
    await post(path, bidderAuth).expect(403);

    await post(path, adminAuth).send({ reason: '   ' }).expect(400);
    await post(
      `/api/sessions/abc/participations/${bidder.userId}/refund`,
      adminAuth,
    ).expect(400);

    await post(
      `/api/sessions/999999999/participations/${bidder.userId}/refund`,
      adminAuth,
    ).expect(404);
    await post(
      `/api/sessions/${session.sessionId}/participations/999999999/refund`,
      adminAuth,
    ).expect(404);
  });

  it('serializes concurrent refund requests so only one succeeds and writes one audit log', async () => {
    const { admin, bidder, session } = await seedParticipation('ELIGIBLE');
    const adminAuth = await createAuth(admin.userId);
    const path = `/api/sessions/${session.sessionId}/participations/${bidder.userId}/refund`;

    const responses = await Promise.all([
      post(path, adminAuth),
      post(path, adminAuth),
    ]);

    expect(
      responses.map(({ status }) => status).sort((a, b) => a - b),
    ).toEqual([200, 409]);
    expect(await getUserLogs(bidder.userId)).toHaveLength(1);
  });

  it('rolls back refund status update if audit log insert fails', async () => {
    const { admin, bidder, session } = await seedParticipation('ELIGIBLE');
    const adminAuth = await createAuth(admin.userId);

    vi.spyOn(auditRepository, 'insertUserAuditLog').mockRejectedValueOnce(
      new Error('Simulated audit failure'),
    );

    await post(
      `/api/sessions/${session.sessionId}/participations/${bidder.userId}/refund`,
      adminAuth,
    ).expect(500);

    const {
      rows: [part],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [bidder.userId, session.sessionId],
    );
    expect(part.refund_status).toBe('ELIGIBLE');
    expect(await getUserLogs(bidder.userId)).toEqual([]);
  });
});
