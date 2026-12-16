import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import {
  AUDIT_ACTOR_TYPES,
  SESSION_AUDIT_ACTIONS,
  USER_AUDIT_ACTIONS,
} from '../../src/config/constants.js';
import { pool, withTransaction } from '../../src/db/pool.js';
import {
  insertSessionAuditLog,
  insertUserAuditLog,
} from '../../src/modules/audit/audit.service.js';
import { seedSessionForUser } from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
  createSession,
} from '../helpers/factories.js';

describe('Audit module integration (helpers + /api/audit-logs)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('insertUserAuditLog & insertSessionAuditLog transactions', () => {
    it('writes matching audit_log and user_log rows for ADMIN and SYSTEM actors inside a transaction', async () => {
      const admin = await createAdmin();
      const bidder = await createBidder();

      const adminEntry = await withTransaction((client) =>
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.ADMIN,
            actionType: USER_AUDIT_ACTIONS.SUSPEND_USER,
            adminId: admin.userId,
            actionDescription: 'Suspicious bidding pattern under review',
            targetUserId: bidder.userId,
            previousAccountStatus: 'ACTIVE',
            newAccountStatus: 'SUSPENDED',
          },
          client,
        ),
      );

      expect(adminEntry).toMatchObject({
        logType: 'USER',
        actorType: 'ADMIN',
        actionType: 'SUSPEND_USER',
        actionDescription: 'Suspicious bidding pattern under review',
        adminId: admin.userId,
        targetUserId: bidder.userId,
        previousAccountStatus: 'ACTIVE',
        newAccountStatus: 'SUSPENDED',
      });

      // Verification & refund logs leave account status columns NULL.
      const systemEntry = await withTransaction((client) =>
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.SYSTEM,
            actionType: USER_AUDIT_ACTIONS.EXPIRE_DEALER_TAX_CARD,
            actionDescription: 'Tax card expired on 2026-01-01',
            targetUserId: bidder.userId,
          },
          client,
        ),
      );

      expect(systemEntry).toMatchObject({
        logType: 'USER',
        actorType: 'SYSTEM',
        actionType: 'EXPIRE_DEALER_TAX_CARD',
        adminId: null,
        targetUserId: bidder.userId,
        previousAccountStatus: null,
        newAccountStatus: null,
      });

      const counts = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM audit_log) AS audit_count,
           (SELECT COUNT(*)::int FROM user_log) AS user_log_count`,
      );
      expect(counts.rows[0]).toEqual({ audit_count: 2, user_log_count: 2 });
    });

    it('writes matching audit_log and session_log rows and rolls back atomically on transaction error', async () => {
      const admin = await createAdmin();
      const session = await createSession({ sessionStatus: 'SCHEDULED' });

      const committed = await withTransaction((client) =>
        insertSessionAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.ADMIN,
            actionType: SESSION_AUDIT_ACTIONS.APPROVE_SESSION,
            adminId: admin.userId,
            actionDescription: 'Approved after lot inspection',
            sessionId: session.sessionId,
            previousSessionStatus: 'PENDING_APPROVAL',
            newSessionStatus: 'SCHEDULED',
          },
          client,
        ),
      );

      expect(committed).toMatchObject({
        logType: 'SESSION',
        actorType: 'ADMIN',
        actionType: 'APPROVE_SESSION',
        adminId: admin.userId,
        sessionId: session.sessionId,
        previousSessionStatus: 'PENDING_APPROVAL',
        newSessionStatus: 'SCHEDULED',
      });

      await expect(
        withTransaction(async (client) => {
          await insertSessionAuditLog(
            {
              actorType: AUDIT_ACTOR_TYPES.SYSTEM,
              actionType: SESSION_AUDIT_ACTIONS.OPEN_SESSION,
              sessionId: session.sessionId,
              previousSessionStatus: 'SCHEDULED',
              newSessionStatus: 'LIVE',
            },
            client,
          );
          throw new Error('Simulated downstream failure');
        }),
      ).rejects.toThrow('Simulated downstream failure');

      const counts = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM audit_log) AS audit_count,
           (SELECT COUNT(*)::int FROM session_log) AS session_log_count`,
      );
      expect(counts.rows[0]).toEqual({ audit_count: 1, session_log_count: 1 });
    });
  });

  describe('RBAC & authentication on /api/audit-logs', () => {
    it('returns 401 when unauthenticated and 403 for BIDDER, SELLER, and SUSPENDED/BANNED ADMIN', async () => {
      const bidder = await createBidder();
      const seller = await createSeller();
      const admin = await createAdmin();

      const bidderTokens = await seedSessionForUser(bidder.userId);
      const sellerTokens = await seedSessionForUser(seller.userId);
      const adminTokens = await seedSessionForUser(admin.userId);

      const unauthList = await request(app).get('/api/audit-logs');
      expect(unauthList.status).toBe(401);

      const unauthDetail = await request(app).get('/api/audit-logs/1');
      expect(unauthDetail.status).toBe(401);

      const bidderRes = await request(app)
        .get('/api/audit-logs')
        .set('Cookie', [`sid=${bidderTokens.cookieValue}`]);
      expect(bidderRes.status).toBe(403);

      const sellerRes = await request(app)
        .get('/api/audit-logs')
        .set('Cookie', [`sid=${sellerTokens.cookieValue}`]);
      expect(sellerRes.status).toBe(403);

      await pool.query(
        `UPDATE users SET account_status = 'SUSPENDED' WHERE user_id = $1`,
        [admin.userId],
      );
      const suspendedAdminRes = await request(app)
        .get('/api/audit-logs')
        .set('Cookie', [`sid=${adminTokens.cookieValue}`]);
      expect(suspendedAdminRes.status).toBe(403);
    });
  });

  describe('GET /api/audit-logs filtering, pagination & detail', () => {
    it('returns an empty paginated list when no audit logs exist', async () => {
      const admin = await createAdmin();
      const adminTokens = await seedSessionForUser(admin.userId);

      const res = await request(app)
        .get('/api/audit-logs')
        .set('Cookie', [`sid=${adminTokens.cookieValue}`]);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        data: [],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPrevPage: false,
        },
      });
    });

    it('filters by logType, actorType, actionType, adminId, targetUserId, sessionId, and from/to with pagination', async () => {
      const admin1 = await createAdmin({
        email: 'admin.one@example.test',
        username: 'admin_one',
        fname: 'Mona',
        lname: 'Adel',
        department: 'Oversight',
      });
      const admin2 = await createAdmin({
        email: 'admin.two@example.test',
        username: 'admin_two',
      });
      const bidder1 = await createBidder({
        email: 'bidder.one@example.test',
        username: 'bidder_one',
      });
      const bidder2 = await createBidder({
        email: 'bidder.two@example.test',
        username: 'bidder_two',
      });
      const session1 = await createSession({ sessionStatus: 'LIVE' });
      const session2 = await createSession({ sessionStatus: 'SCHEDULED' });

      const log1 = await withTransaction((client) =>
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.ADMIN,
            actionType: USER_AUDIT_ACTIONS.APPROVE_BIDDER_VERIFICATION,
            adminId: admin1.userId,
            actionDescription: 'Documents verified',
            targetUserId: bidder1.userId,
          },
          client,
        ),
      );
      const log2 = await withTransaction((client) =>
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.SYSTEM,
            actionType: USER_AUDIT_ACTIONS.AUTO_DEFAULT_BIDDER,
            actionDescription: 'Missed 30% down payment deadline',
            targetUserId: bidder2.userId,
            previousAccountStatus: 'ACTIVE',
            newAccountStatus: 'DEFAULTED',
          },
          client,
        ),
      );
      const log3 = await withTransaction((client) =>
        insertSessionAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.ADMIN,
            actionType: SESSION_AUDIT_ACTIONS.SUSPEND_SESSION,
            adminId: admin2.userId,
            actionDescription: 'Emergency technical pause',
            sessionId: session1.sessionId,
            previousSessionStatus: 'LIVE',
            newSessionStatus: 'SUSPENDED',
          },
          client,
        ),
      );
      const log4 = await withTransaction((client) =>
        insertSessionAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.SYSTEM,
            actionType: SESSION_AUDIT_ACTIONS.OPEN_SESSION,
            sessionId: session2.sessionId,
            previousSessionStatus: 'SCHEDULED',
            newSessionStatus: 'LIVE',
          },
          client,
        ),
      );

      // Pin deterministic timestamps so ordering and date-range filters are exact.
      const timestamps = [
        [log1.logId, '2026-01-10T10:00:00Z'],
        [log2.logId, '2026-01-15T12:00:00Z'],
        [log3.logId, '2026-01-20T14:00:00Z'],
        [log4.logId, '2026-01-25T16:00:00Z'],
      ];
      for (const [logId, ts] of timestamps) {
        await pool.query(
          `UPDATE audit_log SET action_timestamp = $2 WHERE log_id = $1`,
          [logId, ts],
        );
      }

      const adminTokens = await seedSessionForUser(admin1.userId);
      const cookie = `sid=${adminTokens.cookieValue}`;

      // 1. Default newest-first order + pagination
      const page1 = await request(app)
        .get('/api/audit-logs?page=1&limit=2')
        .set('Cookie', [cookie]);
      expect(page1.status).toBe(200);
      expect(page1.body.data.map((row) => row.logId)).toEqual([
        log4.logId,
        log3.logId,
      ]);
      expect(page1.body.pagination).toEqual({
        page: 1,
        limit: 2,
        totalItems: 4,
        totalPages: 2,
        hasNextPage: true,
        hasPrevPage: false,
      });

      const page2 = await request(app)
        .get('/api/audit-logs?page=2&limit=2')
        .set('Cookie', [cookie]);
      expect(page2.status).toBe(200);
      expect(page2.body.data.map((row) => row.logId)).toEqual([
        log2.logId,
        log1.logId,
      ]);
      expect(page2.body.pagination).toEqual({
        page: 2,
        limit: 2,
        totalItems: 4,
        totalPages: 2,
        hasNextPage: false,
        hasPrevPage: true,
      });

      // 2. Individual & combined filters
      const userLogsRes = await request(app)
        .get('/api/audit-logs?logType=USER&actorType=SYSTEM')
        .set('Cookie', [cookie]);
      expect(userLogsRes.status).toBe(200);
      expect(userLogsRes.body.data.map((row) => row.logId)).toEqual([
        log2.logId,
      ]);

      const byAdminRes = await request(app)
        .get(`/api/audit-logs?adminId=${admin1.userId}`)
        .set('Cookie', [cookie]);
      expect(byAdminRes.status).toBe(200);
      expect(byAdminRes.body.data.map((row) => row.logId)).toEqual([
        log1.logId,
      ]);

      const byTargetUserRes = await request(app)
        .get(
          `/api/audit-logs?targetUserId=${bidder1.userId}&actionType=APPROVE_BIDDER_VERIFICATION`,
        )
        .set('Cookie', [cookie]);
      expect(byTargetUserRes.status).toBe(200);
      expect(byTargetUserRes.body.data.map((row) => row.logId)).toEqual([
        log1.logId,
      ]);

      const bySessionRes = await request(app)
        .get(`/api/audit-logs?sessionId=${session1.sessionId}`)
        .set('Cookie', [cookie]);
      expect(bySessionRes.status).toBe(200);
      expect(bySessionRes.body.data.map((row) => row.logId)).toEqual([
        log3.logId,
      ]);

      const byDateRangeRes = await request(app)
        .get(
          '/api/audit-logs?from=2026-01-15T12:00:00Z&to=2026-01-20T14:00:00Z',
        )
        .set('Cookie', [cookie]);
      expect(byDateRangeRes.status).toBe(200);
      expect(byDateRangeRes.body.data.map((row) => row.logId)).toEqual([
        log3.logId,
        log2.logId,
      ]);

      // 3. Detail endpoint for USER log (with actorAdmin, without password or nationalId)
      const userDetailRes = await request(app)
        .get(`/api/audit-logs/${log1.logId}`)
        .set('Cookie', [cookie]);
      expect(userDetailRes.status).toBe(200);
      expect(userDetailRes.body.auditLog).toEqual({
        logId: log1.logId,
        logType: 'USER',
        actorType: 'ADMIN',
        actionType: 'APPROVE_BIDDER_VERIFICATION',
        actionTimestamp: '2026-01-10T10:00:00.000Z',
        actionDescription: 'Documents verified',
        adminId: admin1.userId,
        actorAdmin: {
          userId: admin1.userId,
          email: 'admin.one@example.test',
          username: 'admin_one',
          fname: 'Mona',
          minit: null,
          lname: 'Adel',
          department: 'Oversight',
        },
        userLog: {
          targetUserId: bidder1.userId,
          previousAccountStatus: null,
          newAccountStatus: null,
          targetUser: {
            userId: bidder1.userId,
            email: 'bidder.one@example.test',
            username: 'bidder_one',
            userRole: 'BIDDER',
            accountStatus: 'ACTIVE',
          },
        },
        sessionLog: null,
      });
      expect('password' in userDetailRes.body.auditLog.actorAdmin).toBe(false);
      expect('nationalId' in userDetailRes.body.auditLog.actorAdmin).toBe(
        false,
      );
      expect('password' in userDetailRes.body.auditLog.userLog.targetUser).toBe(
        false,
      );

      // 4. Detail endpoint for SYSTEM SESSION log
      const sessionDetailRes = await request(app)
        .get(`/api/audit-logs/${log4.logId}`)
        .set('Cookie', [cookie]);
      expect(sessionDetailRes.status).toBe(200);
      expect(sessionDetailRes.body.auditLog).toEqual({
        logId: log4.logId,
        logType: 'SESSION',
        actorType: 'SYSTEM',
        actionType: 'OPEN_SESSION',
        actionTimestamp: '2026-01-25T16:00:00.000Z',
        actionDescription: null,
        adminId: null,
        actorAdmin: null,
        userLog: null,
        sessionLog: {
          sessionId: session2.sessionId,
          previousSessionStatus: 'SCHEDULED',
          newSessionStatus: 'LIVE',
          session: {
            sessionId: session2.sessionId,
            sessionType: 'SINGLE_VEHICLES',
            sessionStatus: 'SCHEDULED',
            sellerId: session2.sellerId,
            startTime: expect.any(String),
            endTime: expect.any(String),
          },
        },
      });
    });

    it('returns 400 for invalid query/path params and 404 for unknown logId', async () => {
      const admin = await createAdmin();
      const adminTokens = await seedSessionForUser(admin.userId);
      const cookie = `sid=${adminTokens.cookieValue}`;

      const badLimit = await request(app)
        .get('/api/audit-logs?limit=101')
        .set('Cookie', [cookie]);
      expect(badLimit.status).toBe(400);

      const badRange = await request(app)
        .get(
          '/api/audit-logs?from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z',
        )
        .set('Cookie', [cookie]);
      expect(badRange.status).toBe(400);

      const badAction = await request(app)
        .get('/api/audit-logs?actionType=INVALID')
        .set('Cookie', [cookie]);
      expect(badAction.status).toBe(400);

      const badLogId = await request(app)
        .get('/api/audit-logs/not-an-id')
        .set('Cookie', [cookie]);
      expect(badLogId.status).toBe(400);

      const missingLog = await request(app)
        .get('/api/audit-logs/9999999')
        .set('Cookie', [cookie]);
      expect(missingLog.status).toBe(404);
      expect(missingLog.body).toEqual({ error: 'Audit log not found' });
    });
  });
});
