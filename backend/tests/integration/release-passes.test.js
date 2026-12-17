import crypto from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import {
  payInstallment,
  processOverduePayment,
} from '../../src/modules/payments/payments.service.js';
import * as releasePassesRepository from '../../src/modules/release-passes/release-passes.repository.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createItem,
  createListing,
  createLot,
  createSeller,
  createStorageSite,
} from '../helpers/factories.js';
import {
  createAuth,
  expirePayment,
  seedWonListing,
} from '../helpers/payments-fixtures.js';

const app = createApp();

let chassisCounter = 1;

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await pool.end();
});

function post(path, auth) {
  return request(app)
    .post(path)
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken);
}

function get(path, auth) {
  return request(app).get(path).set('Cookie', auth.cookie);
}

async function seedCarItemsForLot(lotId, { count = 1, yardId = null } = {}) {
  const siteId = yardId ?? (await createStorageSite()).yardId;
  const itemIds = [];

  for (let i = 0; i < count; i += 1) {
    const item = await createItem({
      lotId,
      yardId: siteId,
      itemType: 'CAR',
      description: `Vehicle ${chassisCounter}`,
    });
    await pool.query(
      `INSERT INTO car (item_id, item_type, chassis_number, engine_cc, condition)
       VALUES ($1, 'CAR', $2, 1600, 'GOOD')`,
      [item.itemId, `VIN-RP-${String(chassisCounter).padStart(6, '0')}`],
    );
    chassisCounter += 1;
    itemIds.push(item.itemId);
  }

  return { yardId: siteId, itemIds };
}

async function seedPaidListing({
  seller = null,
  bidder = null,
  session = null,
  register = true,
  winningPrice = '100000.00',
  itemCount = 1,
} = {}) {
  const won = await seedWonListing({
    seller,
    bidder,
    session,
    register,
    winningPrice,
  });

  if (itemCount > 1) {
    await pool.query(`UPDATE lot SET lot_type = 'BULK' WHERE lot_id = $1`, [
      won.lot.lotId,
    ]);
  }

  const { yardId, itemIds } = await seedCarItemsForLot(won.lot.lotId, {
    count: itemCount,
  });

  await payInstallment(won.bidder.userId, won.downPayment.paymentId);
  await payInstallment(won.bidder.userId, won.finalBalance.paymentId);

  return { ...won, yardId, itemIds };
}

describe('POST /api/listings/:listingId/release-pass', () => {
  it('issues a unique release pass for a PAID multi-item lot and atomically flips only its items to RELEASED', async () => {
    const paid = await seedPaidListing({
      itemCount: 2,
      winningPrice: '150000.00',
    });
    const otherLot = await createLot({ lotStatus: 'AVAILABLE' });
    const { itemIds: otherItemIds } = await seedCarItemsForLot(otherLot.lotId);
    const sellerAuth = await createAuth(paid.seller.userId);

    const res = await post(
      `/api/listings/${paid.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(201);

    expect(res.body.releasePass).toMatchObject({
      releaseStatus: 'ISSUED',
      sellerId: paid.seller.userId,
      listingId: paid.listing.listingId,
      sessionId: paid.session.sessionId,
      lotId: paid.lot.lotId,
      winnerBidderId: paid.bidder.userId,
      winningPrice: '150000.00',
    });
    expect(res.body.releasePass.releasePassId).toBeTruthy();
    expect(res.body.releasePass.releasePassCode).toMatch(/^RP-[0-9A-F]{12}$/);
    expect(res.body.releasePass.issueDate).toBeTruthy();
    expect(res.body.releasePass.lot.storageSite.yardId).toBe(paid.yardId);
    expect(res.body.releasePass.lot.items).toHaveLength(2);
    expect(
      res.body.releasePass.lot.items.map((item) => item.itemStatus),
    ).toEqual(['RELEASED', 'RELEASED']);

    // Verify DB state directly.
    const { rows: releasedItems } = await pool.query(
      'SELECT item_status FROM item WHERE lot_id = $1 ORDER BY item_id ASC',
      [paid.lot.lotId],
    );
    expect(releasedItems.map((row) => row.item_status)).toEqual([
      'RELEASED',
      'RELEASED',
    ]);

    const { rows: unrelatedItems } = await pool.query(
      'SELECT item_status FROM item WHERE item_id = ANY($1::bigint[])',
      [otherItemIds],
    );
    expect(unrelatedItems.map((row) => row.item_status)).toEqual(['IN_YARD']);
  });

  it('rolls back release_pass insertion if flipping item_status to RELEASED fails', async () => {
    const paid = await seedPaidListing();
    const sellerAuth = await createAuth(paid.seller.userId);

    vi.spyOn(
      releasePassesRepository,
      'markLotItemsReleased',
    ).mockRejectedValueOnce(new Error('simulated item release failure'));

    await post(
      `/api/listings/${paid.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(500);

    const { rows: passes } = await pool.query(
      'SELECT release_pass_id FROM release_pass WHERE listing_id = $1',
      [paid.listing.listingId],
    );
    expect(passes).toHaveLength(0);

    const { rows: items } = await pool.query(
      'SELECT item_status FROM item WHERE lot_id = $1',
      [paid.lot.lotId],
    );
    expect(items.map((row) => row.item_status)).toEqual(['IN_YARD']);
  });

  it('rejects duplicate issuance (409), serializes concurrent issuance races to [201, 409], and rejects non-PAID listings (409)', async () => {
    // Non-PAID: PENDING_APPROVAL.
    const pending = await seedWonListing({ approve: false });
    await seedCarItemsForLot(pending.lot.lotId);
    const sellerAuth = await createAuth(pending.seller.userId);

    await post(
      `/api/listings/${pending.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(409);

    // Non-PAID: AWAITING_DOWN_PAYMENT and AWAITING_FINAL_PAYMENT.
    const awaiting = await seedWonListing({
      seller: pending.seller,
      bidder: pending.bidder,
      session: pending.session,
      register: false,
    });
    await seedCarItemsForLot(awaiting.lot.lotId);

    await post(
      `/api/listings/${awaiting.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(409);

    await payInstallment(
      awaiting.bidder.userId,
      awaiting.downPayment.paymentId,
    );
    await post(
      `/api/listings/${awaiting.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(409);

    // Settle 70% -> PAID, then race two concurrent POSTs.
    await payInstallment(
      awaiting.bidder.userId,
      awaiting.finalBalance.paymentId,
    );

    const [res1, res2] = await Promise.all([
      post(
        `/api/listings/${awaiting.listing.listingId}/release-pass`,
        sellerAuth,
      ),
      post(
        `/api/listings/${awaiting.listing.listingId}/release-pass`,
        sellerAuth,
      ),
    ]);
    expect([res1.status, res2.status].sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);

    // Sequential duplicate also returns 409.
    await post(
      `/api/listings/${awaiting.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(409);

    const { rows: passes } = await pool.query(
      'SELECT release_pass_id FROM release_pass WHERE listing_id = $1',
      [awaiting.listing.listingId],
    );
    expect(passes).toHaveLength(1);
  });

  it('retries cleanly within the same transaction if a generated release_pass_code collides', async () => {
    const first = await seedPaidListing();
    const second = await seedPaidListing({
      seller: first.seller,
      bidder: first.bidder,
      session: first.session,
      register: false,
    });
    const sellerAuth = await createAuth(first.seller.userId);

    const firstRes = await post(
      `/api/listings/${first.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(201);
    const collidingHex = firstRes.body.releasePass.releasePassCode.slice(3);

    vi.spyOn(crypto, 'randomBytes')
      .mockReturnValueOnce(Buffer.from(collidingHex, 'hex'))
      .mockReturnValueOnce(Buffer.from('112233445566', 'hex'));

    const secondRes = await post(
      `/api/listings/${second.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(201);

    expect(secondRes.body.releasePass.releasePassCode).toBe('RP-112233445566');
    const { rows: items } = await pool.query(
      'SELECT item_status FROM item WHERE lot_id = $1',
      [second.lot.lotId],
    );
    expect(items.map((row) => row.item_status)).toEqual(['RELEASED']);
  });

  it('enforces authentication, CSRF, Seller role, session ownership, and input validation on issuance', async () => {
    const paid = await seedPaidListing();
    const otherSeller = await createSeller();
    const admin = await createAdmin();

    const sellerAuth = await createAuth(paid.seller.userId);
    const otherSellerAuth = await createAuth(otherSeller.userId);
    const bidderAuth = await createAuth(paid.bidder.userId);
    const adminAuth = await createAuth(admin.userId);

    // Unauthenticated -> 401.
    await request(app)
      .post(`/api/listings/${paid.listing.listingId}/release-pass`)
      .expect(401);

    // Missing CSRF -> 403.
    await request(app)
      .post(`/api/listings/${paid.listing.listingId}/release-pass`)
      .set('Cookie', sellerAuth.cookie)
      .expect(403);

    // Wrong role (BIDDER / ADMIN) -> 403.
    await post(
      `/api/listings/${paid.listing.listingId}/release-pass`,
      bidderAuth,
    ).expect(403);
    await post(
      `/api/listings/${paid.listing.listingId}/release-pass`,
      adminAuth,
    ).expect(403);

    // Non-owner Seller -> 403.
    await post(
      `/api/listings/${paid.listing.listingId}/release-pass`,
      otherSellerAuth,
    ).expect(403);

    // Missing listing -> 404, malformed listingId -> 400.
    await post('/api/listings/999999999/release-pass', sellerAuth).expect(404);
    await post('/api/listings/not-an-id/release-pass', sellerAuth).expect(400);
  });
});

describe('Partial-default end-to-end release pass preservation', () => {
  it('allows issuing and downloading a release pass for a PAID lot after the bidder becomes DEFAULTED on another lot in the same session', async () => {
    // Lot A: won & fully PAID in Session 1.
    const lotA = await seedPaidListing({ winningPrice: '50000.00' });

    // Lot B: won in Session 1, then misses 30% due date -> DEFAULTED.
    const lotB = await seedWonListing({
      seller: lotA.seller,
      bidder: lotA.bidder,
      session: lotA.session,
      winningPrice: '70000.00',
      register: false,
    });
    await seedCarItemsForLot(lotB.lot.lotId);
    await pool.query(
      `UPDATE participates_in SET refund_status = 'HELD' WHERE bidder_id = $1 AND session_id = $2`,
      [lotA.bidder.userId, lotA.session.sessionId],
    );
    await expirePayment(lotB.downPayment.paymentId);

    const defaultResult = await processOverduePayment(
      lotB.downPayment.paymentId,
    );
    expect(defaultResult.processed).toBe(true);
    expect(defaultResult.accountStatus).toBe('DEFAULTED');

    const sellerAuth = await createAuth(lotA.seller.userId);
    const defaultedBidderAuth = await createAuth(lotA.bidder.userId);

    // Defaulted Lot B cannot receive a release pass (409).
    await post(
      `/api/listings/${lotB.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(409);

    // Already-PAID Lot A still receives a release pass even though winner is DEFAULTED.
    const issuedRes = await post(
      `/api/listings/${lotA.listing.listingId}/release-pass`,
      sellerAuth,
    ).expect(201);
    const { releasePassCode } = issuedRes.body.releasePass;

    // DEFAULTED bidder can retrieve the pass directly and via /users/me/release-passes.
    const detailRes = await get(
      `/api/listings/${lotA.listing.listingId}/release-pass`,
      defaultedBidderAuth,
    ).expect(200);
    expect(detailRes.body.releasePass.releasePassCode).toBe(releasePassCode);
    expect(detailRes.body.releasePass.lot.items[0].itemStatus).toBe('RELEASED');

    const listRes = await get(
      '/api/users/me/release-passes',
      defaultedBidderAuth,
    ).expect(200);
    expect(listRes.body.pagination.totalItems).toBe(1);
    expect(listRes.body.data[0]).toMatchObject({
      releasePassCode,
      listingId: lotA.listing.listingId,
      releaseStatus: 'ISSUED',
    });
  });
});

describe('GET release pass endpoints and GET /api/release-passes/verify/:code', () => {
  it('enforces role and ownership checks on GET /api/listings/:listingId/release-pass and GET /api/users/me/release-passes', async () => {
    const first = await seedPaidListing({ winningPrice: '100000.00' });
    const second = await seedPaidListing({
      seller: first.seller,
      bidder: first.bidder,
      session: first.session,
      register: false,
      winningPrice: '120000.00',
    });
    const otherBidder = await createBidder();
    const otherSeller = await createSeller();
    const admin = await createAdmin();

    const sellerAuth = await createAuth(first.seller.userId);
    const otherSellerAuth = await createAuth(otherSeller.userId);
    const bidderAuth = await createAuth(first.bidder.userId);
    const otherBidderAuth = await createAuth(otherBidder.userId);
    const adminAuth = await createAuth(admin.userId);

    // Before issuance -> 404.
    await get(
      `/api/listings/${first.listing.listingId}/release-pass`,
      bidderAuth,
    ).expect(404);

    // Issue both passes.
    const pass1 = (
      await post(
        `/api/listings/${first.listing.listingId}/release-pass`,
        sellerAuth,
      ).expect(201)
    ).body.releasePass;
    const pass2 = (
      await post(
        `/api/listings/${second.listing.listingId}/release-pass`,
        sellerAuth,
      ).expect(201)
    ).body.releasePass;

    // Winner, owning Seller, and Admin can read pass detail.
    for (const auth of [bidderAuth, sellerAuth, adminAuth]) {
      const res = await get(
        `/api/listings/${first.listing.listingId}/release-pass`,
        auth,
      ).expect(200);
      expect(res.body.releasePass.releasePassCode).toBe(pass1.releasePassCode);
    }

    // Non-winner Bidder and non-owner Seller get 403; unauthenticated gets 401; bad ID gets 400.
    await get(
      `/api/listings/${first.listing.listingId}/release-pass`,
      otherBidderAuth,
    ).expect(403);
    await get(
      `/api/listings/${first.listing.listingId}/release-pass`,
      otherSellerAuth,
    ).expect(403);
    await request(app)
      .get(`/api/listings/${first.listing.listingId}/release-pass`)
      .expect(401);
    await get('/api/listings/abc/release-pass', adminAuth).expect(400);

    // Paginated /users/me/release-passes for winner (newest first) vs empty for otherBidder.
    const page1 = await get(
      '/api/users/me/release-passes?page=1&limit=1',
      bidderAuth,
    ).expect(200);
    expect(page1.body.pagination).toMatchObject({
      page: 1,
      limit: 1,
      totalItems: 2,
      totalPages: 2,
    });
    expect(page1.body.data).toHaveLength(1);
    expect(page1.body.data[0].releasePassId).toBe(pass2.releasePassId);

    const otherList = await get(
      '/api/users/me/release-passes',
      otherBidderAuth,
    ).expect(200);
    expect(otherList.body.data).toEqual([]);
    expect(otherList.body.pagination.totalItems).toBe(0);

    // Non-BIDDER roles and invalid pagination on /users/me/release-passes.
    await get('/api/users/me/release-passes', sellerAuth).expect(403);
    await get('/api/users/me/release-passes', adminAuth).expect(403);
    await get('/api/users/me/release-passes?limit=0', bidderAuth).expect(400);
  });

  it('verifies pass codes for owning Seller and Admin (case-insensitive) while rejecting non-owners, Bidders, malformed, and unknown codes', async () => {
    const paid = await seedPaidListing({ winningPrice: '90000.00' });
    const otherSeller = await createSeller();
    const admin = await createAdmin();

    const sellerAuth = await createAuth(paid.seller.userId);
    const otherSellerAuth = await createAuth(otherSeller.userId);
    const bidderAuth = await createAuth(paid.bidder.userId);
    const adminAuth = await createAuth(admin.userId);

    const issued = (
      await post(
        `/api/listings/${paid.listing.listingId}/release-pass`,
        sellerAuth,
      ).expect(201)
    ).body.releasePass;

    // Owning Seller verifies with lowercase input -> normalized & 200.
    const sellerVerify = await get(
      `/api/release-passes/verify/${issued.releasePassCode.toLowerCase()}`,
      sellerAuth,
    ).expect(200);
    expect(sellerVerify.body.releasePass).toMatchObject({
      releasePassId: issued.releasePassId,
      releasePassCode: issued.releasePassCode,
      releaseStatus: 'ISSUED',
      listingId: paid.listing.listingId,
      winnerBidderId: paid.bidder.userId,
    });
    expect(sellerVerify.body.releasePass.lot.items[0].itemStatus).toBe(
      'RELEASED',
    );

    // Admin verifies any pass -> 200.
    const adminVerify = await get(
      `/api/release-passes/verify/${issued.releasePassCode}`,
      adminAuth,
    ).expect(200);
    expect(adminVerify.body.releasePass.releasePassId).toBe(
      issued.releasePassId,
    );

    // Non-owner Seller -> 403; Bidder -> 403; unauthenticated -> 401.
    await get(
      `/api/release-passes/verify/${issued.releasePassCode}`,
      otherSellerAuth,
    ).expect(403);
    await get(
      `/api/release-passes/verify/${issued.releasePassCode}`,
      bidderAuth,
    ).expect(403);
    await request(app)
      .get(`/api/release-passes/verify/${issued.releasePassCode}`)
      .expect(401);

    // Unknown valid-format code -> 404; malformed code -> 400.
    await get('/api/release-passes/verify/RP-000000000000', adminAuth).expect(
      404,
    );
    await get('/api/release-passes/verify/INVALID', adminAuth).expect(400);

    // Guard check: verify listing without pass doesn't affect valid pass lookup.
    const extraLot = await createLot({ lotStatus: 'LISTED' });
    await createListing({
      sessionId: paid.session.sessionId,
      lotId: extraLot.lotId,
      listingStatus: 'UNSOLD',
    });
    await get(
      `/api/release-passes/verify/${issued.releasePassCode}`,
      sellerAuth,
    ).expect(200);
  });
});
