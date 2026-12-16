import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { getSessionCookieName } from '../../src/modules/auth/session.utils.js';
import { seedSessionForUser } from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createGovernmentBody,
  createListing,
  createSeller,
  createSession,
  createStorageSite,
} from '../helpers/factories.js';

async function createAuthHeaders(userId) {
  const tokens = await seedSessionForUser(userId);
  return {
    cookie: `${getSessionCookieName('test')}=${tokens.cookieValue}`,
    csrfToken: tokens.csrfToken,
  };
}

function makeCarItem(overrides = {}) {
  return {
    itemType: 'CAR',
    description: '2021 Hyundai Elantra',
    photoUrl: 'https://cdn.example.eg/cars/elantra.jpg',
    chassisNumber: 'KMHD84LF1MU000001',
    engineCc: 1600,
    condition: 'Good',
    ...overrides,
  };
}

function makeScrapItem(overrides = {}) {
  return {
    itemType: 'SCRAP',
    description: 'Seized industrial steel scrap',
    photoUrl: 'https://cdn.example.eg/scrap/steel.jpg',
    materialType: 'Steel',
    estimatedWeight: '1500.25',
    ...overrides,
  };
}

async function createLotViaApi(auth, payload) {
  const res = await request(app)
    .post('/api/lots')
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken)
    .send(payload)
    .expect(201);

  return res.body;
}

describe('Lots & Items API (/api/lots and /api/items)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('Creating lots (POST /api/lots)', () => {
    it('allows a seller to create a SINGLE lot with 1 CAR atomically', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite({
        yardName: 'Alexandria Yard',
        location: 'Alexandria Port',
      });
      const { bodyId } = await createGovernmentBody({
        bodyName: 'Ministry of Finance',
        contactInformation: 'finance@gov.eg',
      });

      const res = await request(app)
        .post('/api/lots')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          lotType: 'SINGLE',
          yardId,
          items: [makeCarItem({ bodyId })],
        })
        .expect(201);

      expect(res.body).toMatchObject({
        lotType: 'SINGLE',
        lotStatus: 'AVAILABLE',
        storageSite: {
          yardId,
          yardName: 'Alexandria Yard',
          location: 'Alexandria Port',
        },
        items: [
          {
            itemType: 'CAR',
            itemStatus: 'IN_YARD',
            description: '2021 Hyundai Elantra',
            photoUrl: 'https://cdn.example.eg/cars/elantra.jpg',
            yardId,
            bodyId,
            governmentBody: {
              bodyId,
              bodyName: 'Ministry of Finance',
              contactInformation: 'finance@gov.eg',
            },
            chassisNumber: 'KMHD84LF1MU000001',
            engineCc: 1600,
            condition: 'Good',
          },
        ],
      });
    });

    it('creates a BULK lot with 2+ CARs and optional government bodies', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();
      const { bodyId } = await createGovernmentBody();

      const lot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId,
        items: [
          makeCarItem({ chassisNumber: 'BULK-VIN-001', bodyId }),
          makeCarItem({
            chassisNumber: 'BULK-VIN-002',
            bodyId: null,
            engineCc: null,
            condition: null,
          }),
        ],
      });

      expect(lot.lotType).toBe('BULK');
      expect(lot.items).toHaveLength(2);
      expect(lot.items[0].governmentBody.bodyId).toBe(bodyId);
      expect(lot.items[1].governmentBody).toBeNull();
      expect(lot.items[1].engineCc).toBeNull();
    });

    it('creates a SCRAP lot preserving exact NUMERIC(12, 2) weight precision', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const lot = await createLotViaApi(auth, {
        lotType: 'SCRAP',
        yardId,
        items: [
          makeScrapItem({ estimatedWeight: '0.01' }),
          makeScrapItem({
            materialType: 'Aluminum',
            estimatedWeight: '9999999999.99',
          }),
        ],
      });

      expect(lot.lotType).toBe('SCRAP');
      expect(lot.items.map((item) => item.estimatedWeight)).toEqual([
        '0.01',
        '9999999999.99',
      ]);
    });

    it('rolls back completely when yardId does not exist (404)', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);

      await request(app)
        .post('/api/lots')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          lotType: 'SINGLE',
          yardId: '999999',
          items: [makeCarItem()],
        })
        .expect(404);

      const lotsCount = await pool.query('SELECT COUNT(*)::int AS c FROM lot');
      const itemsCount = await pool.query(
        'SELECT COUNT(*)::int AS c FROM item',
      );
      expect(lotsCount.rows[0].c).toBe(0);
      expect(itemsCount.rows[0].c).toBe(0);
    });

    it('rolls back completely when any bodyId does not exist (404)', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();
      const { bodyId } = await createGovernmentBody();

      await request(app)
        .post('/api/lots')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          lotType: 'BULK',
          yardId,
          items: [
            makeCarItem({ chassisNumber: 'VIN-GOOD-1', bodyId }),
            makeCarItem({ chassisNumber: 'VIN-BAD-2', bodyId: '999999' }),
          ],
        })
        .expect(404);

      const lotsCount = await pool.query('SELECT COUNT(*)::int AS c FROM lot');
      expect(lotsCount.rows[0].c).toBe(0);
    });

    it('rejects duplicate chassisNumber across lots (case-insensitive) and rolls back orphan rows', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem({ chassisNumber: 'UNIQUE-VIN-100' })],
      });

      await request(app)
        .post('/api/lots')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          lotType: 'BULK',
          yardId,
          items: [
            makeCarItem({ chassisNumber: 'FRESH-VIN-200' }),
            makeCarItem({ chassisNumber: 'unique-vin-100' }),
          ],
        })
        .expect(409);

      const lotsCount = await pool.query('SELECT COUNT(*)::int AS c FROM lot');
      const itemsCount = await pool.query(
        'SELECT COUNT(*)::int AS c FROM item',
      );
      const carsCount = await pool.query('SELECT COUNT(*)::int AS c FROM car');
      expect(lotsCount.rows[0].c).toBe(1);
      expect(itemsCount.rows[0].c).toBe(1);
      expect(carsCount.rows[0].c).toBe(1);
    });

    it('enforces auth, SELLER role, active status, and CSRF on POST /api/lots', async () => {
      const { yardId } = await createStorageSite();
      const payload = {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem()],
      };

      await request(app).post('/api/lots').send(payload).expect(401);

      const admin = await createAdmin();
      const adminAuth = await createAuthHeaders(admin.userId);
      await request(app)
        .post('/api/lots')
        .set('Cookie', adminAuth.cookie)
        .set('X-CSRF-Token', adminAuth.csrfToken)
        .send(payload)
        .expect(403);

      const bidder = await createBidder();
      const bidderAuth = await createAuthHeaders(bidder.userId);
      await request(app)
        .post('/api/lots')
        .set('Cookie', bidderAuth.cookie)
        .set('X-CSRF-Token', bidderAuth.csrfToken)
        .send(payload)
        .expect(403);

      const seller = await createSeller();
      const sellerAuth = await createAuthHeaders(seller.userId);
      await request(app)
        .post('/api/lots')
        .set('Cookie', sellerAuth.cookie)
        .send(payload)
        .expect(403);

      await pool.query(
        `UPDATE users SET account_status = 'SUSPENDED' WHERE user_id = $1`,
        [seller.userId],
      );
      await request(app)
        .post('/api/lots')
        .set('Cookie', sellerAuth.cookie)
        .set('X-CSRF-Token', sellerAuth.csrfToken)
        .send(payload)
        .expect(403);
    });
  });

  describe('Public reads (GET /api/lots and GET /api/lots/:lotId)', () => {
    it('returns consistent empty pagination metadata when no lots exist', async () => {
      const res = await request(app).get('/api/lots').expect(200);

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

    it('filters by lotType, lotStatus, yardId, and bodyId without join fan-out', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const yardA = await createStorageSite({ yardName: 'Yard A' });
      const yardB = await createStorageSite({ yardName: 'Yard B' });
      const bodyA = await createGovernmentBody({ bodyName: 'Body A' });

      const bulkLot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId: yardA.yardId,
        items: [
          makeCarItem({ chassisNumber: 'FAN-1', bodyId: bodyA.bodyId }),
          makeCarItem({ chassisNumber: 'FAN-2', bodyId: bodyA.bodyId }),
        ],
      });
      const scrapLot = await createLotViaApi(auth, {
        lotType: 'SCRAP',
        yardId: yardB.yardId,
        items: [makeScrapItem()],
      });

      await pool.query(
        `UPDATE lot SET lot_status = 'LISTED' WHERE lot_id = $1`,
        [scrapLot.lotId],
      );

      // Multi-item BULK lot must count as 1 lot (not 2) when filtering by yardId/bodyId.
      const filteredBulk = await request(app)
        .get(
          `/api/lots?lotType=BULK&lotStatus=AVAILABLE&yardId=${yardA.yardId}&bodyId=${bodyA.bodyId}`,
        )
        .expect(200);

      expect(filteredBulk.body.pagination.totalItems).toBe(1);
      expect(filteredBulk.body.data).toHaveLength(1);
      expect(filteredBulk.body.data[0].lotId).toBe(bulkLot.lotId);
      expect(filteredBulk.body.data[0].items).toHaveLength(2);

      const filteredListed = await request(app)
        .get(`/api/lots?lotStatus=LISTED&yardId=${yardB.yardId}`)
        .expect(200);

      expect(filteredListed.body.pagination.totalItems).toBe(1);
      expect(filteredListed.body.data[0].lotId).toBe(scrapLot.lotId);
    });

    it('returns a single lot by ID and rejects missing or invalid IDs', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();
      const created = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem()],
      });

      const res = await request(app)
        .get(`/api/lots/${created.lotId}`)
        .expect(200);
      expect(res.body).toEqual(created);

      await request(app).get('/api/lots/999999').expect(404);
      await request(app).get('/api/lots/not-an-id').expect(400);
      await request(app).get('/api/lots/9223372036854775808').expect(400);
    });
  });

  describe('Relocating a lot yard (PATCH /api/lots/:lotId)', () => {
    it('updates yardId across all items in an AVAILABLE lot atomically', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const yardA = await createStorageSite({ yardName: 'Yard A' });
      const yardB = await createStorageSite({ yardName: 'Yard B' });

      const lot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId: yardA.yardId,
        items: [
          makeCarItem({ chassisNumber: 'MOVE-1' }),
          makeCarItem({ chassisNumber: 'MOVE-2' }),
        ],
      });

      const res = await request(app)
        .patch(`/api/lots/${lot.lotId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ yardId: yardB.yardId })
        .expect(200);

      expect(res.body.storageSite.yardId).toBe(yardB.yardId);
      expect(res.body.items.every((item) => item.yardId === yardB.yardId)).toBe(
        true,
      );
    });

    it.each(['LISTED', 'SOLD'])(
      'rejects relocating a %s lot with 409',
      async (status) => {
        const seller = await createSeller();
        const auth = await createAuthHeaders(seller.userId);
        const yardA = await createStorageSite();
        const yardB = await createStorageSite();

        const lot = await createLotViaApi(auth, {
          lotType: 'SINGLE',
          yardId: yardA.yardId,
          items: [makeCarItem()],
        });

        await pool.query(`UPDATE lot SET lot_status = $2 WHERE lot_id = $1`, [
          lot.lotId,
          status,
        ]);

        await request(app)
          .patch(`/api/lots/${lot.lotId}`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken)
          .send({ yardId: yardB.yardId })
          .expect(409);
      },
    );

    it('returns 404 when relocating to a nonexistent yardId or nonexistent lotId', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();
      const lot = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem()],
      });

      await request(app)
        .patch(`/api/lots/${lot.lotId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ yardId: '999999' })
        .expect(404);

      await request(app)
        .patch('/api/lots/999999')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ yardId })
        .expect(404);
    });
  });

  describe('Deleting lots (DELETE /api/lots/:lotId)', () => {
    it('hard-deletes a never-listed AVAILABLE lot, its items, and frees its chassis numbers', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const lot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId,
        items: [
          makeCarItem({ chassisNumber: 'REUSABLE-VIN-1' }),
          makeCarItem({ chassisNumber: 'REUSABLE-VIN-2' }),
        ],
      });

      await request(app)
        .delete(`/api/lots/${lot.lotId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(204);

      const dbCounts = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM lot) AS lots,
           (SELECT COUNT(*)::int FROM item) AS items,
           (SELECT COUNT(*)::int FROM car) AS cars`,
      );
      expect(dbCounts.rows[0]).toEqual({ lots: 0, items: 0, cars: 0 });

      // Freed chassis number can now be used in a brand new lot.
      await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem({ chassisNumber: 'REUSABLE-VIN-1' })],
      });
    });

    it.each(['LISTED', 'SOLD'])(
      'rejects deleting a %s lot with 409',
      async (status) => {
        const seller = await createSeller();
        const auth = await createAuthHeaders(seller.userId);
        const { yardId } = await createStorageSite();
        const lot = await createLotViaApi(auth, {
          lotType: 'SINGLE',
          yardId,
          items: [makeCarItem()],
        });

        await pool.query(`UPDATE lot SET lot_status = $2 WHERE lot_id = $1`, [
          lot.lotId,
          status,
        ]);

        await request(app)
          .delete(`/api/lots/${lot.lotId}`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken)
          .expect(409);
      },
    );

    it('blocks deleting an AVAILABLE lot that has historical auction_listing rows with 409', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();
      const lot = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem()],
      });

      await createListing({
        lotId: lot.lotId,
        listingStatus: 'UNSOLD',
      });

      await request(app)
        .delete(`/api/lots/${lot.lotId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(409);
    });
  });

  describe('Adding items to a lot (POST /api/lots/:lotId/items)', () => {
    it('adds a matching CAR to an AVAILABLE BULK lot inheriting the lot yardId', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();
      const { bodyId } = await createGovernmentBody();

      const lot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId,
        items: [
          makeCarItem({ chassisNumber: 'ADD-VIN-1' }),
          makeCarItem({ chassisNumber: 'ADD-VIN-2' }),
        ],
      });

      const res = await request(app)
        .post(`/api/lots/${lot.lotId}/items`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send(makeCarItem({ chassisNumber: 'ADD-VIN-3', bodyId }))
        .expect(201);

      expect(res.body).toMatchObject({
        lotId: lot.lotId,
        yardId,
        bodyId,
        itemType: 'CAR',
        itemStatus: 'IN_YARD',
        chassisNumber: 'ADD-VIN-3',
      });
    });

    it('rejects adding items to a SINGLE lot (409) or mismatched itemType (400)', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const singleLot = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem({ chassisNumber: 'SINGLE-1' })],
      });

      await request(app)
        .post(`/api/lots/${singleLot.lotId}/items`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send(makeCarItem({ chassisNumber: 'SINGLE-2' }))
        .expect(409);

      const bulkLot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId,
        items: [
          makeCarItem({ chassisNumber: 'B-1' }),
          makeCarItem({ chassisNumber: 'B-2' }),
        ],
      });

      await request(app)
        .post(`/api/lots/${bulkLot.lotId}/items`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send(makeScrapItem())
        .expect(400);

      const scrapLot = await createLotViaApi(auth, {
        lotType: 'SCRAP',
        yardId,
        items: [makeScrapItem()],
      });

      await request(app)
        .post(`/api/lots/${scrapLot.lotId}/items`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send(makeCarItem({ chassisNumber: 'WRONG-TYPE-1' }))
        .expect(400);
    });

    it('blocks adding items to a LISTED lot or historically-listed AVAILABLE lot with 409', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const lot = await createLotViaApi(auth, {
        lotType: 'SCRAP',
        yardId,
        items: [makeScrapItem()],
      });

      await createListing({
        lotId: lot.lotId,
        listingStatus: 'UNSOLD',
      });

      await request(app)
        .post(`/api/lots/${lot.lotId}/items`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send(makeScrapItem({ materialType: 'Copper' }))
        .expect(409);
    });
  });

  describe('Editing items (PATCH /api/items/:itemId)', () => {
    it('updates CAR fields and clears nullable fields while parent lot is AVAILABLE', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();
      const body1 = await createGovernmentBody();
      const body2 = await createGovernmentBody();

      const lot = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [
          makeCarItem({
            bodyId: body1.bodyId,
            chassisNumber: 'EDIT-VIN-1',
            engineCc: 1600,
            condition: 'Good',
          }),
        ],
      });
      const itemId = lot.items[0].itemId;

      const updated = await request(app)
        .patch(`/api/items/${itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          description: 'Updated Sedan Description',
          bodyId: body2.bodyId,
          chassisNumber: 'EDIT-VIN-2',
          engineCc: 2000,
          condition: 'Excellent',
        })
        .expect(200);

      expect(updated.body).toMatchObject({
        itemId,
        description: 'Updated Sedan Description',
        bodyId: body2.bodyId,
        chassisNumber: 'EDIT-VIN-2',
        engineCc: 2000,
        condition: 'Excellent',
      });

      const cleared = await request(app)
        .patch(`/api/items/${itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          photoUrl: null,
          bodyId: null,
          engineCc: null,
          condition: '',
        })
        .expect(200);

      expect(cleared.body).toMatchObject({
        itemId,
        photoUrl: null,
        bodyId: null,
        governmentBody: null,
        engineCc: null,
        condition: null,
      });
    });

    it('allows editing an item on a previously-listed AVAILABLE lot (e.g., UNSOLD)', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const lot = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem({ chassisNumber: 'RELIST-VIN-1' })],
      });
      await createListing({
        lotId: lot.lotId,
        listingStatus: 'UNSOLD',
      });

      const res = await request(app)
        .patch(`/api/items/${lot.items[0].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          photoUrl: 'https://cdn.example.eg/cars/better-angle.jpg',
          condition: 'Refreshed inspection',
        })
        .expect(200);

      expect(res.body.photoUrl).toBe(
        'https://cdn.example.eg/cars/better-angle.jpg',
      );
      expect(res.body.condition).toBe('Refreshed inspection');
    });

    it('updates SCRAP fields and rejects cross-subtype fields (400)', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const scrapLot = await createLotViaApi(auth, {
        lotType: 'SCRAP',
        yardId,
        items: [makeScrapItem()],
      });
      const scrapItemId = scrapLot.items[0].itemId;

      const updated = await request(app)
        .patch(`/api/items/${scrapItemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ materialType: 'Copper', estimatedWeight: '875.50' })
        .expect(200);

      expect(updated.body).toMatchObject({
        itemId: scrapItemId,
        materialType: 'Copper',
        estimatedWeight: '875.50',
      });

      await request(app)
        .patch(`/api/items/${scrapItemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ engineCc: 1800 })
        .expect(400);
    });

    it('rejects duplicate chassisNumber on PATCH (409) and edits on LISTED/SOLD lots (409)', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const lot1 = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem({ chassisNumber: 'PATCH-DUP-1' })],
      });
      const lot2 = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem({ chassisNumber: 'PATCH-DUP-2' })],
      });

      await request(app)
        .patch(`/api/items/${lot2.items[0].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ chassisNumber: 'patch-dup-1' })
        .expect(409);

      await pool.query(
        `UPDATE lot SET lot_status = 'LISTED' WHERE lot_id = $1`,
        [lot1.lotId],
      );

      await request(app)
        .patch(`/api/items/${lot1.items[0].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ description: 'Should fail' })
        .expect(409);
    });
  });

  describe('Deleting items (DELETE /api/items/:itemId)', () => {
    it('deletes an item when remaining count satisfies BULK (>= 2) or SCRAP (>= 1)', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const bulkLot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId,
        items: [
          makeCarItem({ chassisNumber: 'DEL-1' }),
          makeCarItem({ chassisNumber: 'DEL-2' }),
          makeCarItem({ chassisNumber: 'DEL-3' }),
        ],
      });

      await request(app)
        .delete(`/api/items/${bulkLot.items[2].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(204);

      // Now only 2 cars remain -> deleting another must fail with 409.
      await request(app)
        .delete(`/api/items/${bulkLot.items[1].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(409);

      const scrapLot = await createLotViaApi(auth, {
        lotType: 'SCRAP',
        yardId,
        items: [makeScrapItem(), makeScrapItem({ materialType: 'Iron' })],
      });

      await request(app)
        .delete(`/api/items/${scrapLot.items[1].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(204);

      // Now only 1 scrap item remains -> deleting it must fail with 409.
      await request(app)
        .delete(`/api/items/${scrapLot.items[0].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(409);
    });

    it('rejects deleting the only item of a SINGLE lot or items of a historically-listed lot (409)', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const singleLot = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem({ chassisNumber: 'SINGLE-DEL-1' })],
      });

      await request(app)
        .delete(`/api/items/${singleLot.items[0].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(409);

      const bulkLot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId,
        items: [
          makeCarItem({ chassisNumber: 'HIST-1' }),
          makeCarItem({ chassisNumber: 'HIST-2' }),
          makeCarItem({ chassisNumber: 'HIST-3' }),
        ],
      });

      await createListing({
        lotId: bulkLot.lotId,
        listingStatus: 'CANCELLED',
      });

      await request(app)
        .delete(`/api/items/${bulkLot.items[2].itemId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(409);
    });
  });

  describe('Concurrency and row-lock serialization', () => {
    it('allows only one of two concurrent POST /api/lots requests with the same chassisNumber', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const responses = await Promise.all([
        request(app)
          .post('/api/lots')
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken)
          .send({
            lotType: 'SINGLE',
            yardId,
            items: [makeCarItem({ chassisNumber: 'RACE-VIN-001' })],
          }),
        request(app)
          .post('/api/lots')
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken)
          .send({
            lotType: 'SINGLE',
            yardId,
            items: [makeCarItem({ chassisNumber: 'race-vin-001' })],
          }),
      ]);

      expect(responses.map((res) => res.status).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);

      const counts = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM lot) AS lots,
           (SELECT COUNT(*)::int FROM car) AS cars`,
      );
      expect(counts.rows[0]).toEqual({ lots: 1, cars: 1 });
    });

    it('serializes concurrent DELETE /api/items calls so a 3-car BULK lot never drops below 2 cars', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const bulkLot = await createLotViaApi(auth, {
        lotType: 'BULK',
        yardId,
        items: [
          makeCarItem({ chassisNumber: 'CONC-1' }),
          makeCarItem({ chassisNumber: 'CONC-2' }),
          makeCarItem({ chassisNumber: 'CONC-3' }),
        ],
      });

      const responses = await Promise.all([
        request(app)
          .delete(`/api/items/${bulkLot.items[1].itemId}`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken),
        request(app)
          .delete(`/api/items/${bulkLot.items[2].itemId}`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken),
      ]);

      expect(responses.map((res) => res.status).sort((a, b) => a - b)).toEqual([
        204, 409,
      ]);

      const remaining = await pool.query(
        'SELECT COUNT(*)::int AS c FROM item WHERE lot_id = $1',
        [bulkLot.lotId],
      );
      expect(remaining.rows[0].c).toBe(2);
    });

    it('serializes concurrent DELETE /api/lots/:lotId against Phase 3 POST /api/sessions/:id/listings', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      const lot = await createLotViaApi(auth, {
        lotType: 'SINGLE',
        yardId,
        items: [makeCarItem({ chassisNumber: 'LOCK-ORDER-VIN-1' })],
      });
      const session = await createSession({
        sellerId: seller.userId,
        sessionStatus: 'DRAFT',
        sessionType: 'SINGLE_VEHICLES',
        depositAmount: '5000.00',
      });

      const [deleteRes, listRes] = await Promise.all([
        request(app)
          .delete(`/api/lots/${lot.lotId}`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken),
        request(app)
          .post(`/api/sessions/${session.sessionId}/listings`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken)
          .send({
            lotId: lot.lotId,
            startingPrice: '100000.00',
            minBidIncrement: '1000.00',
          }),
      ]);

      const validOutcomes = [
        deleteRes.status === 204 && listRes.status === 404,
        deleteRes.status === 409 && listRes.status === 201,
      ];
      expect(validOutcomes.some(Boolean)).toBe(true);

      const dbState = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM lot WHERE lot_id = $1) AS lots,
           (SELECT COUNT(*)::int FROM auction_listing WHERE lot_id = $1) AS listings`,
        [lot.lotId],
      );
      if (deleteRes.status === 204) {
        expect(dbState.rows[0]).toEqual({ lots: 0, listings: 0 });
      } else {
        expect(dbState.rows[0]).toEqual({ lots: 1, listings: 1 });
      }
    });
  });
});
