import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { seedSessionForUser } from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
} from '../helpers/factories.js';

function getUsers(queryString, cookieValue) {
  const path = queryString ? `/api/users?${queryString}` : '/api/users';
  const req = request(app).get(path);
  return cookieValue ? req.set('Cookie', [`sid=${cookieValue}`]) : req;
}

describe('GET /api/users (Admin User Directory)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces authentication (401) and ADMIN RBAC (403)', async () => {
    const seller = await createSeller();
    const bidder = await createBidder();
    const sellerTokens = await seedSessionForUser(seller.userId);
    const bidderTokens = await seedSessionForUser(bidder.userId);

    await getUsers('').expect(401);
    await getUsers('', sellerTokens.cookieValue).expect(403);
    await getUsers('', bidderTokens.cookieValue).expect(403);
  });

  it('validates query parameters strictly (400)', async () => {
    const admin = await createAdmin();
    const adminTokens = await seedSessionForUser(admin.userId);

    await getUsers('userRole=INVALID', adminTokens.cookieValue).expect(400);
    await getUsers('accountStatus=INVALID', adminTokens.cookieValue).expect(400);
    await getUsers(
      'verificationStatus=INVALID',
      adminTokens.cookieValue,
    ).expect(400);
    await getUsers('bidderType=INVALID', adminTokens.cookieValue).expect(400);
    await getUsers('page=0', adminTokens.cookieValue).expect(400);
    await getUsers('limit=101', adminTokens.cookieValue).expect(400);
    await getUsers('unknownFilter=1', adminTokens.cookieValue).expect(400);
    await getUsers(
      `search=${encodeURIComponent('x'.repeat(101))}`,
      adminTokens.cookieValue,
    ).expect(400);
  });

  it('returns full subtype profiles without password, ordered by created_at DESC, user_id DESC', async () => {
    const admin = await createAdmin({
      email: 'admin.dir@gov.eg',
      username: 'admin_dir',
      fname: 'Salma',
      lname: 'Hassan',
      department: 'Oversight',
    });
    const seller = await createSeller({
      email: 'seller.dir@gov.eg',
      username: 'seller_dir',
      fname: 'Tarek',
      lname: 'Nabil',
      department: 'Customs',
      employeeCode: 'EMP-501',
    });
    const individual = await createBidder({
      email: 'ind.dir@example.test',
      username: 'ind_dir',
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'PENDING',
      fname: 'Omar',
      lname: 'Khaled',
      nationalId: '29501011234567',
    });
    const dealer = await createBidder({
      email: 'dealer.dir@example.test',
      username: 'dealer_dir',
      bidderType: 'DEALER',
      verificationStatus: 'VERIFIED',
      companyName: 'Delta Motors LLC',
      commercialRegisterNo: 'CR-900',
      taxRegisterNo: 'TR-900',
      taxCardExpiryDate: '2030-06-15',
    });

    // Give individual and dealer the exact same created_at to test user_id DESC tie-breaking.
    await pool.query(
      `UPDATE users SET created_at = '2026-01-01T10:00:00.000Z' WHERE user_id = $1`,
      [admin.userId],
    );
    await pool.query(
      `UPDATE users SET created_at = '2026-01-02T10:00:00.000Z' WHERE user_id = $1`,
      [seller.userId],
    );
    await pool.query(
      `UPDATE users SET created_at = '2026-01-03T10:00:00.000Z' WHERE user_id = ANY($1::bigint[])`,
      [[individual.userId, dealer.userId]],
    );

    const adminTokens = await seedSessionForUser(admin.userId);
    const res = await getUsers('', adminTokens.cookieValue).expect(200);

    expect(res.body.pagination).toEqual({
      page: 1,
      limit: 20,
      totalItems: 4,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });
    expect(res.body.data.map((u) => u.userId)).toEqual([
      dealer.userId,
      individual.userId,
      seller.userId,
      admin.userId,
    ]);

    for (const user of res.body.data) {
      expect('password' in user).toBe(false);
    }

    expect(res.body.data[0]).toMatchObject({
      userId: dealer.userId,
      userRole: 'BIDDER',
      bidderType: 'DEALER',
      verificationStatus: 'VERIFIED',
      companyName: 'Delta Motors LLC',
      taxCardExpiryDate: '2030-06-15',
    });
    expect(res.body.data[1]).toMatchObject({
      userId: individual.userId,
      userRole: 'BIDDER',
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'PENDING',
      fname: 'Omar',
      lname: 'Khaled',
    });
    expect(res.body.data[2]).toMatchObject({
      userId: seller.userId,
      userRole: 'SELLER',
      employeeCode: 'EMP-501',
    });
    expect(res.body.data[3]).toMatchObject({
      userId: admin.userId,
      userRole: 'ADMIN',
      department: 'Oversight',
    });
  });

  it('supports filtering by userRole, accountStatus, verificationStatus, bidderType, and combinations', async () => {
    const admin = await createAdmin();
    const suspendedSeller = await createSeller({ accountStatus: 'SUSPENDED' });
    const pendingInd = await createBidder({
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'PENDING',
      accountStatus: 'ACTIVE',
    });
    const defaultedDealer = await createBidder({
      bidderType: 'DEALER',
      verificationStatus: 'EXPIRED',
      accountStatus: 'DEFAULTED',
      taxCardExpiryDate: '2020-01-01',
    });
    const bannedInd = await createBidder({
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'REJECTED',
      accountStatus: 'BANNED',
    });

    const adminTokens = await seedSessionForUser(admin.userId);

    const sellersRes = await getUsers(
      'userRole=SELLER',
      adminTokens.cookieValue,
    ).expect(200);
    expect(sellersRes.body.data.map((u) => u.userId)).toEqual([
      suspendedSeller.userId,
    ]);

    const defaultedRes = await getUsers(
      'accountStatus=DEFAULTED',
      adminTokens.cookieValue,
    ).expect(200);
    expect(defaultedRes.body.data.map((u) => u.userId)).toEqual([
      defaultedDealer.userId,
    ]);

    const pendingRes = await getUsers(
      'verificationStatus=PENDING',
      adminTokens.cookieValue,
    ).expect(200);
    expect(pendingRes.body.data.map((u) => u.userId)).toEqual([
      pendingInd.userId,
    ]);

    const combinedRes = await getUsers(
      'userRole=BIDDER&bidderType=INDIVIDUAL&accountStatus=BANNED&verificationStatus=REJECTED',
      adminTokens.cookieValue,
    ).expect(200);
    expect(combinedRes.body.data.map((u) => u.userId)).toEqual([
      bannedInd.userId,
    ]);

    // Mutually exclusive combination returns empty list with zero totalItems.
    const emptyRes = await getUsers(
      'userRole=ADMIN&bidderType=DEALER',
      adminTokens.cookieValue,
    ).expect(200);
    expect(emptyRes.body.data).toEqual([]);
    expect(emptyRes.body.pagination).toEqual({
      page: 1,
      limit: 20,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPrevPage: false,
    });
  });

  it('supports case-insensitive search across email, username, fname, lname, and company_name', async () => {
    const admin = await createAdmin({
      email: 'oversight.lead@gov.eg',
      username: 'chief_officer',
      fname: 'Mona',
      lname: 'Zaki',
    });
    const seller = await createSeller({
      email: 'port.agent@gov.eg',
      username: 'alex_port_seller',
      fname: 'Kareem',
      lname: 'Fawzy',
    });
    const individual = await createBidder({
      email: 'youssef.sami@example.test',
      username: 'ysami_bidder',
      bidderType: 'INDIVIDUAL',
      fname: 'Youssef',
      lname: 'ElSawy',
    });
    const dealer = await createBidder({
      email: 'fleet@nileauto.eg',
      username: 'nile_dealer',
      bidderType: 'DEALER',
      companyName: 'Nile Heavy Equipment LLC',
    });

    const adminTokens = await seedSessionForUser(admin.userId);

    // Match by email (case-insensitive)
    const byEmail = await getUsers(
      'search=PORT.AGENT@GOV',
      adminTokens.cookieValue,
    ).expect(200);
    expect(byEmail.body.data.map((u) => u.userId)).toEqual([seller.userId]);

    // Match by username
    const byUsername = await getUsers(
      'search=CHIEF_OFF',
      adminTokens.cookieValue,
    ).expect(200);
    expect(byUsername.body.data.map((u) => u.userId)).toEqual([admin.userId]);

    // Match by fname (admin/seller/individual)
    const byFname = await getUsers(
      'search=  youssef  ',
      adminTokens.cookieValue,
    ).expect(200);
    expect(byFname.body.data.map((u) => u.userId)).toEqual([individual.userId]);

    // Match by lname
    const byLname = await getUsers(
      'search=fawzy',
      adminTokens.cookieValue,
    ).expect(200);
    expect(byLname.body.data.map((u) => u.userId)).toEqual([seller.userId]);

    // Match by dealer company_name
    const byCompany = await getUsers(
      'search=HEAVY EQUIPMENT',
      adminTokens.cookieValue,
    ).expect(200);
    expect(byCompany.body.data.map((u) => u.userId)).toEqual([dealer.userId]);

    // Whitespace-only search acts as no search filter
    const blankSearch = await getUsers(
      'search=%20%20%20',
      adminTokens.cookieValue,
    ).expect(200);
    expect(blankSearch.body.pagination.totalItems).toBe(4);
  });

  it('escapes %, _, and \\ wildcards literally in search queries', async () => {
    const admin = await createAdmin({
      email: 'plain.admin@gov.eg',
      username: 'plainadmin',
      fname: 'Plain',
      lname: 'Admin',
    });
    const percentDealer = await createBidder({
      email: 'percent@example.test',
      username: 'percentdealer',
      bidderType: 'DEALER',
      companyName: '100% Pure Scrap Co',
    });
    const underscoreDealer = await createBidder({
      email: 'under@example.test',
      username: 'underdealer',
      bidderType: 'DEALER',
      companyName: 'alpha_beta trading',
    });
    const decoyUnderscoreDealer = await createBidder({
      email: 'decoy@example.test',
      username: 'decoydealer',
      bidderType: 'DEALER',
      companyName: 'alphaXbeta trading',
    });
    const backslashDealer = await createBidder({
      email: 'slash@example.test',
      username: 'slashdealer',
      bidderType: 'DEALER',
      companyName: 'East\\West Logistics',
    });

    const adminTokens = await seedSessionForUser(admin.userId);

    // Literal '%' must only match '100% Pure Scrap Co', not every user.
    const percentRes = await getUsers(
      `search=${encodeURIComponent('%')}`,
      adminTokens.cookieValue,
    ).expect(200);
    expect(percentRes.body.data.map((u) => u.userId)).toEqual([
      percentDealer.userId,
    ]);

    // Literal '_' must match 'alpha_beta' and NOT 'alphaXbeta'.
    const underscoreRes = await getUsers(
      `search=${encodeURIComponent('alpha_beta')}`,
      adminTokens.cookieValue,
    ).expect(200);
    expect(underscoreRes.body.data.map((u) => u.userId)).toEqual([
      underscoreDealer.userId,
    ]);
    expect(underscoreRes.body.data.map((u) => u.userId)).not.toContain(
      decoyUnderscoreDealer.userId,
    );

    // Literal '\' must only match 'East\West Logistics'.
    const backslashRes = await getUsers(
      `search=${encodeURIComponent('\\')}`,
      adminTokens.cookieValue,
    ).expect(200);
    expect(backslashRes.body.data.map((u) => u.userId)).toEqual([
      backslashDealer.userId,
    ]);
  });

  it('paginates results deterministically and preserves totalItems on empty pages', async () => {
    const admin = await createAdmin();
    const u1 = await createBidder();
    const u2 = await createBidder();
    const u3 = await createBidder();

    const ids = [admin.userId, u1.userId, u2.userId, u3.userId];
    for (let i = 0; i < ids.length; i += 1) {
      await pool.query(
        `UPDATE users SET created_at = $2::timestamptz WHERE user_id = $1`,
        [ids[i], `2026-01-0${i + 1}T10:00:00.000Z`],
      );
    }

    const adminTokens = await seedSessionForUser(admin.userId);

    const page1 = await getUsers(
      'page=1&limit=2',
      adminTokens.cookieValue,
    ).expect(200);
    expect(page1.body.data.map((u) => u.userId)).toEqual([
      u3.userId,
      u2.userId,
    ]);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 2,
      totalItems: 4,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const page2 = await getUsers(
      'page=2&limit=2',
      adminTokens.cookieValue,
    ).expect(200);
    expect(page2.body.data.map((u) => u.userId)).toEqual([
      u1.userId,
      admin.userId,
    ]);
    expect(page2.body.pagination).toEqual({
      page: 2,
      limit: 2,
      totalItems: 4,
      totalPages: 2,
      hasNextPage: false,
      hasPrevPage: true,
    });

    const emptyPage = await getUsers(
      'page=5&limit=2',
      adminTokens.cookieValue,
    ).expect(200);
    expect(emptyPage.body.data).toEqual([]);
    expect(emptyPage.body.pagination).toEqual({
      page: 5,
      limit: 2,
      totalItems: 4,
      totalPages: 2,
      hasNextPage: false,
      hasPrevPage: true,
    });
  });
});
