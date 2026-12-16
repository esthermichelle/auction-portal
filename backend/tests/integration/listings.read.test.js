import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createBidder,
  createGovernmentBody,
  createListing,
  createLot,
  createSeller,
  createSession,
  createStorageSite,
} from '../helpers/factories.js';

const app = createApp();

let carSeq = 0;

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

async function createCarItem({
  lotId,
  yardId,
  bodyId = null,
  description = '2021 Sedan',
  photoUrl = 'https://example.test/car.jpg',
  chassisNumber,
  engineCc = 1600,
  condition = 'Good',
}) {
  carSeq += 1;
  const resolvedChassis = chassisNumber ?? `CHASSIS-LISTING-${carSeq}`;

  const itemRes = await pool.query(
    `INSERT INTO item (item_type, description, photo_url, yard_id, lot_id, body_id)
     VALUES ('CAR', $1, $2, $3, $4, $5)
     RETURNING item_id`,
    [description, photoUrl, yardId, lotId, bodyId],
  );
  const itemId = itemRes.rows[0].item_id;

  await pool.query(
    `INSERT INTO car (item_id, item_type, chassis_number, engine_cc, condition)
     VALUES ($1, 'CAR', $2, $3, $4)`,
    [itemId, resolvedChassis, engineCc, condition],
  );

  return { itemId, chassisNumber: resolvedChassis, engineCc, condition };
}

async function createScrapItem({
  lotId,
  yardId,
  bodyId = null,
  description = 'Sorted aluminum scrap',
  photoUrl = null,
  materialType = 'Aluminum',
  estimatedWeight = '1250.50',
}) {
  const itemRes = await pool.query(
    `INSERT INTO item (item_type, description, photo_url, yard_id, lot_id, body_id)
     VALUES ('SCRAP', $1, $2, $3, $4, $5)
     RETURNING item_id`,
    [description, photoUrl, yardId, lotId, bodyId],
  );
  const itemId = itemRes.rows[0].item_id;

  await pool.query(
    `INSERT INTO scrap (item_id, item_type, material_type, estimated_weight)
     VALUES ($1, 'SCRAP', $2, $3)`,
    [itemId, materialType, estimatedWeight],
  );

  return { itemId, materialType, estimatedWeight };
}

async function seedCarListing({
  sessionStatus = 'LIVE',
  listingStatus = 'LIVE',
  startingPrice = '100000.00',
  minBidIncrement = '1000.00',
  depositAmount = '5000.00',
  lotStatus = 'LISTED',
  withGovBody = true,
} = {}) {
  const seller = await createSeller();
  const yard = await createStorageSite({
    yardName: 'Alexandria Central Yard',
    location: 'Alexandria Port Gate 4',
  });
  const govBody = withGovBody
    ? await createGovernmentBody({
        bodyName: 'Egyptian Customs Authority',
        contactInformation: 'customs@gov.eg',
      })
    : null;
  const lot = await createLot({ lotType: 'SINGLE', lotStatus });
  const car = await createCarItem({
    lotId: lot.lotId,
    yardId: yard.yardId,
    bodyId: govBody?.bodyId ?? null,
  });
  const session = await createSession({
    sellerId: seller.userId,
    sessionStatus,
    depositAmount,
    sessionType: 'SINGLE_VEHICLES',
    startTime: '2026-01-01T10:00:00.000Z',
    endTime: '2026-01-02T10:00:00.000Z',
  });
  const listing = await createListing({
    lotId: lot.lotId,
    sessionId: session.sessionId,
    startingPrice,
    minBidIncrement,
    listingStatus,
  });

  return { seller, yard, govBody, lot, car, session, listing };
}

async function insertBid({ listingId, bidderId, bidAmount, bidTimestamp }) {
  const { rows } = await pool.query(
    `INSERT INTO bid (listing_id, bidder_id, bid_amount, bid_timestamp)
     VALUES ($1, $2, $3, $4)
     RETURNING bid_id, bid_amount, bid_timestamp`,
    [listingId, bidderId, bidAmount, bidTimestamp],
  );
  return rows[0];
}

describe('GET /api/listings/:listingId', () => {
  it('returns full public detail for a CAR lot with storage site and government body', async () => {
    const { yard, govBody, lot, car, session, listing } =
      await seedCarListing();

    const res = await request(app)
      .get(`/api/listings/${listing.listingId}`)
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      listingId: listing.listingId,
      sessionId: session.sessionId,
      lotId: lot.lotId,
      startingPrice: '100000.00',
      minBidIncrement: '1000.00',
      listingStatus: 'LIVE',
      winningPrice: null,
      winDate: null,
      approvalStatus: null,
      session: {
        sessionId: session.sessionId,
        sessionType: 'SINGLE_VEHICLES',
        sessionStatus: 'LIVE',
        startTime: '2026-01-01T10:00:00.000Z',
        endTime: '2026-01-02T10:00:00.000Z',
        depositAmount: '5000.00',
      },
      lot: {
        lotId: lot.lotId,
        lotType: 'SINGLE',
        lotStatus: 'LISTED',
        storageSite: {
          yardId: yard.yardId,
          yardName: 'Alexandria Central Yard',
          location: 'Alexandria Port Gate 4',
        },
        items: [
          {
            itemId: car.itemId,
            lotId: lot.lotId,
            itemType: 'CAR',
            itemStatus: 'IN_YARD',
            description: '2021 Sedan',
            photoUrl: 'https://example.test/car.jpg',
            yardId: yard.yardId,
            bodyId: govBody.bodyId,
            governmentBody: {
              bodyId: govBody.bodyId,
              bodyName: 'Egyptian Customs Authority',
              contactInformation: 'customs@gov.eg',
            },
            chassisNumber: car.chassisNumber,
            engineCc: 1600,
            condition: 'Good',
          },
        ],
      },
      bidSummary: {
        bidCount: 0,
        highestBidId: null,
        highestBidAmount: null,
        highestBidTimestamp: null,
        minimumNextBid: '100000.00',
      },
    });
  });

  it('returns full public detail for a SCRAP lot with materialType and estimatedWeight', async () => {
    const seller = await createSeller();
    const yard = await createStorageSite({
      yardName: 'Suez Scrap Yard',
      location: 'Suez Industrial Zone',
    });
    const lot = await createLot({ lotType: 'SCRAP', lotStatus: 'LISTED' });
    const scrap = await createScrapItem({
      lotId: lot.lotId,
      yardId: yard.yardId,
      materialType: 'Aluminum',
      estimatedWeight: '1250.50',
    });
    const session = await createSession({
      sellerId: seller.userId,
      sessionStatus: 'LIVE',
      depositAmount: '2000.00',
      sessionType: 'BULK_AND_SCRAP',
    });
    const listing = await createListing({
      lotId: lot.lotId,
      sessionId: session.sessionId,
      startingPrice: '25000.00',
      minBidIncrement: '500.00',
      listingStatus: 'LIVE',
    });

    const res = await request(app)
      .get(`/api/listings/${listing.listingId}`)
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.session.sessionType).toBe('BULK_AND_SCRAP');
    expect(res.body.lot).toEqual({
      lotId: lot.lotId,
      lotType: 'SCRAP',
      lotStatus: 'LISTED',
      storageSite: {
        yardId: yard.yardId,
        yardName: 'Suez Scrap Yard',
        location: 'Suez Industrial Zone',
      },
      items: [
        {
          itemId: scrap.itemId,
          lotId: lot.lotId,
          itemType: 'SCRAP',
          itemStatus: 'IN_YARD',
          description: 'Sorted aluminum scrap',
          photoUrl: null,
          yardId: yard.yardId,
          bodyId: null,
          governmentBody: null,
          materialType: 'Aluminum',
          estimatedWeight: '1250.50',
        },
      ],
    });
  });

  it('returns zero-bid summary with minimumNextBid equal to startingPrice', async () => {
    const { listing } = await seedCarListing({
      startingPrice: '10000.00',
      minBidIncrement: '250.50',
    });

    const res = await request(app)
      .get(`/api/listings/${listing.listingId}`)
      .expect(200);

    expect(res.body.bidSummary).toEqual({
      bidCount: 0,
      highestBidId: null,
      highestBidAmount: null,
      highestBidTimestamp: null,
      minimumNextBid: '10000.00',
    });
  });

  it('computes multi-bid summary and exact NUMERIC decimal minimumNextBid in PostgreSQL', async () => {
    const bidderOne = await createBidder();
    const bidderTwo = await createBidder();
    const { listing } = await seedCarListing({
      startingPrice: '9000.00',
      minBidIncrement: '250.50',
    });

    await insertBid({
      listingId: listing.listingId,
      bidderId: bidderOne.userId,
      bidAmount: '9500.00',
      bidTimestamp: '2026-01-01T11:00:00.000Z',
    });
    const highestBid = await insertBid({
      listingId: listing.listingId,
      bidderId: bidderTwo.userId,
      bidAmount: '10000.00',
      bidTimestamp: '2026-01-01T11:05:00.000Z',
    });

    const res = await request(app)
      .get(`/api/listings/${listing.listingId}`)
      .expect(200);

    expect(res.body.bidSummary).toEqual({
      bidCount: 2,
      highestBidId: highestBid.bid_id,
      highestBidAmount: '10000.00',
      highestBidTimestamp: '2026-01-01T11:05:00.000Z',
      minimumNextBid: '10250.50',
    });
  });

  it.each([
    ['SCHEDULED', 'SCHEDULED'],
    ['LIVE', 'LIVE'],
    ['SUSPENDED', 'LIVE'],
    ['CLOSED', 'UNSOLD'],
    ['CANCELLED', 'CANCELLED'],
  ])(
    'is publicly readable when parent session status is %s',
    async (sessionStatus, listingStatus) => {
      const { listing } = await seedCarListing({
        sessionStatus,
        listingStatus,
      });

      const res = await request(app)
        .get(`/api/listings/${listing.listingId}`)
        .expect(200);

      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.session.sessionStatus).toBe(sessionStatus);
    },
  );

  it.each(['DRAFT', 'PENDING_APPROVAL'])(
    'returns 404 when parent session status is %s',
    async (sessionStatus) => {
      const { listing } = await seedCarListing({
        sessionStatus,
        listingStatus: 'SCHEDULED',
      });

      await request(app)
        .get(`/api/listings/${listing.listingId}`)
        .expect(404);
    },
  );

  it('returns 404 for a non-existent listing ID', async () => {
    await request(app).get('/api/listings/999999').expect(404);
  });

  it.each(['abc', '0', '-1', '9223372036854775808'])(
    'returns 400 for invalid or overflow listing ID: %s',
    async (invalidId) => {
      await request(app).get(`/api/listings/${invalidId}`).expect(400);
    },
  );

  it('never exposes winnerBidderId, approvedBySellerId, or bidderId even on a CLOSED/PAID listing', async () => {
    const bidder = await createBidder();
    const { seller, listing } = await seedCarListing({
      sessionStatus: 'CLOSED',
      listingStatus: 'PAID',
      lotStatus: 'SOLD',
      startingPrice: '100000.00',
      minBidIncrement: '1000.00',
    });

    await insertBid({
      listingId: listing.listingId,
      bidderId: bidder.userId,
      bidAmount: '101000.00',
      bidTimestamp: '2026-01-01T12:00:00.000Z',
    });
    const winningBid = await insertBid({
      listingId: listing.listingId,
      bidderId: bidder.userId,
      bidAmount: '105000.00',
      bidTimestamp: '2026-01-01T13:00:00.000Z',
    });

    await pool.query(
      `UPDATE auction_listing
       SET winner_bidder_id = $2,
           winning_price = '105000.00',
           win_date = '2026-01-02T10:05:00.000Z',
           approved_by_seller_id = $3,
           approval_date = '2026-01-02T12:00:00.000Z',
           approval_status = 'APPROVED'
       WHERE listing_id = $1`,
      [listing.listingId, bidder.userId, seller.userId],
    );

    const res = await request(app)
      .get(`/api/listings/${listing.listingId}`)
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.listingStatus).toBe('PAID');
    expect(res.body.winningPrice).toBe('105000.00');
    expect(res.body.winDate).toBe('2026-01-02T10:05:00.000Z');
    expect(res.body.approvalStatus).toBe('APPROVED');
    expect(res.body.bidSummary).toEqual({
      bidCount: 2,
      highestBidId: winningBid.bid_id,
      highestBidAmount: '105000.00',
      highestBidTimestamp: '2026-01-01T13:00:00.000Z',
      minimumNextBid: '106000.00',
    });

    // Private actor identifiers must never be present anywhere in the response.
    expect(res.body).not.toHaveProperty('winnerBidderId');
    expect(res.body).not.toHaveProperty('winner_bidder_id');
    expect(res.body).not.toHaveProperty('approvedBySellerId');
    expect(res.body).not.toHaveProperty('approved_by_seller_id');
    expect(res.body).not.toHaveProperty('bidderId');
    expect(res.body.session).not.toHaveProperty('sellerId');
    expect(res.body.bidSummary).not.toHaveProperty('bidderId');
    expect(res.body.bidSummary).not.toHaveProperty('highestBidderId');

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('winnerBidderId');
    expect(serialized).not.toContain('approvedBySellerId');
    expect(serialized).not.toContain('bidderId');
  });
});
