import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import {
  AUDIT_ACTOR_TYPES,
  USER_AUDIT_ACTIONS,
} from '../../src/config/constants.js';
import { pool, withTransaction } from '../../src/db/pool.js';
import { insertUserAuditLog } from '../../src/modules/audit/audit.service.js';
import { seedSessionForUser } from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
} from '../helpers/factories.js';

function utcDateOffsetDays(days) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

describe('Users module integration (Step 1D: status, verification & resubmission)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('PATCH /api/users/:userId/status', () => {
    it('enforces auth, ADMIN RBAC, CSRF, and blocks targeting any ADMIN (including self) with 403', async () => {
      const admin1 = await createAdmin();
      const admin2 = await createAdmin();
      const seller = await createSeller();
      const bidder = await createBidder();

      const admin1Tokens = await seedSessionForUser(admin1.userId);
      const sellerTokens = await seedSessionForUser(seller.userId);
      const bidderTokens = await seedSessionForUser(bidder.userId);

      const unauth = await request(app)
        .patch(`/api/users/${bidder.userId}/status`)
        .send({ accountStatus: 'SUSPENDED', reason: 'Violation' });
      expect(unauth.status).toBe(401);

      const sellerAttempt = await request(app)
        .patch(`/api/users/${bidder.userId}/status`)
        .set('Cookie', [`sid=${sellerTokens.cookieValue}`])
        .set('X-CSRF-Token', sellerTokens.csrfToken)
        .send({ accountStatus: 'SUSPENDED', reason: 'Violation' });
      expect(sellerAttempt.status).toBe(403);

      const bidderAttempt = await request(app)
        .patch(`/api/users/${seller.userId}/status`)
        .set('Cookie', [`sid=${bidderTokens.cookieValue}`])
        .set('X-CSRF-Token', bidderTokens.csrfToken)
        .send({ accountStatus: 'SUSPENDED', reason: 'Violation' });
      expect(bidderAttempt.status).toBe(403);

      const missingCsrf = await request(app)
        .patch(`/api/users/${bidder.userId}/status`)
        .set('Cookie', [`sid=${admin1Tokens.cookieValue}`])
        .send({ accountStatus: 'SUSPENDED', reason: 'Violation' });
      expect(missingCsrf.status).toBe(403);

      // Admin targeting another Admin -> 403
      const targetOtherAdmin = await request(app)
        .patch(`/api/users/${admin2.userId}/status`)
        .set('Cookie', [`sid=${admin1Tokens.cookieValue}`])
        .set('X-CSRF-Token', admin1Tokens.csrfToken)
        .send({ accountStatus: 'SUSPENDED', reason: 'Policy violation' });
      expect(targetOtherAdmin.status).toBe(403);

      // Admin targeting self -> 403
      const targetSelf = await request(app)
        .patch(`/api/users/${admin1.userId}/status`)
        .set('Cookie', [`sid=${admin1Tokens.cookieValue}`])
        .set('X-CSRF-Token', admin1Tokens.csrfToken)
        .send({ accountStatus: 'BANNED', reason: 'Self ban attempt' });
      expect(targetSelf.status).toBe(403);

      const auditCount = await pool.query(
        `SELECT COUNT(*)::int AS count FROM audit_log`,
      );
      expect(auditCount.rows[0].count).toBe(0);
    });

    it('transitions SELLER/BIDDER statuses with USER_LOG audit entries and revokes user_sessions on SUSPENDED/BANNED', async () => {
      const admin = await createAdmin();
      const bidder = await createBidder({ accountStatus: 'ACTIVE' });
      const seller = await createSeller({ accountStatus: 'ACTIVE' });
      const defaultedBidder = await createBidder({
        accountStatus: 'DEFAULTED',
      });

      const adminTokens = await seedSessionForUser(admin.userId);
      const bidderSession1 = await seedSessionForUser(bidder.userId);
      const bidderSession2 = await seedSessionForUser(bidder.userId);
      const sellerSession = await seedSessionForUser(seller.userId);
      const adminCookie = `sid=${adminTokens.cookieValue}`;

      // 1. ACTIVE -> SUSPENDED revokes all sessions immediately
      const suspendRes = await request(app)
        .patch(`/api/users/${bidder.userId}/status`)
        .set('Cookie', [adminCookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          accountStatus: 'SUSPENDED',
          reason: 'Suspicious bidding pattern',
        });
      expect(suspendRes.status).toBe(200);
      expect(suspendRes.body.user.accountStatus).toBe('SUSPENDED');

      const bidderSessionsAfterSuspend = await pool.query(
        `SELECT COUNT(*)::int AS count FROM user_sessions WHERE user_id = $1`,
        [bidder.userId],
      );
      expect(bidderSessionsAfterSuspend.rows[0].count).toBe(0);

      // Previously valid cookies are immediately rejected
      const staleCookie1 = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${bidderSession1.cookieValue}`]);
      expect(staleCookie1.status).toBe(401);
      const staleCookie2 = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [`sid=${bidderSession2.cookieValue}`]);
      expect(staleCookie2.status).toBe(401);

      // 2. SUSPENDED -> ACTIVE (REACTIVATE_USER)
      const reactivateRes = await request(app)
        .patch(`/api/users/${bidder.userId}/status`)
        .set('Cookie', [adminCookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          accountStatus: 'ACTIVE',
          reason: 'Investigation cleared bidder',
        });
      expect(reactivateRes.status).toBe(200);
      expect(reactivateRes.body.user.accountStatus).toBe('ACTIVE');

      // 3. ACTIVE -> BANNED on seller revokes session
      const banSellerRes = await request(app)
        .patch(`/api/users/${seller.userId}/status`)
        .set('Cookie', [adminCookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ accountStatus: 'BANNED', reason: 'Confirmed fraud' });
      expect(banSellerRes.status).toBe(200);
      expect(banSellerRes.body.user.accountStatus).toBe('BANNED');

      const staleSellerCookie = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${sellerSession.cookieValue}`]);
      expect(staleSellerCookie.status).toBe(401);

      // 4. BANNED -> ACTIVE (RESTORE_BANNED_USER)
      const restoreBannedRes = await request(app)
        .patch(`/api/users/${seller.userId}/status`)
        .set('Cookie', [adminCookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          accountStatus: 'ACTIVE',
          reason: 'Appeal approved by oversight board',
        });
      expect(restoreBannedRes.status).toBe(200);
      expect(restoreBannedRes.body.user.accountStatus).toBe('ACTIVE');

      // 5. SUSPENDED -> BANNED
      await request(app)
        .patch(`/api/users/${bidder.userId}/status`)
        .set('Cookie', [adminCookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ accountStatus: 'SUSPENDED', reason: 'Repeated violation' });
      const escalateBanRes = await request(app)
        .patch(`/api/users/${bidder.userId}/status`)
        .set('Cookie', [adminCookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          accountStatus: 'BANNED',
          reason: 'Escalated to permanent ban',
        });
      expect(escalateBanRes.status).toBe(200);
      expect(escalateBanRes.body.user.accountStatus).toBe('BANNED');

      // 6. DEFAULTED -> ACTIVE (RESTORE_DEFAULTED_USER)
      const restoreDefaultedRes = await request(app)
        .patch(`/api/users/${defaultedBidder.userId}/status`)
        .set('Cookie', [adminCookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          accountStatus: 'ACTIVE',
          reason: 'Offline penalty receipt #8841 confirmed',
        });
      expect(restoreDefaultedRes.status).toBe(200);
      expect(restoreDefaultedRes.body.user.accountStatus).toBe('ACTIVE');

      const auditRows = await pool.query(
        `SELECT a.action_type, a.action_description, a.admin_id,
                ul.target_user_id, ul.previous_account_status, ul.new_account_status
         FROM audit_log a
         INNER JOIN user_log ul ON ul.log_id = a.log_id
         ORDER BY a.log_id ASC`,
      );
      expect(auditRows.rows).toEqual([
        {
          action_type: 'SUSPEND_USER',
          action_description: 'Suspicious bidding pattern',
          admin_id: admin.userId,
          target_user_id: bidder.userId,
          previous_account_status: 'ACTIVE',
          new_account_status: 'SUSPENDED',
        },
        {
          action_type: 'REACTIVATE_USER',
          action_description: 'Investigation cleared bidder',
          admin_id: admin.userId,
          target_user_id: bidder.userId,
          previous_account_status: 'SUSPENDED',
          new_account_status: 'ACTIVE',
        },
        {
          action_type: 'BAN_USER',
          action_description: 'Confirmed fraud',
          admin_id: admin.userId,
          target_user_id: seller.userId,
          previous_account_status: 'ACTIVE',
          new_account_status: 'BANNED',
        },
        {
          action_type: 'RESTORE_BANNED_USER',
          action_description: 'Appeal approved by oversight board',
          admin_id: admin.userId,
          target_user_id: seller.userId,
          previous_account_status: 'BANNED',
          new_account_status: 'ACTIVE',
        },
        {
          action_type: 'SUSPEND_USER',
          action_description: 'Repeated violation',
          admin_id: admin.userId,
          target_user_id: bidder.userId,
          previous_account_status: 'ACTIVE',
          new_account_status: 'SUSPENDED',
        },
        {
          action_type: 'BAN_USER',
          action_description: 'Escalated to permanent ban',
          admin_id: admin.userId,
          target_user_id: bidder.userId,
          previous_account_status: 'SUSPENDED',
          new_account_status: 'BANNED',
        },
        {
          action_type: 'RESTORE_DEFAULTED_USER',
          action_description: 'Offline penalty receipt #8841 confirmed',
          admin_id: admin.userId,
          target_user_id: defaultedBidder.userId,
          previous_account_status: 'DEFAULTED',
          new_account_status: 'ACTIVE',
        },
      ]);
    });

    it('returns 400 on missing reason, 404 on unknown user, and 409 on invalid status transitions', async () => {
      const admin = await createAdmin();
      const activeBidder = await createBidder({ accountStatus: 'ACTIVE' });
      const bannedBidder = await createBidder({ accountStatus: 'BANNED' });
      const defaultedBidder = await createBidder({
        accountStatus: 'DEFAULTED',
      });

      const adminTokens = await seedSessionForUser(admin.userId);
      const cookie = `sid=${adminTokens.cookieValue}`;

      const missingReason = await request(app)
        .patch(`/api/users/${activeBidder.userId}/status`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ accountStatus: 'SUSPENDED' });
      expect(missingReason.status).toBe(400);

      const notFound = await request(app)
        .patch('/api/users/9999999/status')
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ accountStatus: 'SUSPENDED', reason: 'Missing user' });
      expect(notFound.status).toBe(404);

      // No-op ACTIVE -> ACTIVE
      const sameStatus = await request(app)
        .patch(`/api/users/${activeBidder.userId}/status`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ accountStatus: 'ACTIVE', reason: 'Already active' });
      expect(sameStatus.status).toBe(409);

      // BANNED -> SUSPENDED disallowed
      const bannedToSuspended = await request(app)
        .patch(`/api/users/${bannedBidder.userId}/status`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ accountStatus: 'SUSPENDED', reason: 'Downgrade not allowed' });
      expect(bannedToSuspended.status).toBe(409);

      // DEFAULTED -> BANNED / SUSPENDED disallowed
      const defaultedToBanned = await request(app)
        .patch(`/api/users/${defaultedBidder.userId}/status`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ accountStatus: 'BANNED', reason: 'Cannot ban defaulted' });
      expect(defaultedToBanned.status).toBe(409);

      const defaultedToSuspended = await request(app)
        .patch(`/api/users/${defaultedBidder.userId}/status`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          accountStatus: 'SUSPENDED',
          reason: 'Cannot suspend defaulted',
        });
      expect(defaultedToSuspended.status).toBe(409);

      const auditCount = await pool.query(
        `SELECT COUNT(*)::int AS count FROM audit_log`,
      );
      expect(auditCount.rows[0].count).toBe(0);
    });

    it('serializes concurrent status updates via SELECT ... FOR UPDATE so only one wins', async () => {
      const admin = await createAdmin();
      const bidder = await createBidder({ accountStatus: 'ACTIVE' });
      const adminTokens = await seedSessionForUser(admin.userId);
      const cookie = `sid=${adminTokens.cookieValue}`;

      const [res1, res2] = await Promise.all([
        request(app)
          .patch(`/api/users/${bidder.userId}/status`)
          .set('Cookie', [cookie])
          .set('X-CSRF-Token', adminTokens.csrfToken)
          .send({ accountStatus: 'SUSPENDED', reason: 'Concurrent call 1' }),
        request(app)
          .patch(`/api/users/${bidder.userId}/status`)
          .set('Cookie', [cookie])
          .set('X-CSRF-Token', adminTokens.csrfToken)
          .send({ accountStatus: 'SUSPENDED', reason: 'Concurrent call 2' }),
      ]);

      expect([res1.status, res2.status].sort()).toEqual([200, 409]);

      const auditCount = await pool.query(
        `SELECT COUNT(*)::int AS count FROM audit_log`,
      );
      expect(auditCount.rows[0].count).toBe(1);
    });
  });

  describe('PATCH /api/users/:userId/verification', () => {
    it('approves PENDING bidders, blocks expired dealers (409), and rejects non-bidders (400)', async () => {
      const admin = await createAdmin();
      const seller = await createSeller();
      const pendingIndividual = await createBidder({
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'PENDING',
      });
      const expiredDealer = await createBidder({
        bidderType: 'DEALER',
        verificationStatus: 'PENDING',
        taxCardExpiryDate: utcDateOffsetDays(-1),
      });
      const validTodayDealer = await createBidder({
        bidderType: 'DEALER',
        verificationStatus: 'PENDING',
        taxCardExpiryDate: utcDateOffsetDays(0),
      });

      const adminTokens = await seedSessionForUser(admin.userId);
      const cookie = `sid=${adminTokens.cookieValue}`;

      // Non-bidder -> 400
      const sellerRes = await request(app)
        .patch(`/api/users/${seller.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ verificationStatus: 'VERIFIED' });
      expect(sellerRes.status).toBe(400);

      // Expired dealer tax card -> 409
      const expiredRes = await request(app)
        .patch(`/api/users/${expiredDealer.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ verificationStatus: 'VERIFIED' });
      expect(expiredRes.status).toBe(409);

      // Dealer valid through today (UTC) -> 200
      const todayDealerRes = await request(app)
        .patch(`/api/users/${validTodayDealer.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          verificationStatus: 'VERIFIED',
          reason: 'Tax card checked',
        });
      expect(todayDealerRes.status).toBe(200);
      expect(todayDealerRes.body.user.verificationStatus).toBe('VERIFIED');

      // Individual PENDING -> VERIFIED (optional reason omitted)
      const indRes = await request(app)
        .patch(`/api/users/${pendingIndividual.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ verificationStatus: 'VERIFIED' });
      expect(indRes.status).toBe(200);
      expect(indRes.body.user.verificationStatus).toBe('VERIFIED');

      // Already VERIFIED -> VERIFIED rejected with 409
      const dupApprove = await request(app)
        .patch(`/api/users/${pendingIndividual.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ verificationStatus: 'VERIFIED' });
      expect(dupApprove.status).toBe(409);

      // Verify USER_LOG leaves account status columns NULL
      const auditRows = await pool.query(
        `SELECT a.action_type, a.action_description, a.admin_id,
                ul.target_user_id, ul.previous_account_status, ul.new_account_status
         FROM audit_log a
         INNER JOIN user_log ul ON ul.log_id = a.log_id
         ORDER BY a.log_id ASC`,
      );
      expect(auditRows.rows).toEqual([
        {
          action_type: 'APPROVE_BIDDER_VERIFICATION',
          action_description: 'Tax card checked',
          admin_id: admin.userId,
          target_user_id: validTodayDealer.userId,
          previous_account_status: null,
          new_account_status: null,
        },
        {
          action_type: 'APPROVE_BIDDER_VERIFICATION',
          action_description: null,
          admin_id: admin.userId,
          target_user_id: pendingIndividual.userId,
          previous_account_status: null,
          new_account_status: null,
        },
      ]);
    });

    it('rejects PENDING or VERIFIED bidders with mandatory reason and surfaces rejectionReason on GET /api/users/me', async () => {
      const admin = await createAdmin();
      const pendingBidder = await createBidder({
        verificationStatus: 'PENDING',
      });
      const verifiedBidder = await createBidder({
        verificationStatus: 'VERIFIED',
      });
      const expiredDealer = await createBidder({
        bidderType: 'DEALER',
        verificationStatus: 'EXPIRED',
      });

      const adminTokens = await seedSessionForUser(admin.userId);
      const pendingTokens = await seedSessionForUser(pendingBidder.userId);
      const cookie = `sid=${adminTokens.cookieValue}`;

      // Missing reason -> 400
      const missingReason = await request(app)
        .patch(`/api/users/${pendingBidder.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ verificationStatus: 'REJECTED' });
      expect(missingReason.status).toBe(400);

      // PENDING -> REJECTED
      const rejectPending = await request(app)
        .patch(`/api/users/${pendingBidder.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          verificationStatus: 'REJECTED',
          reason: 'National ID digits do not match registration',
        });
      expect(rejectPending.status).toBe(200);
      expect(rejectPending.body.user.verificationStatus).toBe('REJECTED');

      // Bidder sees rejectionReason on GET /api/users/me
      const meRes = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${pendingTokens.cookieValue}`]);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.verificationStatus).toBe('REJECTED');
      expect(meRes.body.user.rejectionReason).toBe(
        'National ID digits do not match registration',
      );

      // VERIFIED -> REJECTED revocation allowed
      const revokeVerified = await request(app)
        .patch(`/api/users/${verifiedBidder.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          verificationStatus: 'REJECTED',
          reason: 'Document found invalid during audit',
        });
      expect(revokeVerified.status).toBe(200);
      expect(revokeVerified.body.user.verificationStatus).toBe('REJECTED');

      // REJECTED -> VERIFIED or EXPIRED -> VERIFIED / REJECTED -> 409
      const approveRejected = await request(app)
        .patch(`/api/users/${pendingBidder.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ verificationStatus: 'VERIFIED' });
      expect(approveRejected.status).toBe(409);

      const approveExpired = await request(app)
        .patch(`/api/users/${expiredDealer.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({ verificationStatus: 'VERIFIED' });
      expect(approveExpired.status).toBe(409);

      const rejectExpired = await request(app)
        .patch(`/api/users/${expiredDealer.userId}/verification`)
        .set('Cookie', [cookie])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send({
          verificationStatus: 'REJECTED',
          reason: 'Already expired',
        });
      expect(rejectExpired.status).toBe(409);
    });
  });

  describe('PATCH /api/users/me/verification', () => {
    it('enforces BIDDER role, ACTIVE account, CSRF, and matching bidderType', async () => {
      const admin = await createAdmin();
      const seller = await createSeller();
      const defaultedBidder = await createBidder({
        accountStatus: 'DEFAULTED',
        verificationStatus: 'REJECTED',
      });
      const individualBidder = await createBidder({
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'REJECTED',
      });

      const adminTokens = await seedSessionForUser(admin.userId);
      const sellerTokens = await seedSessionForUser(seller.userId);
      const defaultedTokens = await seedSessionForUser(defaultedBidder.userId);
      const individualTokens = await seedSessionForUser(
        individualBidder.userId,
      );

      const validIndividualBody = {
        bidderType: 'INDIVIDUAL',
        fname: 'Karim',
        minit: 'A',
        lname: 'Nasser',
        nationalId: '29505051234567',
      };

      const adminAttempt = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${adminTokens.cookieValue}`])
        .set('X-CSRF-Token', adminTokens.csrfToken)
        .send(validIndividualBody);
      expect(adminAttempt.status).toBe(403);

      const sellerAttempt = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${sellerTokens.cookieValue}`])
        .set('X-CSRF-Token', sellerTokens.csrfToken)
        .send(validIndividualBody);
      expect(sellerAttempt.status).toBe(403);

      const defaultedAttempt = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${defaultedTokens.cookieValue}`])
        .set('X-CSRF-Token', defaultedTokens.csrfToken)
        .send(validIndividualBody);
      expect(defaultedAttempt.status).toBe(403);

      const missingCsrf = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${individualTokens.cookieValue}`])
        .send(validIndividualBody);
      expect(missingCsrf.status).toBe(403);

      // INDIVIDUAL sending DEALER payload -> 400
      const wrongSubtype = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${individualTokens.cookieValue}`])
        .set('X-CSRF-Token', individualTokens.csrfToken)
        .send({
          bidderType: 'DEALER',
          companyName: 'Mismatch Corp',
          commercialRegisterNo: 'CR-999',
          taxRegisterNo: 'TR-999',
          taxCardExpiryDate: utcDateOffsetDays(365),
        });
      expect(wrongSubtype.status).toBe(400);
    });

    it('lets REJECTED/PENDING individuals and EXPIRED or expired-VERIFIED dealers resubmit to PENDING', async () => {
      const admin = await createAdmin();
      const rejectedIndividual = await createBidder({
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'REJECTED',
      });
      await withTransaction((client) =>
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.ADMIN,
            actionType: USER_AUDIT_ACTIONS.REJECT_BIDDER_VERIFICATION,
            adminId: admin.userId,
            actionDescription: 'Fix last name typo',
            targetUserId: rejectedIndividual.userId,
          },
          client,
        ),
      );

      const expiredDealer = await createBidder({
        bidderType: 'DEALER',
        verificationStatus: 'EXPIRED',
        taxCardExpiryDate: utcDateOffsetDays(-30),
      });
      const verifiedExpiredDealer = await createBidder({
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        taxCardExpiryDate: utcDateOffsetDays(-2),
      });

      const indTokens = await seedSessionForUser(rejectedIndividual.userId);
      const expiredTokens = await seedSessionForUser(expiredDealer.userId);
      const verifiedExpiredTokens = await seedSessionForUser(
        verifiedExpiredDealer.userId,
      );

      const indRes = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${indTokens.cookieValue}`])
        .set('X-CSRF-Token', indTokens.csrfToken)
        .send({
          bidderType: 'INDIVIDUAL',
          fname: 'Corrected',
          minit: 'M',
          lname: 'Bidder',
          nationalId: '29509091234567',
        });
      expect(indRes.status).toBe(200);
      expect(indRes.body.user).toMatchObject({
        userId: rejectedIndividual.userId,
        verificationStatus: 'PENDING',
        fname: 'Corrected',
        minit: 'M',
        lname: 'Bidder',
        nationalId: '29509091234567',
      });

      // After resetting to PENDING, GET /api/users/me no longer attaches rejectionReason
      const meAfterResubmit = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${indTokens.cookieValue}`]);
      expect(meAfterResubmit.status).toBe(200);
      expect('rejectionReason' in meAfterResubmit.body.user).toBe(false);

      const nextYear = utcDateOffsetDays(365);

      const expiredDealerRes = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${expiredTokens.cookieValue}`])
        .set('X-CSRF-Token', expiredTokens.csrfToken)
        .send({
          bidderType: 'DEALER',
          companyName: 'Renewed Motors LLC',
          commercialRegisterNo: 'CR-RENEW-1',
          taxRegisterNo: 'TR-RENEW-1',
          taxCardExpiryDate: nextYear,
        });
      expect(expiredDealerRes.status).toBe(200);
      expect(expiredDealerRes.body.user).toMatchObject({
        verificationStatus: 'PENDING',
        companyName: 'Renewed Motors LLC',
        taxCardExpiryDate: nextYear,
      });

      // VERIFIED Dealer whose tax card date already passed can resubmit before expiry job runs
      const verifiedExpiredRes = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${verifiedExpiredTokens.cookieValue}`])
        .set('X-CSRF-Token', verifiedExpiredTokens.csrfToken)
        .send({
          bidderType: 'DEALER',
          companyName: 'Renewed Fleet LLC',
          commercialRegisterNo: 'CR-RENEW-2',
          taxRegisterNo: 'TR-RENEW-2',
          taxCardExpiryDate: nextYear,
        });
      expect(verifiedExpiredRes.status).toBe(200);
      expect(verifiedExpiredRes.body.user.verificationStatus).toBe('PENDING');

      // Resubmission writes no new audit_log row (only the 1 seeded REJECT row exists)
      const auditCount = await pool.query(
        `SELECT COUNT(*)::int AS count FROM audit_log`,
      );
      expect(auditCount.rows[0].count).toBe(1);
    });

    it('blocks VERIFIED bidders with valid documents (409) and rolls back atomically with generic 409 on unique conflict', async () => {
      const verifiedIndividual = await createBidder({
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'VERIFIED',
        nationalId: '29501011111111',
      });
      const verifiedValidDealer = await createBidder({
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        taxCardExpiryDate: utcDateOffsetDays(10),
        commercialRegisterNo: 'CR-TAKEN-1',
        taxRegisterNo: 'TR-TAKEN-1',
      });
      const rejectedIndividual = await createBidder({
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'REJECTED',
        fname: 'Original',
        nationalId: '29501012222222',
      });

      const verifiedIndTokens = await seedSessionForUser(
        verifiedIndividual.userId,
      );
      const verifiedDealerTokens = await seedSessionForUser(
        verifiedValidDealer.userId,
      );
      const rejectedIndTokens = await seedSessionForUser(
        rejectedIndividual.userId,
      );

      const blockedInd = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${verifiedIndTokens.cookieValue}`])
        .set('X-CSRF-Token', verifiedIndTokens.csrfToken)
        .send({
          bidderType: 'INDIVIDUAL',
          fname: 'Changed',
          lname: 'Name',
          nationalId: '29501013333333',
        });
      expect(blockedInd.status).toBe(409);

      const blockedDealer = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${verifiedDealerTokens.cookieValue}`])
        .set('X-CSRF-Token', verifiedDealerTokens.csrfToken)
        .send({
          bidderType: 'DEALER',
          companyName: 'Changed Corp',
          commercialRegisterNo: 'CR-NEW',
          taxRegisterNo: 'TR-NEW',
          taxCardExpiryDate: utcDateOffsetDays(365),
        });
      expect(blockedDealer.status).toBe(409);

      // Duplicate National ID rolls back atomically with a generic 409 (no field leak)
      const dupNatId = await request(app)
        .patch('/api/users/me/verification')
        .set('Cookie', [`sid=${rejectedIndTokens.cookieValue}`])
        .set('X-CSRF-Token', rejectedIndTokens.csrfToken)
        .send({
          bidderType: 'INDIVIDUAL',
          fname: 'ShouldRollback',
          lname: 'User',
          nationalId: '29501011111111',
        });
      expect(dupNatId.status).toBe(409);
      expect(dupNatId.body.error).not.toMatch(/national/i);

      // Verify neither fname nor verification_status changed after rollback
      const checkDb = await pool.query(
        `SELECT b.verification_status, ib.fname, ib.national_id
         FROM bidder b
         INNER JOIN individual_bidder ib ON ib.user_id = b.user_id
         WHERE b.user_id = $1`,
        [rejectedIndividual.userId],
      );
      expect(checkDb.rows[0]).toEqual({
        verification_status: 'REJECTED',
        fname: 'Original',
        national_id: '29501012222222',
      });
    });
  });
});
