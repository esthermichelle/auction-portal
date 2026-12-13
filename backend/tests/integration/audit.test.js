import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
  createSession,
} from '../helpers/factories.js';

function tokenFor(user) {
  return jwt.sign({ user_id: user.userId, role: user.userRole }, env.jwtSecret);
}

async function insertUserLog({ adminId, targetUserId, timestamp }) {
  const { rows } = await pool.query(
    `INSERT INTO audit_log (log_type, actor_type, action_type, action_timestamp, action_description, admin_id)
     VALUES ('USER', 'ADMIN', 'USER_ACCOUNT_STATUS_CHANGED', $1, 'User suspended', $2)
     RETURNING log_id`,
    [timestamp, adminId],
  );
  const logId = rows[0].log_id;
  await pool.query(
    `INSERT INTO user_log (log_id, target_user_id, previous_account_status, new_account_status)
     VALUES ($1, $2, 'ACTIVE', 'SUSPENDED')`,
    [logId, targetUserId],
  );
  return logId;
}

async function insertSessionLog({ adminId, sessionId, timestamp }) {
  const { rows } = await pool.query(
    `INSERT INTO audit_log (log_type, actor_type, action_type, action_timestamp, action_description, admin_id)
     VALUES ('SESSION', 'ADMIN', 'SESSION_CLOSED', $1, 'Session closed', $2)
     RETURNING log_id`,
    [timestamp, adminId],
  );
  const logId = rows[0].log_id;
  await pool.query(
    `INSERT INTO session_log (log_id, session_id, previous_session_status, new_session_status)
     VALUES ($1, $2, 'LIVE', 'CLOSED')`,
    [logId, sessionId],
  );
  return logId;
}

describe('audit log read endpoints (#66)', () => {
  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('lists rows newest-first with subtype details, Admin only', async () => {
    const admin = await createAdmin();
    const target = await createBidder();
    const { sessionId } = await createSession();
    const auth = `Bearer ${tokenFor(admin)}`;

    const olderUserLog = await insertUserLog({
      adminId: admin.userId,
      targetUserId: target.userId,
      timestamp: '2026-01-01T10:00:00Z',
    });
    const newerSessionLog = await insertSessionLog({
      adminId: admin.userId,
      sessionId,
      timestamp: '2026-01-02T10:00:00Z',
    });

    const res = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBe(2);
    expect(res.body.audit_logs[0].log_id).toBe(String(newerSessionLog));
    expect(res.body.audit_logs[0].subtype).toBe('session');
    expect(res.body.audit_logs[0].session_log.session_id).toBe(
      String(sessionId),
    );
    expect(res.body.audit_logs[0].session_log.new_session_status).toBe(
      'CLOSED',
    );
    expect(res.body.audit_logs[0].admin_id).toBe(String(admin.userId));

    expect(res.body.audit_logs[1].log_id).toBe(String(olderUserLog));
    expect(res.body.audit_logs[1].subtype).toBe('user');
    expect(res.body.audit_logs[1].user_log.target_user_id).toBe(
      String(target.userId),
    );
    expect(res.body.audit_logs[1].user_log.previous_account_status).toBe(
      'ACTIVE',
    );
    expect(res.body.audit_logs[1].user_log.new_account_status).toBe(
      'SUSPENDED',
    );
  });

  it('rejects anonymous and non-admin callers', async () => {
    const seller = await createSeller();

    const anonymous = await request(app).get('/api/admin/audit-logs');
    expect(anonymous.status).toBe(401);

    const asSeller = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${tokenFor(seller)}`);
    expect(asSeller.status).toBe(403);
  });

  it('filters by admin_id, action_type, subtype and date range, and paginates', async () => {
    const admin = await createAdmin();
    const otherAdmin = await createAdmin();
    const target = await createBidder();
    const { sessionId } = await createSession();
    const auth = `Bearer ${tokenFor(admin)}`;

    await insertUserLog({
      adminId: admin.userId,
      targetUserId: target.userId,
      timestamp: '2026-01-01T10:00:00Z',
    });
    await insertUserLog({
      adminId: otherAdmin.userId,
      targetUserId: target.userId,
      timestamp: '2026-01-03T10:00:00Z',
    });
    await insertSessionLog({
      adminId: admin.userId,
      sessionId,
      timestamp: '2026-01-02T10:00:00Z',
    });

    const byAdmin = await request(app)
      .get(`/api/admin/audit-logs?admin_id=${admin.userId}`)
      .set('Authorization', auth);
    expect(byAdmin.status).toBe(200);
    expect(byAdmin.body.pagination.total).toBe(2);
    expect(
      byAdmin.body.audit_logs.every((r) => r.admin_id === String(admin.userId)),
    ).toBe(true);

    const byAction = await request(app)
      .get('/api/admin/audit-logs?action_type=SESSION_CLOSED')
      .set('Authorization', auth);
    expect(byAction.body.pagination.total).toBe(1);
    expect(byAction.body.audit_logs[0].subtype).toBe('session');

    const bySubtype = await request(app)
      .get('/api/admin/audit-logs?subtype=user')
      .set('Authorization', auth);
    expect(bySubtype.body.pagination.total).toBe(2);

    const winSubtype = await request(app)
      .get('/api/admin/audit-logs?subtype=win')
      .set('Authorization', auth);
    expect(winSubtype.status).toBe(200);
    expect(winSubtype.body.pagination.total).toBe(0);
    expect(winSubtype.body.audit_logs).toEqual([]);

    const byRange = await request(app)
      .get(
        '/api/admin/audit-logs?from=2026-01-02T00:00:00Z&to=2026-01-02T23:59:59Z',
      )
      .set('Authorization', auth);
    expect(byRange.body.pagination.total).toBe(1);

    const page = await request(app)
      .get('/api/admin/audit-logs?limit=2&offset=2')
      .set('Authorization', auth);
    expect(page.body.audit_logs).toHaveLength(1);
    expect(page.body.pagination).toEqual({ limit: 2, offset: 2, total: 3 });

    const clamped = await request(app)
      .get('/api/admin/audit-logs?limit=999')
      .set('Authorization', auth);
    expect(clamped.status).toBe(200);
    expect(clamped.body.pagination.limit).toBe(200);
  });

  it('returns 400 for invalid filter values', async () => {
    const admin = await createAdmin();
    const auth = `Bearer ${tokenFor(admin)}`;

    for (const qs of [
      'limit=0',
      'limit=abc',
      'offset=-1',
      'admin_id=abc',
      'subtype=bogus',
      'from=not-a-date',
      'from=2026-01-03T00:00:00Z&to=2026-01-01T00:00:00Z',
    ]) {
      const res = await request(app)
        .get(`/api/admin/audit-logs?${qs}`)
        .set('Authorization', auth);
      expect(res.status, qs).toBe(400);
    }
  });

  it('reads a single audit log by id and 404s when missing', async () => {
    const admin = await createAdmin();
    const target = await createBidder();
    const auth = `Bearer ${tokenFor(admin)}`;
    const logId = await insertUserLog({
      adminId: admin.userId,
      targetUserId: target.userId,
      timestamp: '2026-01-01T10:00:00Z',
    });

    const res = await request(app)
      .get(`/api/admin/audit-logs/${logId}`)
      .set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(res.body.audit_log.subtype).toBe('user');
    expect(res.body.audit_log.user_log.target_user_id).toBe(
      String(target.userId),
    );

    const missing = await request(app)
      .get('/api/admin/audit-logs/999999')
      .set('Authorization', auth);
    expect(missing.status).toBe(404);
  });
});
