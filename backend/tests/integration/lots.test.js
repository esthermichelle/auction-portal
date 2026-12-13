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
  createStorageSite,
} from '../helpers/factories.js';

async function createGovernmentBodyHelper() {
  const { rows } = await pool.query(
    `INSERT INTO government_body (body_name, contact_information)
     VALUES ($1, $2)
     RETURNING body_id`,
    ['Ministry of Finance', 'finance@example.test'],
  );
  return { bodyId: rows[0].body_id };
}

function tokenFor(user) {
  return jwt.sign({ user_id: user.userId, role: user.userRole }, env.jwtSecret);
}

async function seededActors() {
  const admin = await createAdmin();
  const seller = await createSeller();
  const bidder = await createBidder();
  const { yardId } = await createStorageSite();
  const { bodyId } = await createGovernmentBodyHelper();
  return { admin, seller, bidder, yardId, bodyId };
}

function carItem(yardId, bodyId, chassis) {
  return {
    item_type: 'CAR',
    description: 'Toyota Corolla 2020',
    photo_url: 'https://example.com/car.jpg',
    yard_id: yardId,
    body_id: bodyId,
    car: { chassis_number: chassis, engine_cc: 1600, condition: 'Used' },
  };
}

describe('lots and items (#56)', () => {
  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('creates a car lot with its items atomically and returns the detail', async () => {
    const { seller, yardId, bodyId } = await seededActors();

    const res = await request(app)
      .post('/api/lots')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .send({ lot_type: 'SINGLE', items: [carItem(yardId, bodyId, 'CH-001')] });

    expect(res.status).toBe(201);
    expect(res.body.lot.lot_type).toBe('SINGLE');
    expect(res.body.lot.lot_status).toBe('AVAILABLE');
    expect(res.body.lot.items).toHaveLength(1);
    expect(res.body.lot.items[0].car.chassis_number).toBe('CH-001');
    expect(res.body.lot.items[0].scrap).toBeNull();

    // Inferred item_type (no item_type field, only the car object) also works.
    const inferred = await request(app)
      .post('/api/lots')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .send({
        lot_type: 'BULK',
        items: [
          {
            description: 'Kia Rio',
            yard_id: yardId,
            body_id: bodyId,
            car: { chassis_number: 'CH-002' },
          },
        ],
      });
    expect(inferred.status).toBe(201);
    expect(inferred.body.lot.items[0].item_type).toBe('CAR');
  });

  it('creates a scrap lot', async () => {
    const { seller, yardId } = await seededActors();

    const res = await request(app)
      .post('/api/lots')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .send({
        lot_type: 'SCRAP',
        items: [
          {
            item_type: 'SCRAP',
            description: 'Steel scrap bundle',
            yard_id: yardId,
            scrap: { material_type: 'STEEL', estimated_weight: 1200 },
          },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.lot.items[0].scrap.material_type).toBe('STEEL');
    expect(res.body.lot.items[0].car).toBeNull();
  });

  it('requires authentication and a seller/admin role for creation', async () => {
    const { seller, bidder, yardId, bodyId } = await seededActors();
    const payload = {
      lot_type: 'SINGLE',
      items: [carItem(yardId, bodyId, 'CH-401')],
    };

    const anonymous = await request(app).post('/api/lots').send(payload);
    expect(anonymous.status).toBe(401);

    const asBidder = await request(app)
      .post('/api/lots')
      .set('Authorization', `Bearer ${tokenFor(bidder)}`)
      .send(payload);
    expect(asBidder.status).toBe(403);

    const asSeller = await request(app)
      .post('/api/lots')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .send(payload);
    expect(asSeller.status).toBe(201);
  });

  it('rejects invalid lots: empty items, mixed types, missing subtype fields', async () => {
    const { seller, yardId, bodyId } = await seededActors();
    const auth = `Bearer ${tokenFor(seller)}`;

    const empty = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({ lot_type: 'SINGLE', items: [] });
    expect(empty.status).toBe(400);

    const mixed = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({
        lot_type: 'SINGLE',
        items: [
          {
            item_type: 'SCRAP',
            description: 'Scrap in a car lot',
            yard_id: yardId,
            scrap: { material_type: 'STEEL', estimated_weight: 10 },
          },
        ],
      });
    expect(mixed.status).toBe(400);
    expect(JSON.stringify(mixed.body)).toContain('does not match lot_type');

    const noChassis = carItem(yardId, bodyId, 'CH-400');
    delete noChassis.car.chassis_number;
    const missingChassis = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({ lot_type: 'SINGLE', items: [noChassis] });
    expect(missingChassis.status).toBe(400);

    const noBody = carItem(yardId, bodyId, 'CH-401');
    delete noBody.body_id;
    const missingBody = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({ lot_type: 'SINGLE', items: [noBody] });
    expect(missingBody.status).toBe(400);
  });

  it('returns 409 for a duplicate chassis_number and 400 for an unknown yard', async () => {
    const { seller, yardId, bodyId } = await seededActors();
    const auth = `Bearer ${tokenFor(seller)}`;

    const first = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({ lot_type: 'SINGLE', items: [carItem(yardId, bodyId, 'CH-DUP')] });
    expect(first.status).toBe(201);

    const duplicate = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({ lot_type: 'SINGLE', items: [carItem(yardId, bodyId, 'CH-DUP')] });
    expect(duplicate.status).toBe(409);

    const badYard = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({ lot_type: 'SINGLE', items: [carItem(999999, bodyId, 'CH-404')] });
    expect(badYard.status).toBe(400);
  });

  it('serialises concurrent creations with the same chassis_number', async () => {
    const { seller, yardId, bodyId } = await seededActors();
    const auth = `Bearer ${tokenFor(seller)}`;
    const payload = {
      lot_type: 'SINGLE',
      items: [carItem(yardId, bodyId, 'CH-RACE')],
    };

    const [first, second] = await Promise.all([
      request(app).post('/api/lots').set('Authorization', auth).send(payload),
      request(app).post('/api/lots').set('Authorization', auth).send(payload),
    ]);

    const statuses = [first.status, second.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS count FROM car WHERE chassis_number = $1`,
      ['CH-RACE'],
    );
    expect(rows[0].count).toBe(1);
  });

  it('lists lots with an optional status filter and reads one lot in detail', async () => {
    const { seller, bidder, yardId, bodyId } = await seededActors();

    const created = await request(app)
      .post('/api/lots')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .send({
        lot_type: 'SINGLE',
        items: [carItem(yardId, bodyId, 'CH-LIST')],
      });
    expect(created.status).toBe(201);
    const lotId = created.body.lot.lot_id;

    const asBidder = `Bearer ${tokenFor(bidder)}`;
    const list = await request(app)
      .get('/api/lots')
      .set('Authorization', asBidder);
    expect(list.status).toBe(200);
    expect(list.body.lots).toHaveLength(1);
    expect(list.body.lots[0].item_count).toBe(1);

    const filtered = await request(app)
      .get('/api/lots?status=available')
      .set('Authorization', asBidder);
    expect(filtered.status).toBe(200);
    expect(filtered.body.lots).toHaveLength(1);

    const badFilter = await request(app)
      .get('/api/lots?status=nope')
      .set('Authorization', asBidder);
    expect(badFilter.status).toBe(400);

    const detail = await request(app)
      .get(`/api/lots/${lotId}`)
      .set('Authorization', asBidder);
    expect(detail.status).toBe(200);
    expect(detail.body.lot.items[0].car.chassis_number).toBe('CH-LIST');

    const missing = await request(app)
      .get('/api/lots/999999')
      .set('Authorization', asBidder);
    expect(missing.status).toBe(404);

    // Ids are BIGINT: beyond int4 but within the safe-integer range the
    // id is simply not found (404), not a validation error.
    const bigButValid = await request(app)
      .get('/api/lots/99999999999')
      .set('Authorization', asBidder);
    expect(bigButValid.status).toBe(404);

    // Above Number.MAX_SAFE_INTEGER a JS number cannot represent the id
    // exactly, so validation rejects it with 400.
    const overflow = await request(app)
      .get('/api/lots/9007199254740992')
      .set('Authorization', asBidder);
    expect(overflow.status).toBe(400);
  });

  it('updates only description/photo_url on an item', async () => {
    const { seller, yardId, bodyId } = await seededActors();
    const auth = `Bearer ${tokenFor(seller)}`;

    const created = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({
        lot_type: 'SINGLE',
        items: [carItem(yardId, bodyId, 'CH-PATCH')],
      });
    const itemId = created.body.lot.items[0].item_id;

    const updated = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', auth)
      .send({
        description: 'Updated description',
        photo_url: 'https://example.com/new.jpg',
      });
    expect(updated.status).toBe(200);
    expect(updated.body.item.description).toBe('Updated description');

    const forbidden = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', auth)
      .send({ lot_status: 'SOLD' });
    expect(forbidden.status).toBe(400);

    // Mixed body (allowed + unknown field) is rejected as a whole and
    // nothing is written to the database.
    const mixed = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', auth)
      .send({ description: 'Should not be saved', item_status: 'SOLD' });
    expect(mixed.status).toBe(400);
    const { rows: afterMixed } = await pool.query(
      `SELECT description FROM item WHERE item_id = $1`,
      [itemId],
    );
    expect(afterMixed[0].description).toBe('Updated description');

    const unknownOnly = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', auth)
      .send({ item_status: 'SOLD' });
    expect(unknownOnly.status).toBe(400);

    const emptyBody = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', auth)
      .send({});
    expect(emptyBody.status).toBe(400);

    const bidderPatch = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', `Bearer ${tokenFor(await createBidder())}`)
      .send({ description: 'Nope' });
    expect(bidderPatch.status).toBe(403);

    const missing = await request(app)
      .patch('/api/items/999999')
      .set('Authorization', auth)
      .send({ description: 'Ghost' });
    expect(missing.status).toBe(404);
  });

  it('does not expose a withdraw endpoint (no WITHDRAWN lot_status yet)', async () => {
    const { seller, yardId, bodyId } = await seededActors();
    const auth = `Bearer ${tokenFor(seller)}`;

    const created = await request(app)
      .post('/api/lots')
      .set('Authorization', auth)
      .send({ lot_type: 'SINGLE', items: [carItem(yardId, bodyId, 'CH-WD')] });
    const lotId = created.body.lot.lot_id;

    const withdraw = await request(app)
      .post(`/api/lots/${lotId}/withdraw`)
      .set('Authorization', auth)
      .send({});
    expect(withdraw.status).toBe(404);
  });

  it('serves reference data: readable by authenticated users, writable by admins', async () => {
    const { admin, seller, bidder } = await seededActors();

    const sites = await request(app)
      .get('/api/storage-sites')
      .set('Authorization', `Bearer ${tokenFor(bidder)}`);
    expect(sites.status).toBe(200);
    expect(sites.body.storage_sites.length).toBeGreaterThan(0);

    const createdSite = await request(app)
      .post('/api/storage-sites')
      .set('Authorization', `Bearer ${tokenFor(admin)}`)
      .send({ yard_name: 'New Yard', location: 'Suez' });
    expect(createdSite.status).toBe(201);

    const sellerCreate = await request(app)
      .post('/api/storage-sites')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .send({ yard_name: 'Nope', location: 'Nowhere' });
    expect(sellerCreate.status).toBe(403);

    const bodies = await request(app)
      .get('/api/government-bodies')
      .set('Authorization', `Bearer ${tokenFor(bidder)}`);
    expect(bodies.status).toBe(200);
    expect(bodies.body.government_bodies.length).toBeGreaterThan(0);

    const createdBody = await request(app)
      .post('/api/government-bodies')
      .set('Authorization', `Bearer ${tokenFor(admin)}`)
      .send({
        body_name: 'Customs Authority',
        contact_information: 'customs@example.test',
      });
    expect(createdBody.status).toBe(201);
  });
});
