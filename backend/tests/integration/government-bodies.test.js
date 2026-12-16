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
  createItem,
  createSeller,
} from '../helpers/factories.js';

async function createAuthHeaders(userId) {
  const tokens = await seedSessionForUser(userId);
  return {
    cookie: `${getSessionCookieName('test')}=${tokens.cookieValue}`,
    csrfToken: tokens.csrfToken,
  };
}

describe('Government Bodies API (/api/government-bodies)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('Public reads', () => {
    it('returns consistent empty pagination metadata when no government bodies exist', async () => {
      const res = await request(app).get('/api/government-bodies').expect(200);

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

    it('paginates government bodies in ascending bodyId order for public viewers', async () => {
      const first = await createGovernmentBody({
        bodyName: 'Ministry of Finance',
        contactInformation: 'finance@gov.eg',
      });
      const second = await createGovernmentBody({
        bodyName: 'Egyptian Customs Authority',
        contactInformation: null,
      });
      const third = await createGovernmentBody({
        bodyName: 'Ministry of Transport',
        contactInformation: '+20 2 2261 0000',
      });

      const page1 = await request(app)
        .get('/api/government-bodies?page=1&limit=2')
        .expect(200);

      expect(page1.body.data).toEqual([
        {
          bodyId: first.bodyId,
          bodyName: 'Ministry of Finance',
          contactInformation: 'finance@gov.eg',
        },
        {
          bodyId: second.bodyId,
          bodyName: 'Egyptian Customs Authority',
          contactInformation: null,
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
        .get('/api/government-bodies?page=2&limit=2')
        .expect(200);

      expect(page2.body.data).toEqual([
        {
          bodyId: third.bodyId,
          bodyName: 'Ministry of Transport',
          contactInformation: '+20 2 2261 0000',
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
        await request(app).get(`/api/government-bodies?${query}`).expect(400);
      },
    );

    it('returns a single government body by bodyId publicly', async () => {
      const { bodyId } = await createGovernmentBody({
        bodyName: 'Ministry of Health',
        contactInformation: 'health@gov.eg',
      });

      const res = await request(app)
        .get(`/api/government-bodies/${bodyId}`)
        .expect(200);

      expect(res.body).toEqual({
        bodyId,
        bodyName: 'Ministry of Health',
        contactInformation: 'health@gov.eg',
      });
    });

    it('returns 404 for a nonexistent bodyId', async () => {
      await request(app).get('/api/government-bodies/999999').expect(404);
    });

    it.each(['abc', '0', '9223372036854775808'])(
      'rejects invalid bodyId param: %s',
      async (bodyId) => {
        await request(app).get(`/api/government-bodies/${bodyId}`).expect(400);
      },
    );
  });

  describe('Admin creation (POST /api/government-bodies)', () => {
    it('allows an admin to create a government body with contact information', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      const res = await request(app)
        .post('/api/government-bodies')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          bodyName: '  General Authority for Governmental Services  ',
          contactInformation: '  +20 2 2390 1234  ',
        })
        .expect(201);

      expect(res.body).toMatchObject({
        bodyName: 'General Authority for Governmental Services',
        contactInformation: '+20 2 2390 1234',
      });
      expect(res.body.bodyId).toMatch(/^[1-9]\d*$/);

      const dbRes = await pool.query(
        'SELECT body_name, contact_information FROM government_body WHERE body_id = $1',
        [res.body.bodyId],
      );
      expect(dbRes.rows).toEqual([
        {
          body_name: 'General Authority for Governmental Services',
          contact_information: '+20 2 2390 1234',
        },
      ]);
    });

    it.each([
      { bodyName: 'Ministry of Agriculture' },
      { bodyName: 'Ministry of Agriculture', contactInformation: null },
      { bodyName: 'Ministry of Agriculture', contactInformation: '   ' },
    ])(
      'normalizes optional contactInformation to null on create: %j',
      async (payload) => {
        const admin = await createAdmin();
        const auth = await createAuthHeaders(admin.userId);

        const res = await request(app)
          .post('/api/government-bodies')
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken)
          .send(payload)
          .expect(201);

        expect(res.body.contactInformation).toBeNull();
      },
    );

    it('rejects unauthenticated creation with 401', async () => {
      await request(app)
        .post('/api/government-bodies')
        .send({ bodyName: 'Ministry of Finance' })
        .expect(401);
    });

    it('rejects creation by a seller with 403', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);

      await request(app)
        .post('/api/government-bodies')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ bodyName: 'Ministry of Finance' })
        .expect(403);
    });

    it('rejects creation by a bidder with 403', async () => {
      const bidder = await createBidder();
      const auth = await createAuthHeaders(bidder.userId);

      await request(app)
        .post('/api/government-bodies')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ bodyName: 'Ministry of Finance' })
        .expect(403);
    });

    it('rejects creation with missing CSRF token with 403', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      await request(app)
        .post('/api/government-bodies')
        .set('Cookie', auth.cookie)
        .send({ bodyName: 'Ministry of Finance' })
        .expect(403);
    });

    it.each([
      { bodyName: '' },
      { bodyName: '   ' },
      { contactInformation: 'only-contact@gov.eg' },
      { bodyName: 'Ministry', extra: true },
    ])('rejects invalid create payload: %j', async (payload) => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      await request(app)
        .post('/api/government-bodies')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send(payload)
        .expect(400);
    });
  });

  describe('Admin updates (PATCH /api/government-bodies/:bodyId)', () => {
    it('preserves contactInformation when omitted from PATCH', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { bodyId } = await createGovernmentBody({
        bodyName: 'Old Ministry',
        contactInformation: 'old@gov.eg',
      });

      const res = await request(app)
        .patch(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ bodyName: '  Renamed Ministry  ' })
        .expect(200);

      expect(res.body).toEqual({
        bodyId,
        bodyName: 'Renamed Ministry',
        contactInformation: 'old@gov.eg',
      });
    });

    it('clears contactInformation when explicitly set to null or blank string', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { bodyId } = await createGovernmentBody({
        bodyName: 'Ministry of Justice',
        contactInformation: 'justice@gov.eg',
      });

      const clearedNull = await request(app)
        .patch(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ contactInformation: null })
        .expect(200);

      expect(clearedNull.body).toEqual({
        bodyId,
        bodyName: 'Ministry of Justice',
        contactInformation: null,
      });

      await request(app)
        .patch(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ contactInformation: 'new@gov.eg' })
        .expect(200);

      const clearedBlank = await request(app)
        .patch(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ contactInformation: '   ' })
        .expect(200);

      expect(clearedBlank.body.contactInformation).toBeNull();
    });

    it('allows editing bodyName and contactInformation even when referenced by an item', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { bodyId } = await createGovernmentBody({
        bodyName: 'Typo Ministry',
        contactInformation: 'old@gov.eg',
      });
      await createItem({ bodyId });

      const res = await request(app)
        .patch(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({
          bodyName: 'Corrected Ministry',
          contactInformation: 'updated@gov.eg',
        })
        .expect(200);

      expect(res.body).toEqual({
        bodyId,
        bodyName: 'Corrected Ministry',
        contactInformation: 'updated@gov.eg',
      });
    });

    it('rejects empty PATCH body with 400', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { bodyId } = await createGovernmentBody();

      await request(app)
        .patch(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({})
        .expect(400);
    });

    it('returns 404 when updating a nonexistent government body', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      await request(app)
        .patch('/api/government-bodies/999999')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ bodyName: 'Updated' })
        .expect(404);
    });

    it('rejects updates by a seller with 403', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { bodyId } = await createGovernmentBody();

      await request(app)
        .patch(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .send({ bodyName: 'Updated' })
        .expect(403);
    });
  });

  describe('Admin deletion (DELETE /api/government-bodies/:bodyId)', () => {
    it('deletes an unreferenced government body and returns 204', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { bodyId } = await createGovernmentBody();

      await request(app)
        .delete(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(204);

      const dbRes = await pool.query(
        'SELECT body_id FROM government_body WHERE body_id = $1',
        [bodyId],
      );
      expect(dbRes.rows).toHaveLength(0);
    });

    it('blocks deleting a government body referenced by an item with 409', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { bodyId } = await createGovernmentBody();
      await createItem({ bodyId });

      await request(app)
        .delete(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(409);

      const dbRes = await pool.query(
        'SELECT body_id FROM government_body WHERE body_id = $1',
        [bodyId],
      );
      expect(dbRes.rows).toHaveLength(1);
    });

    it('returns 404 when deleting a nonexistent government body', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);

      await request(app)
        .delete('/api/government-bodies/999999')
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(404);
    });

    it('serializes concurrent DELETE requests on the same government body', async () => {
      const admin = await createAdmin();
      const auth = await createAuthHeaders(admin.userId);
      const { bodyId } = await createGovernmentBody();

      const responses = await Promise.all([
        request(app)
          .delete(`/api/government-bodies/${bodyId}`)
          .set('Cookie', auth.cookie)
          .set('X-CSRF-Token', auth.csrfToken),
        request(app)
          .delete(`/api/government-bodies/${bodyId}`)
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
      const { bodyId } = await createGovernmentBody();

      await request(app)
        .delete(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .expect(403);
    });

    it('rejects deletion by a seller with 403', async () => {
      const seller = await createSeller();
      const auth = await createAuthHeaders(seller.userId);
      const { bodyId } = await createGovernmentBody();

      await request(app)
        .delete(`/api/government-bodies/${bodyId}`)
        .set('Cookie', auth.cookie)
        .set('X-CSRF-Token', auth.csrfToken)
        .expect(403);
    });
  });
});
