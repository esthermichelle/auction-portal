import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createItem,
  createListing,
  createLot,
  createSeller,
  createSession,
  createStorageSite,
} from '../helpers/factories.js';
import { createAuth } from '../helpers/payments-fixtures.js';

async function insertCarItem({
  yardId,
  lotId,
  chassisNumber,
  engineCc = 1600,
}) {
  const item = await createItem({ itemType: 'CAR', yardId, lotId });
  await pool.query(
    `INSERT INTO car (item_id, item_type, chassis_number, engine_cc, condition)
     VALUES ($1, 'CAR', $2, $3, 'GOOD')`,
    [item.itemId, chassisNumber, engineCc],
  );
  return item;
}

async function insertScrapItem({
  yardId,
  lotId,
  materialType = 'STEEL',
  estimatedWeight,
}) {
  const item = await createItem({ itemType: 'SCRAP', yardId, lotId });
  await pool.query(
    `INSERT INTO scrap (item_id, item_type, material_type, estimated_weight)
     VALUES ($1, 'SCRAP', $2, $3)`,
    [item.itemId, materialType, estimatedWeight],
  );
  return item;
}

async function insertParticipation({
  bidderId,
  sessionId,
  refundStatus = 'HELD',
}) {
  await pool.query(
    `INSERT INTO participates_in (bidder_id, session_id, refund_status)
     VALUES ($1, $2, $3)`,
    [bidderId, sessionId, refundStatus],
  );
}

async function insertBidRow({ bidderId, listingId, bidAmount }) {
  await pool.query(
    `INSERT INTO bid (bidder_id, listing_id, bid_amount)
     VALUES ($1, $2, $3)`,
    [bidderId, listingId, bidAmount],
  );
}

async function updateListingOutcome(
  listingId,
  {
    winnerBidderId = null,
    winningPrice = null,
    winDate = null,
    approvalStatus = null,
    approvedBySellerId = null,
    approvalDate = null,
  },
) {
  await pool.query(
    `UPDATE auction_listing
     SET winner_bidder_id = $2,
         winning_price = $3,
         win_date = $4,
         approval_status = $5,
         approved_by_seller_id = $6,
         approval_date = $7
     WHERE listing_id = $1`,
    [
      listingId,
      winnerBidderId,
      winningPrice,
      winDate,
      approvalStatus,
      approvedBySellerId,
      approvalDate,
    ],
  );
}

async function insertReleasePass({ sellerId, listingId, code }) {
  await pool.query(
    `INSERT INTO release_pass (release_pass_code, release_status, seller_id, listing_id)
     VALUES ($1, 'ISSUED', $2, $3)`,
    [code, sellerId, listingId],
  );
}

describe('Detailed statistical reports (/api/reports/detailed/*)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('RBAC, validation, and empty-database behavior', () => {
    const endpoints = [
      '/api/reports/detailed/sessions-performance',
      '/api/reports/detailed/inventory-by-storage-site',
      '/api/reports/detailed/bidder-activity',
      '/api/reports/detailed/seller-performance',
    ];

    it('enforces ADMIN-only RBAC and rejects invalid sortBy across all 4 endpoints', async () => {
      const admin = await createAdmin();
      const seller = await createSeller();
      const bidder = await createBidder();

      const adminAuth = await createAuth(admin.userId);
      const sellerAuth = await createAuth(seller.userId);
      const bidderAuth = await createAuth(bidder.userId);

      for (const endpoint of endpoints) {
        const unauthRes = await request(app).get(endpoint);
        expect(unauthRes.status).toBe(401);

        const sellerRes = await request(app)
          .get(endpoint)
          .set('Cookie', sellerAuth.cookie);
        expect(sellerRes.status).toBe(403);

        const bidderRes = await request(app)
          .get(endpoint)
          .set('Cookie', bidderAuth.cookie);
        expect(bidderRes.status).toBe(403);

        const badSortRes = await request(app)
          .get(`${endpoint}?sortBy=invalid_column`)
          .set('Cookie', adminAuth.cookie);
        expect(badSortRes.status).toBe(400);
      }
    });

    it('returns empty data and zero pagination metadata when no matching rows exist', async () => {
      const admin = await createAdmin();
      const adminAuth = await createAuth(admin.userId);

      for (const endpoint of endpoints) {
        const res = await request(app)
          .get(endpoint)
          .set('Cookie', adminAuth.cookie);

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
      }
    });
  });

  describe('GET /api/reports/detailed/sessions-performance', () => {
    it('aggregates per-session metrics without participant join fan-out and supports filters, sorting, and pagination', async () => {
      const admin = await createAdmin();
      const adminAuth = await createAuth(admin.userId);

      const sellerA = await createSeller({ fname: 'Mona', lname: 'Hassan' });
      const sellerB = await createSeller({ fname: 'Tarek', lname: 'Nabil' });
      const bidder1 = await createBidder();
      const bidder2 = await createBidder();
      const bidder3 = await createBidder();

      // Session 1 (Jan): 3 participants, 4 listings (2 PAID: 100.01 + 333.33, 1 UNSOLD, 1 DEFAULTED)
      // Must NOT multiply revenue by 3 participants!
      const session1 = await createSession({
        sellerId: sellerA.userId,
        sessionType: 'SINGLE_VEHICLES',
        sessionStatus: 'CLOSED',
        depositAmount: '500.00',
        startTime: '2026-01-10T10:00:00Z',
        endTime: '2026-01-10T12:00:00Z',
      });
      await insertParticipation({
        bidderId: bidder1.userId,
        sessionId: session1.sessionId,
      });
      await insertParticipation({
        bidderId: bidder2.userId,
        sessionId: session1.sessionId,
      });
      await insertParticipation({
        bidderId: bidder3.userId,
        sessionId: session1.sessionId,
      });

      const listing1a = await createListing({
        sessionId: session1.sessionId,
        lotId: (await createLot({ lotStatus: 'SOLD' })).lotId,
        startingPrice: '100.00',
        listingStatus: 'PAID',
      });
      await updateListingOutcome(listing1a.listingId, {
        winnerBidderId: bidder1.userId,
        winningPrice: '100.01',
        winDate: '2026-01-10T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: sellerA.userId,
        approvalDate: '2026-01-11T10:00:00Z',
      });

      const listing1b = await createListing({
        sessionId: session1.sessionId,
        lotId: (await createLot({ lotStatus: 'SOLD' })).lotId,
        startingPrice: '200.00',
        listingStatus: 'PAID',
      });
      await updateListingOutcome(listing1b.listingId, {
        winnerBidderId: bidder2.userId,
        winningPrice: '333.33',
        winDate: '2026-01-10T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: sellerA.userId,
        approvalDate: '2026-01-11T10:00:00Z',
      });

      await createListing({
        sessionId: session1.sessionId,
        lotId: (await createLot({ lotStatus: 'AVAILABLE' })).lotId,
        startingPrice: '150.00',
        listingStatus: 'UNSOLD',
      });

      const listing1d = await createListing({
        sessionId: session1.sessionId,
        lotId: (await createLot({ lotStatus: 'AVAILABLE' })).lotId,
        startingPrice: '200.00',
        listingStatus: 'DEFAULTED',
      });
      await updateListingOutcome(listing1d.listingId, {
        winnerBidderId: bidder3.userId,
        winningPrice: '400.00',
        winDate: '2026-01-10T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: sellerA.userId,
        approvalDate: '2026-01-11T10:00:00Z',
      });

      // Session 2 (Mar): 1 participant, 1 PAID listing (500.00)
      const session2 = await createSession({
        sellerId: sellerB.userId,
        sessionType: 'BULK_AND_SCRAP',
        sessionStatus: 'CLOSED',
        depositAmount: '1000.00',
        startTime: '2026-03-10T10:00:00Z',
        endTime: '2026-03-10T12:00:00Z',
      });
      await insertParticipation({
        bidderId: bidder1.userId,
        sessionId: session2.sessionId,
      });
      const listing2a = await createListing({
        sessionId: session2.sessionId,
        lotId: (await createLot({ lotType: 'SCRAP', lotStatus: 'SOLD' })).lotId,
        startingPrice: '300.00',
        listingStatus: 'PAID',
      });
      await updateListingOutcome(listing2a.listingId, {
        winnerBidderId: bidder1.userId,
        winningPrice: '500.00',
        winDate: '2026-03-10T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: sellerB.userId,
        approvalDate: '2026-03-11T10:00:00Z',
      });

      // Session 3 (Feb): DRAFT, 0 participants, 0 listings (tests NULLS LAST on avgWinningPrice)
      const session3 = await createSession({
        sellerId: sellerA.userId,
        sessionType: 'SINGLE_VEHICLES',
        sessionStatus: 'DRAFT',
        depositAmount: '250.00',
        startTime: '2026-02-10T10:00:00Z',
        endTime: '2026-02-10T12:00:00Z',
      });

      // Default sort (startTime desc): Session 2 (Mar) -> Session 3 (Feb) -> Session 1 (Jan)
      const allRes = await request(app)
        .get('/api/reports/detailed/sessions-performance')
        .set('Cookie', adminAuth.cookie);

      expect(allRes.status).toBe(200);
      expect(allRes.body.pagination.totalItems).toBe(3);
      expect(allRes.body.data.map((r) => r.sessionId)).toEqual([
        session2.sessionId,
        session3.sessionId,
        session1.sessionId,
      ]);

      // Verify exact Session 1 aggregates (zero 3x participant fan-out!)
      expect(allRes.body.data[2]).toEqual({
        sessionId: session1.sessionId,
        sessionType: 'SINGLE_VEHICLES',
        sessionStatus: 'CLOSED',
        startTime: '2026-01-10T10:00:00.000Z',
        endTime: '2026-01-10T12:00:00.000Z',
        depositAmount: '500.00',
        sellerId: sellerA.userId,
        sellerName: 'Mona Hassan',
        participantCount: 3,
        listingCount: 4,
        paidListingCount: 2,
        unsoldListingCount: 1,
        defaultedListingCount: 1,
        realizedRevenue: '433.34',
        minWinningPrice: '100.01',
        avgWinningPrice: '216.67',
        maxWinningPrice: '333.33',
      });

      // Sort by avgWinningPrice desc with NULLS LAST: Session 2 (500.00) -> Session 1 (216.67) -> Session 3 (null)
      const avgDescRes = await request(app)
        .get(
          '/api/reports/detailed/sessions-performance?sortBy=avgWinningPrice&sortOrder=desc',
        )
        .set('Cookie', adminAuth.cookie);

      expect(avgDescRes.status).toBe(200);
      expect(avgDescRes.body.data.map((r) => r.sessionId)).toEqual([
        session2.sessionId,
        session1.sessionId,
        session3.sessionId,
      ]);
      expect(avgDescRes.body.data[2].avgWinningPrice).toBeNull();

      // Sort by participantCount desc + pagination (page=1, limit=2)
      const pagedRes = await request(app)
        .get(
          '/api/reports/detailed/sessions-performance?sortBy=participantCount&sortOrder=desc&page=1&limit=2',
        )
        .set('Cookie', adminAuth.cookie);

      expect(pagedRes.status).toBe(200);
      expect(pagedRes.body.data.map((r) => r.sessionId)).toEqual([
        session1.sessionId,
        session2.sessionId,
      ]);
      expect(pagedRes.body.pagination).toEqual({
        page: 1,
        limit: 2,
        totalItems: 3,
        totalPages: 2,
        hasNextPage: true,
        hasPrevPage: false,
      });

      // Filters: sellerId + sessionStatus + date range
      const filteredRes = await request(app)
        .get(
          `/api/reports/detailed/sessions-performance?sellerId=${sellerA.userId}&sessionStatus=CLOSED&from=2026-01-01T00:00:00Z&to=2026-01-31T23:59:59Z`,
        )
        .set('Cookie', adminAuth.cookie);

      expect(filteredRes.status).toBe(200);
      expect(filteredRes.body.data.map((r) => r.sessionId)).toEqual([
        session1.sessionId,
      ]);
    });
  });

  describe('GET /api/reports/detailed/inventory-by-storage-site', () => {
    it('counts DISTINCT lots vs items and computes exact scrap weights per yard with lotType filtering and sorting', async () => {
      const admin = await createAdmin();
      const adminAuth = await createAuth(admin.userId);

      const yardAlex = await createStorageSite({
        yardName: 'Alexandria Port Yard',
        location: 'Alexandria',
      });
      const yardCairo = await createStorageSite({
        yardName: 'Cairo Customs Yard',
        location: 'Cairo',
      });
      const yardEmpty = await createStorageSite({
        yardName: 'Suez Empty Yard',
        location: 'Suez',
      });

      // Alexandria: 1 BULK lot (AVAILABLE, 3 cars) + 1 SCRAP lot (SOLD, 2 scrap items: 125.50 + 200.25 = 325.75)
      const bulkLot = await createLot({
        lotType: 'BULK',
        lotStatus: 'AVAILABLE',
      });
      await insertCarItem({
        yardId: yardAlex.yardId,
        lotId: bulkLot.lotId,
        chassisNumber: 'CH-1',
      });
      await insertCarItem({
        yardId: yardAlex.yardId,
        lotId: bulkLot.lotId,
        chassisNumber: 'CH-2',
      });
      await insertCarItem({
        yardId: yardAlex.yardId,
        lotId: bulkLot.lotId,
        chassisNumber: 'CH-3',
      });

      const scrapLot = await createLot({ lotType: 'SCRAP', lotStatus: 'SOLD' });
      await insertScrapItem({
        yardId: yardAlex.yardId,
        lotId: scrapLot.lotId,
        estimatedWeight: '125.50',
      });
      await insertScrapItem({
        yardId: yardAlex.yardId,
        lotId: scrapLot.lotId,
        estimatedWeight: '200.25',
      });

      // Cairo: 1 SINGLE lot (LISTED, 1 car)
      const singleLot = await createLot({
        lotType: 'SINGLE',
        lotStatus: 'LISTED',
      });
      await insertCarItem({
        yardId: yardCairo.yardId,
        lotId: singleLot.lotId,
        chassisNumber: 'CH-4',
      });

      const allRes = await request(app)
        .get('/api/reports/detailed/inventory-by-storage-site')
        .set('Cookie', adminAuth.cookie);

      expect(allRes.status).toBe(200);
      expect(allRes.body.pagination.totalItems).toBe(3);
      // Default sort: yardName asc (Alexandria -> Cairo -> Suez)
      expect(allRes.body.data).toEqual([
        {
          yardId: yardAlex.yardId,
          yardName: 'Alexandria Port Yard',
          location: 'Alexandria',
          totalLots: 2,
          availableLots: 1,
          listedLots: 0,
          soldLots: 1,
          carItemCount: 3,
          scrapItemCount: 2,
          totalScrapWeight: '325.75',
          minScrapWeight: '125.50',
          avgScrapWeight: '162.88',
          maxScrapWeight: '200.25',
        },
        {
          yardId: yardCairo.yardId,
          yardName: 'Cairo Customs Yard',
          location: 'Cairo',
          totalLots: 1,
          availableLots: 0,
          listedLots: 1,
          soldLots: 0,
          carItemCount: 1,
          scrapItemCount: 0,
          totalScrapWeight: '0.00',
          minScrapWeight: null,
          avgScrapWeight: null,
          maxScrapWeight: null,
        },
        {
          yardId: yardEmpty.yardId,
          yardName: 'Suez Empty Yard',
          location: 'Suez',
          totalLots: 0,
          availableLots: 0,
          listedLots: 0,
          soldLots: 0,
          carItemCount: 0,
          scrapItemCount: 0,
          totalScrapWeight: '0.00',
          minScrapWeight: null,
          avgScrapWeight: null,
          maxScrapWeight: null,
        },
      ]);

      // Filter by lotType=BULK: only Alexandria's BULK lot & its 3 cars should count; scrap weight becomes 0.00
      const bulkRes = await request(app)
        .get(
          '/api/reports/detailed/inventory-by-storage-site?lotType=BULK&sortBy=carItemCount&sortOrder=desc',
        )
        .set('Cookie', adminAuth.cookie);

      expect(bulkRes.status).toBe(200);
      expect(bulkRes.body.data[0]).toMatchObject({
        yardId: yardAlex.yardId,
        totalLots: 1,
        availableLots: 1,
        soldLots: 0,
        carItemCount: 3,
        scrapItemCount: 0,
        totalScrapWeight: '0.00',
        avgScrapWeight: null,
      });
      expect(bulkRes.body.data[1]).toMatchObject({
        yardId: yardCairo.yardId,
        totalLots: 0,
        carItemCount: 0,
      });
    });
  });

  describe('GET /api/reports/detailed/bidder-activity', () => {
    it('aggregates INDIVIDUAL and DEALER activity without fan-out and supports filters and sorting', async () => {
      const admin = await createAdmin();
      const adminAuth = await createAuth(admin.userId);
      const seller = await createSeller();

      const indBidder = await createBidder({
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'VERIFIED',
        accountStatus: 'ACTIVE',
        fname: 'Karim',
        lname: 'Adel',
        email: 'karim@example.test',
      });
      const dealerBidder = await createBidder({
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        accountStatus: 'DEFAULTED',
        companyName: 'Nile Auto Trading',
        email: 'nile@example.test',
      });
      const idleBidder = await createBidder({
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'PENDING',
        accountStatus: 'ACTIVE',
        fname: 'Sara',
        lname: 'Youssef',
        email: 'sara@example.test',
      });

      const session1 = await createSession({
        sellerId: seller.userId,
        sessionStatus: 'CLOSED',
      });
      const session2 = await createSession({
        sellerId: seller.userId,
        sessionStatus: 'CLOSED',
      });

      // Karim joins 2 sessions, places 3 bids, wins 2 PAID listings (100.01 + 200.00 = 300.01)
      await insertParticipation({
        bidderId: indBidder.userId,
        sessionId: session1.sessionId,
      });
      await insertParticipation({
        bidderId: indBidder.userId,
        sessionId: session2.sessionId,
      });

      const l1 = await createListing({
        sessionId: session1.sessionId,
        lotId: (await createLot({ lotStatus: 'SOLD' })).lotId,
        startingPrice: '100.00',
        listingStatus: 'PAID',
      });
      await updateListingOutcome(l1.listingId, {
        winnerBidderId: indBidder.userId,
        winningPrice: '100.01',
        winDate: '2026-01-10T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: seller.userId,
        approvalDate: '2026-01-11T10:00:00Z',
      });
      await insertBidRow({
        bidderId: indBidder.userId,
        listingId: l1.listingId,
        bidAmount: '100.00',
      });
      await insertBidRow({
        bidderId: indBidder.userId,
        listingId: l1.listingId,
        bidAmount: '100.01',
      });

      const l2 = await createListing({
        sessionId: session2.sessionId,
        lotId: (await createLot({ lotStatus: 'SOLD' })).lotId,
        startingPrice: '150.00',
        listingStatus: 'PAID',
      });
      await updateListingOutcome(l2.listingId, {
        winnerBidderId: indBidder.userId,
        winningPrice: '200.00',
        winDate: '2026-02-10T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: seller.userId,
        approvalDate: '2026-02-11T10:00:00Z',
      });
      await insertBidRow({
        bidderId: indBidder.userId,
        listingId: l2.listingId,
        bidAmount: '200.00',
      });

      // Nile Auto Trading joins 1 session, places 1 bid, wins 1 DEFAULTED listing (400.00 -> NOT counted in totalSpent!)
      await insertParticipation({
        bidderId: dealerBidder.userId,
        sessionId: session1.sessionId,
      });
      const l3 = await createListing({
        sessionId: session1.sessionId,
        lotId: (await createLot({ lotStatus: 'AVAILABLE' })).lotId,
        startingPrice: '300.00',
        listingStatus: 'DEFAULTED',
      });
      await updateListingOutcome(l3.listingId, {
        winnerBidderId: dealerBidder.userId,
        winningPrice: '400.00',
        winDate: '2026-01-10T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: seller.userId,
        approvalDate: '2026-01-11T10:00:00Z',
      });
      await insertBidRow({
        bidderId: dealerBidder.userId,
        listingId: l3.listingId,
        bidAmount: '400.00',
      });

      // Default sort: totalSpent desc -> Karim (300.01), then Nile (0.00) & Sara (0.00) ordered by user_id asc
      const allRes = await request(app)
        .get('/api/reports/detailed/bidder-activity')
        .set('Cookie', adminAuth.cookie);

      expect(allRes.status).toBe(200);
      expect(allRes.body.data).toEqual([
        {
          bidderId: indBidder.userId,
          displayName: 'Karim Adel',
          email: 'karim@example.test',
          bidderType: 'INDIVIDUAL',
          verificationStatus: 'VERIFIED',
          accountStatus: 'ACTIVE',
          sessionsJoined: 2,
          bidsPlaced: 3,
          lotsWon: 2,
          lotsPaid: 2,
          lotsDefaulted: 0,
          totalSpent: '300.01',
          avgWinningPrice: '150.01',
          maxWinningPrice: '200.00',
        },
        {
          bidderId: dealerBidder.userId,
          displayName: 'Nile Auto Trading',
          email: 'nile@example.test',
          bidderType: 'DEALER',
          verificationStatus: 'VERIFIED',
          accountStatus: 'DEFAULTED',
          sessionsJoined: 1,
          bidsPlaced: 1,
          lotsWon: 1,
          lotsPaid: 0,
          lotsDefaulted: 1,
          totalSpent: '0.00',
          avgWinningPrice: null,
          maxWinningPrice: null,
        },
        {
          bidderId: idleBidder.userId,
          displayName: 'Sara Youssef',
          email: 'sara@example.test',
          bidderType: 'INDIVIDUAL',
          verificationStatus: 'PENDING',
          accountStatus: 'ACTIVE',
          sessionsJoined: 0,
          bidsPlaced: 0,
          lotsWon: 0,
          lotsPaid: 0,
          lotsDefaulted: 0,
          totalSpent: '0.00',
          avgWinningPrice: null,
          maxWinningPrice: null,
        },
      ]);

      // Filter by bidderType=DEALER & accountStatus=DEFAULTED
      const dealerRes = await request(app)
        .get(
          '/api/reports/detailed/bidder-activity?bidderType=DEALER&accountStatus=DEFAULTED',
        )
        .set('Cookie', adminAuth.cookie);

      expect(dealerRes.status).toBe(200);
      expect(dealerRes.body.data.map((r) => r.bidderId)).toEqual([
        dealerBidder.userId,
      ]);

      // Sort by displayName asc: Karim Adel -> Nile Auto Trading -> Sara Youssef
      const nameAscRes = await request(app)
        .get(
          '/api/reports/detailed/bidder-activity?sortBy=displayName&sortOrder=asc',
        )
        .set('Cookie', adminAuth.cookie);

      expect(nameAscRes.status).toBe(200);
      expect(nameAscRes.body.data.map((r) => r.displayName)).toEqual([
        'Karim Adel',
        'Nile Auto Trading',
        'Sara Youssef',
      ]);
    });
  });

  describe('GET /api/reports/detailed/seller-performance', () => {
    it('aggregates seller sessions, listings, approvals, revenue, and release passes cleanly with date and status filters', async () => {
      const admin = await createAdmin();
      const adminAuth = await createAuth(admin.userId);

      const seller1 = await createSeller({
        fname: 'Heba',
        lname: 'Fawzy',
        department: 'Alexandria Customs',
        employeeCode: 'EMP-101',
        accountStatus: 'ACTIVE',
      });
      const seller2 = await createSeller({
        fname: 'Amr',
        lname: 'Samir',
        department: 'Cairo Fleet',
        employeeCode: 'EMP-202',
        accountStatus: 'SUSPENDED',
      });
      const bidder = await createBidder();

      // Seller 1 Session A (Jan): 2 listings (1 PAID with release pass = 250.50, 1 REJECTED)
      const s1Jan = await createSession({
        sellerId: seller1.userId,
        sessionStatus: 'CLOSED',
        startTime: '2026-01-15T10:00:00Z',
        endTime: '2026-01-15T12:00:00Z',
      });
      const l1 = await createListing({
        sessionId: s1Jan.sessionId,
        lotId: (await createLot({ lotStatus: 'SOLD' })).lotId,
        startingPrice: '200.00',
        listingStatus: 'PAID',
      });
      await updateListingOutcome(l1.listingId, {
        winnerBidderId: bidder.userId,
        winningPrice: '250.50',
        winDate: '2026-01-15T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: seller1.userId,
        approvalDate: '2026-01-16T10:00:00Z',
      });
      await insertReleasePass({
        sellerId: seller1.userId,
        listingId: l1.listingId,
        code: 'RP-JAN-001',
      });

      const l2 = await createListing({
        sessionId: s1Jan.sessionId,
        lotId: (await createLot({ lotStatus: 'AVAILABLE' })).lotId,
        startingPrice: '100.00',
        listingStatus: 'REJECTED',
      });
      await updateListingOutcome(l2.listingId, {
        winnerBidderId: bidder.userId,
        winningPrice: '120.00',
        winDate: '2026-01-15T12:00:00Z',
        approvalStatus: 'REJECTED',
        approvedBySellerId: seller1.userId,
        approvalDate: '2026-01-16T11:00:00Z',
      });

      // Seller 1 Session B (Mar): 1 PAID listing (100.25, no release pass yet)
      const s1Mar = await createSession({
        sellerId: seller1.userId,
        sessionStatus: 'CLOSED',
        startTime: '2026-03-15T10:00:00Z',
        endTime: '2026-03-15T12:00:00Z',
      });
      const l3 = await createListing({
        sessionId: s1Mar.sessionId,
        lotId: (await createLot({ lotStatus: 'SOLD' })).lotId,
        startingPrice: '100.00',
        listingStatus: 'PAID',
      });
      await updateListingOutcome(l3.listingId, {
        winnerBidderId: bidder.userId,
        winningPrice: '100.25',
        winDate: '2026-03-15T12:00:00Z',
        approvalStatus: 'APPROVED',
        approvedBySellerId: seller1.userId,
        approvalDate: '2026-03-16T10:00:00Z',
      });

      // All-time check: Seller 1 has 2 sessions, 3 listings, 2 approved, 1 rejected, 2 paid, 350.75 revenue, 1 pass
      // Seller 2 has 0 across the board
      const allRes = await request(app)
        .get('/api/reports/detailed/seller-performance')
        .set('Cookie', adminAuth.cookie);

      expect(allRes.status).toBe(200);
      expect(allRes.body.data).toEqual([
        {
          sellerId: seller1.userId,
          sellerName: 'Heba Fawzy',
          department: 'Alexandria Customs',
          employeeCode: 'EMP-101',
          accountStatus: 'ACTIVE',
          sessionsCreated: 2,
          listingsManaged: 3,
          approvedWinners: 2,
          rejectedWinners: 1,
          paidListings: 2,
          realizedRevenue: '350.75',
          releasePassesIssued: 1,
        },
        {
          sellerId: seller2.userId,
          sellerName: 'Amr Samir',
          department: 'Cairo Fleet',
          employeeCode: 'EMP-202',
          accountStatus: 'SUSPENDED',
          sessionsCreated: 0,
          listingsManaged: 0,
          approvedWinners: 0,
          rejectedWinners: 0,
          paidListings: 0,
          realizedRevenue: '0.00',
          releasePassesIssued: 0,
        },
      ]);

      // Date window (March only): Seller 1 sees ONLY Session B (100.25, 0 release passes),
      // and Seller 2 still remains in the LEFT JOIN result with 0s.
      const marchRes = await request(app)
        .get(
          '/api/reports/detailed/seller-performance?from=2026-03-01T00:00:00Z&to=2026-03-31T23:59:59Z',
        )
        .set('Cookie', adminAuth.cookie);

      expect(marchRes.status).toBe(200);
      expect(marchRes.body.data).toHaveLength(2);
      expect(marchRes.body.data[0]).toMatchObject({
        sellerId: seller1.userId,
        sessionsCreated: 1,
        listingsManaged: 1,
        approvedWinners: 1,
        rejectedWinners: 0,
        paidListings: 1,
        realizedRevenue: '100.25',
        releasePassesIssued: 0,
      });

      // Filter by accountStatus=ACTIVE excludes suspended Seller 2
      const activeOnlyRes = await request(app)
        .get('/api/reports/detailed/seller-performance?accountStatus=ACTIVE')
        .set('Cookie', adminAuth.cookie);

      expect(activeOnlyRes.status).toBe(200);
      expect(activeOnlyRes.body.data.map((r) => r.sellerId)).toEqual([
        seller1.userId,
      ]);

      // Sort by sellerName asc: Amr Samir -> Heba Fawzy
      const nameAscRes = await request(app)
        .get(
          '/api/reports/detailed/seller-performance?sortBy=sellerName&sortOrder=asc',
        )
        .set('Cookie', adminAuth.cookie);

      expect(nameAscRes.status).toBe(200);
      expect(nameAscRes.body.data.map((r) => r.sellerName)).toEqual([
        'Amr Samir',
        'Heba Fawzy',
      ]);
    });
  });
});
