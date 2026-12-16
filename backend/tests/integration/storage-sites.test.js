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
  createItem,
  createSeller,
  createStorageSite,
} from '../helpers/factories.js';

async function createAuthHeaders(userId) {
  const tokens = await seedSessionForUser(userId);
  return {
    cookie: `${getSessionCookieName('test')}=${tokens.cookieValue}`,
    csrfToken: tokens.csrfToken,
  };
}

describe('Storage Sites API (/api/storage-sites)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('Public reads', () => {
    it('returns consistent empty pagination metadata when no storage sites exist', async () => {
      const res = await request(app).get('/api/storage-sites').expect(200);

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

    it('paginates storage sites in ascending yardId order for public viewers', async () => {
      const first = await createStorageSite({
        yardName: 'Alexandria Customs Yard',
        location: 'Alexandria Port Gate 10',
      });
      const second = await createStorageSite({
        yardName: 'Cairo Airport Yard',
        location: 'Cairo International Airport',
      });
      const third = await createStorageSite({
        yardName: 'Port Said Yard',
        location: 'Port Said West Port',
      });

      const page1 = await request(app)
        .get('/api/storage-sites?page=1&limit=2')
        .expect(200);

      expect(page1.body.data).toEqual([
        {
          yardId: first.yardId,
          yardName: 'Alexandria Customs Yard',
          location: 'Alexandria Port Gate 10',
        },
        {
          yardId: second.yardId,
          yardName: 'Cairo Airport Yard',
          location: 'Cairo International Airport',
        },
      ]);
      expect(page1.body.pagination).toEqual({
        page: 1,
        limit: 2,
        totalItems: 3,
        totalPages: 2,
        hasNextPage: true,
        hasPrevPage: false,
      });

      const page2 = await request(app)
        .get('/api/storage-sites?page=2&limit=2')
        .expect(200);

      expect(page2.body.data).toEqual([
        {
          yardId: third.yardId,
          yardName: 'Port Said Yard',
          location: 'Port Said West Port',
        },
      ]);
      expect(page2.body.pagination).toEqual({
        page: 2,
        limit: 2,
        totalItems: 3,
        totalPages: 2,
        hasNextPage: false,
        hasPrevPage: true,
      });
    });

    it.each(['page=0', 'limit=101', 'unknown=1'])(
      'rejects invalid list query parameter: %s',
      async (query) => {
        await request(app).get(`/api/storage-sites?${query}`).expect(400);
      },
    );

    it('returns a single storage site by yardId publicly', async () => {
      const { yardId } = await createStorageSite({
        yardName: 'Suez Customs Yard',
        location: 'Suez Canal Zone',
      });

      const res = await request(app)
        .get(`/api/storage-sites/${yardId}`)
        .expect(200);

      expect(res.body).toEqual({
        yardId,
        yardName: 'Suez Customs Yard',
        location: 'Suez Canal Zone',
      });
    });

    it('returns 404 for a nonexistent yardId', async () => {
      await request(app).get('/api/storage-sites/999999').expect(404);
    });

    it.each(['abc', '0', '9223372036854775808'])(
      'rejects invalid yardId param: %s',
      async (yardId) => {
        await request(app).get(`/api/storage-sites/${yardId}`).expect(400);
      },
    );
  });

  describe('Admin creation (POST /api/storage-sites)', () => {
    it('allows an admin to create a storage site and trims whitespace', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      const res = await request(app)
        .post('/api/storage-sites')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          yardName: '  Damietta Port Yard  ',
          location: '  Damietta Container Terminal  ',
        })
        .expect(201);

      expect(res.body).toMatchObject({
        yardName: 'Damietta Port Yard',
        location: 'Damietta Container Terminal',
      });
      expect(res.body.yardId).toMatch(/^[1-9]\d*$/);

      const dbRes = await pool.query(
        'SELECT yard_name, location FROM storage_site WHERE yard_id = $1',
        [res.body.yardId],
      );
      expect(dbRes.rows).toEqual([
        {
          yard_name: 'Damietta Port Yard',
          location: 'Damietta Container Terminal',
        },
      ]);
    });

    it('rejects unauthenticated creation with 401', async () => {
      await request(app)
        .post('/api/storage-sites')
        .send({ yardName: 'Yard A', location: 'Cairo' })
        .expect(401);
    });

    it('rejects creation by a seller with 403', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);

      await request(app)
        .post('/api/storage-sites')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ yardName: 'Yard A', location: 'Cairo' })
        .expect(403);
    });

    it('rejects creation by a bidder with 403', async () => {
      const bidder = await createBidder();
      const auth = await createAuthHeaders(bidder.userId);

      await request(app)
        .post('/api/storage-sites')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ yardName: 'Yard A', location: 'Cairo' })
        .expect(403);
    });

    it('rejects creation with missing CSRF token with 403', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      await request(app)
        .post('/api/storage-sites')
        .set('Cookie', auth.cookie)
        .send({ yardName: 'Yard A', location: 'Cairo' })
        .expect(403);
    });

    it.each([
      { yardName: '', location: 'Cairo' },
      { yardName: '   ', location: 'Cairo' },
      { yardName: 'Yard A', location: '' },
      { yardName: 'Yard A', location: 'Cairo', extra: true },
    ])('rejects invalid create payload: %j', async (payload) => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      await request(app)
        .post('/api/storage-sites')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send(payload)
        .expect(400);
    });
  });

  describe('Admin updates (PATCH /api/storage-sites/:yardId)', () => {
    it('allows an admin to update a single field while preserving the other', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { yardId } = await createStorageSite({
        yardName: 'Old Yard',
        location: 'Old Location',
      });

      const res = await request(app)
        .patch(`/api/storage-sites/${yardId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ location: '  New Location  ' })
        .expect(200);

      expect(res.body).toEqual({
        yardId,
        yardName: 'Old Yard',
        location: 'New Location',
      });
    });

    it('allows editing yardName and location even when referenced by an item', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { yardId } = await createStorageSite({
        yardName: 'Typo Yard',
        location: 'Alexandria',
      });
      await createItem({ yardId });

      const res = await request(app)
        .patch(`/api/storage-sites/${yardId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          yardName: 'Corrected Yard',
          location: 'Alexandria Gate 14',
        })
        .expect(200);

      expect(res.body).toEqual({
        yardId,
        yardName: 'Corrected Yard',
        location: 'Alexandria Gate 14',
      });
    });

    it('rejects empty PATCH body with 400', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { yardId } = await createStorageSite();

      await request(app)
        .patch(`/api/storage-sites/${yardId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({})
        .expect(400);
    });

    it('returns 404 when updating a nonexistent storage site', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      await request(app)
        .patch('/api/storage-sites/999999')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ yardName: 'Updated' })
        .expect(404);
    });

    it('rejects updates from a seller with 403', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      await request(app)
        .patch(`/api/storage-sites/${yardId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ yardName: 'Updated' })
        .expect(403);
    });
  });

  describe('Admin deletion (DELETE /api/storage-sites/:yardId)', () => {
    it('deletes an unreferenced storage site and returns 204', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { yardId } = await createStorageSite();

      await request(app)
        .delete(`/api/storage-sites/${yardId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(204);

      const dbRes = await pool.query(
        'SELECT yard_id FROM storage_site WHERE yard_id = $1',
        [yardId],
      );
      expect(dbRes.rows).toHaveLength(0);
    });

    it('blocks deleting a storage site referenced by an item with 409', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { yardId } = await createStorageSite();
      await createItem({ yardId });

      await request(app)
        .delete(`/api/storage-sites/${yardId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(409);

      const dbRes = await pool.query(
        'SELECT yard_id FROM storage_site WHERE yard_id = $1',
        [yardId],
      );
      expect(dbRes.rows).toHaveLength(1);
    });

    it('returns 404 when deleting a nonexistent storage site', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      await request(app)
        .delete('/api/storage-sites/999999')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(404);
    });

    it('serializes concurrent DELETE requests on the same storage site', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { yardId } = await createStorageSite();

      const responses = await Promise.all([
        request(app)
          .delete(`/api/storage-sites/${yardId}`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken),
        request(app)
          .delete(`/api/storage-sites/${yardId}`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken),
      ]);

      expect(responses.map((res) => res.status).sort((a, b) => a - b)).toEqual([
        204, 404,
      ]);
    });

    it('rejects deletion without CSRF token with 403', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { yardId } = await createStorageSite();

      await request(app)
        .delete(`/api/storage-sites/${yardId}`)
        .set('Cookie', auth.cookie)
        .expect(403);
    });

    it('rejects deletion by a seller with 403', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { yardId } = await createStorageSite();

      await request(app)
        .delete(`/api/storage-sites/${yardId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(403);
    });
  });
});
