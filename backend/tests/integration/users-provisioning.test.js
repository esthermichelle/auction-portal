import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import {
  AUDIT_ACTOR_TYPES,
  USER_AUDIT_ACTIONS,
} from '../../src/config/constants.js';
import { pool, withTransaction } from '../../src/db/pool.js';
import { insertUserAuditLog } from '../../src/modules/audit/audit.service.js';
import { loginUser, seedSessionForUser } from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
} from '../helpers/factories.js';

function validNewAdminBody(overrides = {}) {
  return {
    email: 'Second.Admin@Gov.Eg',
    username: 'second_admin',
    password: 'Admin Provisioning Passphrase 2026!',
    fname: 'Nadia',
    minit: 'K',
    lname: 'Fathy',
    nationalId: '29505051234567',
    department: 'Compliance',
    reason: 'New compliance officer onboarding',
    ...overrides,
  };
}

function validNewSellerBody(overrides = {}) {
  return {
    email: 'Port.Seller@Gov.Eg',
    username: 'port_seller',
    password: 'Seller Provisioning Passphrase 2026!',
    fname: 'Tarek',
    minit: null,
    lname: 'Nabil',
    nationalId: '29606061234567',
    department: 'Alexandria Customs',
    employeeCode: 'CUST-401',
    reason: 'Assigned to Alexandria port yard',
    ...overrides,
  };
}

describe('Users module integration (Step 1C: /me, /:userId, /admins, /sellers)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('GET /api/users/me', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/users/me');
      expect(res.status).toBe(401);
    });

    it('returns full subtype profile without password for ADMIN, SELLER, INDIVIDUAL, and DEALER users', async () => {
      const admin = await createAdmin({
        email: 'admin.me@example.test',
        username: 'admin_me',
        fname: 'Mona',
        lname: 'Adel',
        nationalId: '29001011111111',
        department: 'Oversight',
      });
      const seller = await createSeller({
        email: 'seller.me@example.test',
        username: 'seller_me',
        fname: 'Hany',
        lname: 'Said',
        nationalId: '29101012222222',
        department: 'Customs',
        employeeCode: 'EMP-900',
      });
      const individual = await createBidder({
        email: 'ind.me@example.test',
        username: 'ind_me',
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'PENDING',
        fname: 'Youssef',
        lname: 'Ali',
        nationalId: '29201013333333',
      });
      const dealer = await createBidder({
        email: 'dealer.me@example.test',
        username: 'dealer_me',
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        companyName: 'Delta Motors LLC',
        commercialRegisterNo: 'CR-777',
        taxRegisterNo: 'TR-888',
        taxCardExpiryDate: '2030-06-15',
      });

      const adminTokens = await seedSessionForUser(admin.userId);
      const sellerTokens = await seedSessionForUser(seller.userId);
      const individualTokens = await seedSessionForUser(individual.userId);
      const dealerTokens = await seedSessionForUser(dealer.userId);

      const adminRes = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${adminTokens.cookieValue}`]);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.user).toEqual({
        userId: admin.userId,
        email: 'admin.me@example.test',
        username: 'admin_me',
        userRole: 'ADMIN',
        accountStatus: 'ACTIVE',
        createdAt: expect.any(String),
        fname: 'Mona',
        minit: null,
        lname: 'Adel',
        nationalId: '29001011111111',
        department: 'Oversight',
      });
      expect('password' in adminRes.body.user).toBe(false);

      const sellerRes = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${sellerTokens.cookieValue}`]);
      expect(sellerRes.status).toBe(200);
      expect(sellerRes.body.user).toEqual({
        userId: seller.userId,
        email: 'seller.me@example.test',
        username: 'seller_me',
        userRole: 'SELLER',
        accountStatus: 'ACTIVE',
        createdAt: expect.any(String),
        fname: 'Hany',
        minit: null,
        lname: 'Said',
        nationalId: '29101012222222',
        department: 'Customs',
        employeeCode: 'EMP-900',
      });
      expect('password' in sellerRes.body.user).toBe(false);

      const indRes = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${individualTokens.cookieValue}`]);
      expect(indRes.status).toBe(200);
      expect(indRes.body.user).toEqual({
        userId: individual.userId,
        email: 'ind.me@example.test',
        username: 'ind_me',
        userRole: 'BIDDER',
        accountStatus: 'ACTIVE',
        createdAt: expect.any(String),
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'PENDING',
        fname: 'Youssef',
        minit: null,
        lname: 'Ali',
        nationalId: '29201013333333',
      });
      expect('password' in indRes.body.user).toBe(false);

      const dealerRes = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${dealerTokens.cookieValue}`]);
      expect(dealerRes.status).toBe(200);
      expect(dealerRes.body.user).toEqual({
        userId: dealer.userId,
        email: 'dealer.me@example.test',
        username: 'dealer_me',
        userRole: 'BIDDER',
        accountStatus: 'ACTIVE',
        createdAt: expect.any(String),
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        companyName: 'Delta Motors LLC',
        commercialRegisterNo: 'CR-777',
        taxRegisterNo: 'TR-888',
        taxCardExpiryDate: '2030-06-15',
      });
      expect('password' in dealerRes.body.user).toBe(false);
    });

    it('allows read-only DEFAULTED accounts and attaches the latest AUTO_DEFAULT_BIDDER reason', async () => {
      const bidder = await createBidder({
        accountStatus: 'DEFAULTED',
      });
      const tokens = await seedSessionForUser(bidder.userId);

      const log1 = await withTransaction((client) =>
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.SYSTEM,
            actionType: USER_AUDIT_ACTIONS.AUTO_DEFAULT_BIDDER,
            actionDescription: 'Older default reason',
            targetUserId: bidder.userId,
            previousAccountStatus: 'ACTIVE',
            newAccountStatus: 'DEFAULTED',
          },
          client,
        ),
      );
      const log2 = await withTransaction((client) =>
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.SYSTEM,
            actionType: USER_AUDIT_ACTIONS.AUTO_DEFAULT_BIDDER,
            actionDescription:
              'Missed 30% down payment deadline for listing 12',
            targetUserId: bidder.userId,
            previousAccountStatus: 'ACTIVE',
            newAccountStatus: 'DEFAULTED',
          },
          client,
        ),
      );

      await pool.query(
        `UPDATE audit_log SET action_timestamp = '2026-01-01T10:00:00Z' WHERE log_id = $1`,
        [log1.logId],
      );
      await pool.query(
        `UPDATE audit_log SET action_timestamp = '2026-02-01T10:00:00Z' WHERE log_id = $1`,
        [log2.logId],
      );

      const res = await request(app)
        .get('/api/users/me')
        .set('Cookie', [`sid=${tokens.cookieValue}`]);

      expect(res.status).toBe(200);
      expect(res.body.user.accountStatus).toBe('DEFAULTED');
      expect(res.body.user.defaultReason).toBe(
        'Missed 30% down payment deadline for listing 12',
      );
    });
  });

  describe('GET /api/users/:userId', () => {
    it('enforces auth and ADMIN RBAC, validates userId, and returns 200 or 404', async () => {
      const admin = await createAdmin();
      const seller = await createSeller({ employeeCode: 'EMP-DETAIL' });
      const bidder = await createBidder({ bidderType: 'DEALER' });

      const adminTokens = await seedSessionForUser(admin.userId);
      const sellerTokens = await seedSessionForUser(seller.userId);
      const bidderTokens = await seedSessionForUser(bidder.userId);

      const unauthRes = await request(app).get(`/api/users/${seller.userId}`);
      expect(unauthRes.status).toBe(401);

      const sellerRes = await request(app)
        .get(`/api/users/${bidder.userId}`)
        .set('Cookie', [`sid=${sellerTokens.cookieValue}`]);
      expect(sellerRes.status).toBe(403);

      const bidderRes = await request(app)
        .get(`/api/users/${seller.userId}`)
        .set('Cookie', [`sid=${bidderTokens.cookieValue}`]);
      expect(bidderRes.status).toBe(403);

      const badIdRes = await request(app)
        .get('/api/users/not-a-number')
        .set('Cookie', [`sid=${adminTokens.cookieValue}`]);
      expect(badIdRes.status).toBe(400);

      const missingRes = await request(app)
        .get('/api/users/9999999')
        .set('Cookie', [`sid=${adminTokens.cookieValue}`]);
      expect(missingRes.status).toBe(404);
      expect(missingRes.body).toEqual({ error: 'User not found' });

      const okRes = await request(app)
        .get(`/api/users/${seller.userId}`)
        .set('Cookie', [`sid=${adminTokens.cookieValue}`]);
      expect(okRes.status).toBe(200);
      expect(okRes.body.user).toMatchObject({
        userId: seller.userId,
        userRole: 'SELLER',
        employeeCode: 'EMP-DETAIL',
      });
      expect('password' in okRes.body.user).toBe(false);
    });
  });

  describe('POST /api/users/admins & POST /api/users/sellers', () => {
    it('enforces ADMIN RBAC, active account, and CSRF protection', async () => {
      const admin = await createAdmin();
      const seller = await createSeller();
      const bidder = await createBidder();

      const adminTokens = await seedSessionForUser(admin.userId);
      const sellerTokens = await seedSessionForUser(seller.userId);
      const bidderTokens = await seedSessionForUser(bidder.userId);

      const unauthAdmin = await request(app)
        .post('/api/users/admins')
        .send(validNewAdminBody());
      expect(unauthAdmin.status).toBe(401);

      const sellerAttempt = await request(app)
        .post('/api/users/admins')
        .set('Cookie', [`sid=${sellerTokens.cookieValue}`])
        .set('X-CSRF-Token', sellerTokens.csrfToken)
        .send(validNewAdminBody());
      expect(sellerAttempt.status).toBe(403);

      const bidderAttempt = await request(app)
        .post('/api/users/sellers')
        .set('Cookie', [`sid=${bidderTokens.cookieValue}`])
        .set('X-CSRF-Token', bidderTokens.csrfToken)
        .send(validNewSellerBody());
      expect(bidderAttempt.status).toBe(403);

      const missingCsrf = await request(app)
        .post('/api/users/admins')
        .set('Cookie', [`sid=${adminTokens.cookieValue}`])
        .send(validNewAdminBody());
      expect(missingCsrf.status).toBe(403);

      const wrongCsrf = await request(app)
        .post('/api/users/sellers')
        .set('Cookie', [`sid=${adminTokens.cookieValue}`])
        .set('X-CSRF-Token', 'wrong-token')
        .send(validNewSellerBody());
      expect(wrongCsrf.status).toBe(403);
    });

    it('provisions an ADMIN atomically with Argon2id hash, login capability, and CREATE_ADMIN audit log', async () => {
      const actorAdmin = await createAdmin();
      const actorTokens = await seedSessionForUser(actorAdmin.userId);
      const body = validNewAdminBody();

      const res = await request(app)
        .post('/api/users/admins')
        .set('Cookie', [`sid=${actorTokens.cookieValue}`])
        .set('X-CSRF-Token', actorTokens.csrfToken)
        .send(body);

      expect(res.status).toBe(201);
      expect(res.body.user).toEqual({
        userId: expect.any(String),
        email: 'second.admin@gov.eg',
        username: 'second_admin',
        userRole: 'ADMIN',
        accountStatus: 'ACTIVE',
        fname: 'Nadia',
        minit: 'K',
        lname: 'Fathy',
        nationalId: '29505051234567',
        department: 'Compliance',
      });
      expect('password' in res.body.user).toBe(false);

      // Verify stored hash is Argon2id and the new Admin can log in immediately.
      const dbUser = await pool.query(
        `SELECT password FROM users WHERE user_id = $1`,
        [res.body.user.userId],
      );
      expect(dbUser.rows[0].password).toMatch(/^\$argon2id\$/);

      const loginSession = await loginUser(body.email, body.password);
      expect(loginSession.user.userId).toBe(res.body.user.userId);

      // Verify matching AUDIT_LOG + USER_LOG row.
      const auditRes = await pool.query(
        `SELECT a.log_type, a.actor_type, a.action_type, a.action_description, a.admin_id,
                ul.target_user_id, ul.previous_account_status, ul.new_account_status
         FROM audit_log a
         INNER JOIN user_log ul ON ul.log_id = a.log_id`,
      );
      expect(auditRes.rows).toEqual([
        {
          log_type: 'USER',
          actor_type: 'ADMIN',
          action_type: 'CREATE_ADMIN',
          action_description: 'New compliance officer onboarding',
          admin_id: actorAdmin.userId,
          target_user_id: res.body.user.userId,
          previous_account_status: null,
          new_account_status: 'ACTIVE',
        },
      ]);
    });

    it('provisions a SELLER atomically (allowing duplicate employeeCode per v1 rules) and writes CREATE_SELLER audit log', async () => {
      const actorAdmin = await createAdmin();
      const actorTokens = await seedSessionForUser(actorAdmin.userId);

      const seller1Body = validNewSellerBody();
      const res1 = await request(app)
        .post('/api/users/sellers')
        .set('Cookie', [`sid=${actorTokens.cookieValue}`])
        .set('X-CSRF-Token', actorTokens.csrfToken)
        .send(seller1Body);

      expect(res1.status).toBe(201);
      expect(res1.body.user).toEqual({
        userId: expect.any(String),
        email: 'port.seller@gov.eg',
        username: 'port_seller',
        userRole: 'SELLER',
        accountStatus: 'ACTIVE',
        fname: 'Tarek',
        minit: null,
        lname: 'Nabil',
        nationalId: '29606061234567',
        department: 'Alexandria Customs',
        employeeCode: 'CUST-401',
      });

      // Second seller sharing the same employeeCode should succeed (non-unique in v1).
      const seller2Body = validNewSellerBody({
        email: 'port.seller.2@gov.eg',
        username: 'port_seller_2',
        nationalId: '29606067654321',
        employeeCode: 'CUST-401',
        reason: undefined,
      });
      const res2 = await request(app)
        .post('/api/users/sellers')
        .set('Cookie', [`sid=${actorTokens.cookieValue}`])
        .set('X-CSRF-Token', actorTokens.csrfToken)
        .send(seller2Body);
      expect(res2.status).toBe(201);

      const loginSession = await loginUser(
        seller1Body.email,
        seller1Body.password,
      );
      expect(loginSession.user.userRole).toBe('SELLER');

      const auditRes = await pool.query(
        `SELECT a.action_type, a.action_description, a.admin_id, ul.target_user_id, ul.new_account_status
         FROM audit_log a
         INNER JOIN user_log ul ON ul.log_id = a.log_id
         ORDER BY a.log_id ASC`,
      );
      expect(auditRes.rows).toEqual([
        {
          action_type: 'CREATE_SELLER',
          action_description: 'Assigned to Alexandria port yard',
          admin_id: actorAdmin.userId,
          target_user_id: res1.body.user.userId,
          new_account_status: 'ACTIVE',
        },
        {
          action_type: 'CREATE_SELLER',
          action_description: null,
          admin_id: actorAdmin.userId,
          target_user_id: res2.body.user.userId,
          new_account_status: 'ACTIVE',
        },
      ]);
    });

    it('rejects weak/blocklisted passwords with 400 and leaves zero database rows', async () => {
      const actorAdmin = await createAdmin();
      const actorTokens = await seedSessionForUser(actorAdmin.userId);

      const res = await request(app)
        .post('/api/users/admins')
        .set('Cookie', [`sid=${actorTokens.cookieValue}`])
        .set('X-CSRF-Token', actorTokens.csrfToken)
        .send(
          validNewAdminBody({
            password: 'My second_admin strong passphrase!',
          }),
        );

      expect(res.status).toBe(400);
      const counts = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM users) AS users_count,
           (SELECT COUNT(*)::int FROM audit_log) AS audit_count`,
      );
      expect(counts.rows[0]).toEqual({ users_count: 1, audit_count: 0 });
    });

    it('returns 409 and rolls back atomically on duplicate email (case-insensitive) or duplicate National ID', async () => {
      const actorAdmin = await createAdmin({
        email: 'existing.admin@gov.eg',
        nationalId: '29001019999999',
      });
      const existingSeller = await createSeller({
        email: 'existing.seller@gov.eg',
        nationalId: '29101018888888',
      });
      const actorTokens = await seedSessionForUser(actorAdmin.userId);

      // 1. Duplicate email (different casing) on POST /admins
      const dupAdminEmail = await request(app)
        .post('/api/users/admins')
        .set('Cookie', [`sid=${actorTokens.cookieValue}`])
        .set('X-CSRF-Token', actorTokens.csrfToken)
        .send(validNewAdminBody({ email: 'EXISTING.ADMIN@GOV.EG' }));
      expect(dupAdminEmail.status).toBe(409);
      expect(dupAdminEmail.body.error).toMatch(/email/i);

      // 2. Duplicate National ID on POST /admins (insertUser succeeds, insertAdmin fails -> must roll back users!)
      const dupAdminNationalId = await request(app)
        .post('/api/users/admins')
        .set('Cookie', [`sid=${actorTokens.cookieValue}`])
        .set('X-CSRF-Token', actorTokens.csrfToken)
        .send(
          validNewAdminBody({
            email: 'orphan.check.admin@gov.eg',
            nationalId: '29001019999999',
          }),
        );
      expect(dupAdminNationalId.status).toBe(409);
      expect(dupAdminNationalId.body.error).toMatch(/national id/i);

      // 3. Duplicate National ID on POST /sellers (insertUser succeeds, insertSeller fails -> must roll back users!)
      const dupSellerNationalId = await request(app)
        .post('/api/users/sellers')
        .set('Cookie', [`sid=${actorTokens.cookieValue}`])
        .set('X-CSRF-Token', actorTokens.csrfToken)
        .send(
          validNewSellerBody({
            email: 'orphan.check.seller@gov.eg',
            nationalId: '29101018888888',
          }),
        );
      expect(dupSellerNationalId.status).toBe(409);
      expect(dupSellerNationalId.body.error).toMatch(/national id/i);

      // Verify zero orphan users, admin/seller rows, or audit logs were left behind.
      const counts = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM users) AS users_count,
           (SELECT COUNT(*)::int FROM admin) AS admin_count,
           (SELECT COUNT(*)::int FROM seller) AS seller_count,
           (SELECT COUNT(*)::int FROM audit_log) AS audit_count`,
      );
      expect(counts.rows[0]).toEqual({
        users_count: 2,
        admin_count: 1,
        seller_count: 1,
        audit_count: 0,
      });
      expect(existingSeller.userId).toBeDefined();
    });
  });
});
