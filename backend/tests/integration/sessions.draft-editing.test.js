import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';
import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
} from '../helpers/factories.js';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

async function createAuth(userId) {
  const tokens = generateSessionTokens();

  await createAuthSession({
    sessionId: tokens.sessionId,
    secretHash: tokens.secretHash,
    csrfToken: tokens.csrfToken,
    userId,
    absoluteTimeoutHours: 8,
  });

  return {
    cookie: `${getSessionCookieName('test')}=${tokens.cookieValue}`,
    csrfToken: tokens.csrfToken,
  };
}

function withAuth(reqBuilder, auth) {
  return reqBuilder
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken);
}

function validSessionData(overrides = {}) {
  return {
    startTime: new Date(Date.now() + 3600000).toISOString(),
    endTime: new Date(Date.now() + 86400000).toISOString(),
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    ...overrides,
  };
}

async function createDraftSession(auth, overrides = {}) {
  const res = await withAuth(request(app).post('/api/sessions'), auth)
    .send(validSessionData(overrides))
    .expect(201);
  return res.body;
}

async function createTestLot(lotType = 'SINGLE', lotStatus = 'AVAILABLE') {
  const { rows } = await pool.query(
    `INSERT INTO lot (lot_type, lot_status)
     VALUES ($1, $2)
     RETURNING lot_id`,
    [lotType, lotStatus],
  );
  return rows[0].lot_id;
}

async function addDraftListing(sessionId, auth, lotId, overrides = {}) {
  const res = await withAuth(
    request(app).post(`/api/sessions/${sessionId}/listings`),
    auth,
  )
    .send({
      lotId: String(lotId),
      startingPrice: '100000.00',
      minBidIncrement: '1000.00',
      ...overrides,
    })
    .expect(201);
  return res.body;
}

async function getLotStatus(lotId) {
  const { rows } = await pool.query(
    'SELECT lot_status FROM lot WHERE lot_id = $1',
    [lotId],
  );
  return rows[0]?.lot_status ?? null;
}

describe('PATCH /api/sessions/:id (Seller DRAFT session editing)', () => {
  let seller;
  let auth;
  let session;

  beforeEach(async () => {
    seller = await createSeller();
    auth = await createAuth(seller.userId);
    session = await createDraftSession(auth);
  });

  it('updates startTime, endTime, depositAmount, and sessionType on an empty draft', async () => {
    const newStartTime = new Date(Date.now() + 7200000).toISOString();
    const newEndTime = new Date(Date.now() + 172800000).toISOString();

    const res = await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({
        startTime: newStartTime,
        endTime: newEndTime,
        depositAmount: '7500.50',
        sessionType: 'BULK_AND_SCRAP',
      })
      .expect(200);

    expect(res.body).toMatchObject({
      sessionId: session.sessionId,
      sellerId: seller.userId,
      sessionStatus: 'DRAFT',
      depositAmount: '7500.50',
      sessionType: 'BULK_AND_SCRAP',
    });
    expect(new Date(res.body.startTime).toISOString()).toBe(newStartTime);
    expect(new Date(res.body.endTime).toISOString()).toBe(newEndTime);

    const { rows } = await pool.query(
      'SELECT deposit_amount, session_type FROM auction_session WHERE session_id = $1',
      [session.sessionId],
    );
    expect(rows[0]).toEqual({
      deposit_amount: '7500.50',
      session_type: 'BULK_AND_SCRAP',
    });
  });

  it('allows partial updates and raising depositAmount strictly below all existing listing starting prices', async () => {
    const lotId = await createTestLot('SINGLE');
    await addDraftListing(session.sessionId, auth, lotId, {
      startingPrice: '10000.00',
    });

    const res = await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ depositAmount: '9999.99', sessionType: 'SINGLE_VEHICLES' })
      .expect(200);

    expect(res.body.depositAmount).toBe('9999.99');
    expect(res.body.sessionType).toBe('SINGLE_VEHICLES');
  });

  it.each(['10000.00', '10000.01'])(
    'rejects depositAmount %s when >= an existing listing startingPrice (409)',
    async (depositAmount) => {
      const lot1 = await createTestLot('SINGLE');
      const lot2 = await createTestLot('SINGLE');
      await addDraftListing(session.sessionId, auth, lot1, {
        startingPrice: '10000.00',
      });
      await addDraftListing(session.sessionId, auth, lot2, {
        startingPrice: '25000.00',
      });

      await withAuth(
        request(app).patch(`/api/sessions/${session.sessionId}`),
        auth,
      )
        .send({ depositAmount })
        .expect(409);

      const { rows } = await pool.query(
        'SELECT deposit_amount FROM auction_session WHERE session_id = $1',
        [session.sessionId],
      );
      expect(rows[0].deposit_amount).toBe('5000.00');
    },
  );

  it('rejects changing sessionType when listings already exist (409)', async () => {
    const lotId = await createTestLot('SINGLE');
    await addDraftListing(session.sessionId, auth, lotId);

    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ sessionType: 'BULK_AND_SCRAP' })
      .expect(409);

    const { rows } = await pool.query(
      'SELECT session_type FROM auction_session WHERE session_id = $1',
      [session.sessionId],
    );
    expect(rows[0].session_type).toBe('SINGLE_VEHICLES');
  });

  it('allows changing sessionType after all listings are removed', async () => {
    const lotId = await createTestLot('SINGLE');
    const listing = await addDraftListing(session.sessionId, auth, lotId);

    await withAuth(
      request(app).delete(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    ).expect(204);

    const res = await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ sessionType: 'BULK_AND_SCRAP' })
      .expect(200);

    expect(res.body.sessionType).toBe('BULK_AND_SCRAP');
  });

  it('rejects empty body, unknown fields, and invalid time ranges (400)', async () => {
    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({})
      .expect(400);

    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ sessionStatus: 'SCHEDULED' })
      .expect(400);

    // endTime <= existing startTime
    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ endTime: session.startTime })
      .expect(400);

    // startTime >= existing endTime
    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ startTime: session.endTime })
      .expect(400);

    // startTime in the past on PostgreSQL clock
    const {
      rows: [past],
    } = await pool.query("SELECT NOW() - INTERVAL '1 hour' AS ts");
    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ startTime: past.ts.toISOString() })
      .expect(400);
  });

  it('allows updating depositAmount on a draft whose old startTime already passed', async () => {
    await pool.query(
      `UPDATE auction_session
       SET start_time = NOW() - INTERVAL '2 hours',
           end_time = NOW() + INTERVAL '2 hours'
       WHERE session_id = $1`,
      [session.sessionId],
    );

    const res = await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ depositAmount: '2500.00' })
      .expect(200);

    expect(res.body.depositAmount).toBe('2500.00');
  });

  it.each([
    'PENDING_APPROVAL',
    'SCHEDULED',
    'LIVE',
    'SUSPENDED',
    'CLOSED',
    'CANCELLED',
  ])('rejects editing a %s session (409)', async (status) => {
    await pool.query(
      'UPDATE auction_session SET session_status = $2 WHERE session_id = $1',
      [session.sessionId, status],
    );

    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      auth,
    )
      .send({ depositAmount: '4000.00' })
      .expect(409);
  });

  it('enforces auth, CSRF, role, ownership, and 404', async () => {
    const otherSeller = await createSeller();
    const otherSellerAuth = await createAuth(otherSeller.userId);
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);
    const bidder = await createBidder();
    const bidderAuth = await createAuth(bidder.userId);

    await request(app)
      .patch(`/api/sessions/${session.sessionId}`)
      .send({ depositAmount: '4000.00' })
      .expect(401);

    await request(app)
      .patch(`/api/sessions/${session.sessionId}`)
      .set('Cookie', auth.cookie)
      .send({ depositAmount: '4000.00' })
      .expect(403);

    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      otherSellerAuth,
    )
      .send({ depositAmount: '4000.00' })
      .expect(403);

    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      adminAuth,
    )
      .send({ depositAmount: '4000.00' })
      .expect(403);

    await withAuth(
      request(app).patch(`/api/sessions/${session.sessionId}`),
      bidderAuth,
    )
      .send({ depositAmount: '4000.00' })
      .expect(403);

    await withAuth(request(app).patch('/api/sessions/999999'), auth)
      .send({ depositAmount: '4000.00' })
      .expect(404);
  });

  it('serializes concurrent deposit raise vs listing add so starting_price > deposit_amount holds', async () => {
    const lotId = await createTestLot('SINGLE');

    const [patchRes, addRes] = await Promise.all([
      withAuth(
        request(app).patch(`/api/sessions/${session.sessionId}`),
        auth,
      ).send({ depositAmount: '20000.00' }),
      withAuth(
        request(app).post(`/api/sessions/${session.sessionId}/listings`),
        auth,
      ).send({
        lotId: String(lotId),
        startingPrice: '15000.00',
        minBidIncrement: '500.00',
      }),
    ]);

    // Exactly one of the two conflicting mutations may succeed.
    const validOutcome =
      (patchRes.status === 200 && addRes.status === 400) ||
      (patchRes.status === 409 && addRes.status === 201);
    expect(validOutcome).toBe(true);

    const { rows } = await pool.query(
      `SELECT al.starting_price, s.deposit_amount
       FROM auction_listing al
       JOIN auction_session s ON s.session_id = al.session_id
       WHERE s.session_id = $1`,
      [session.sessionId],
    );
    for (const row of rows) {
      expect(Number(row.starting_price)).toBeGreaterThan(
        Number(row.deposit_amount),
      );
    }
  });
});

describe('DELETE /api/sessions/:id (Seller DRAFT session hard-delete)', () => {
  let seller;
  let auth;
  let session;

  beforeEach(async () => {
    seller = await createSeller();
    auth = await createAuth(seller.userId);
    session = await createDraftSession(auth);
  });

  it('hard-deletes a never-submitted draft session + its listings and frees lots to AVAILABLE', async () => {
    const lot1 = await createTestLot('SINGLE');
    const lot2 = await createTestLot('SINGLE');
    await addDraftListing(session.sessionId, auth, lot1);
    await addDraftListing(session.sessionId, auth, lot2);

    expect(await getLotStatus(lot1)).toBe('LISTED');
    expect(await getLotStatus(lot2)).toBe('LISTED');

    await withAuth(
      request(app).delete(`/api/sessions/${session.sessionId}`),
      auth,
    ).expect(204);

    const sessionRows = await pool.query(
      'SELECT 1 FROM auction_session WHERE session_id = $1',
      [session.sessionId],
    );
    expect(sessionRows.rows).toHaveLength(0);

    const listingRows = await pool.query(
      'SELECT 1 FROM auction_listing WHERE session_id = $1',
      [session.sessionId],
    );
    expect(listingRows.rows).toHaveLength(0);

    expect(await getLotStatus(lot1)).toBe('AVAILABLE');
    expect(await getLotStatus(lot2)).toBe('AVAILABLE');

    // Freed lot can be added to a new session immediately.
    const nextSession = await createDraftSession(auth);
    await addDraftListing(nextSession.sessionId, auth, lot1);
    expect(await getLotStatus(lot1)).toBe('LISTED');
  });

  it('hard-deletes an empty draft session with no listings', async () => {
    await withAuth(
      request(app).delete(`/api/sessions/${session.sessionId}`),
      auth,
    ).expect(204);

    const { rows } = await pool.query(
      'SELECT 1 FROM auction_session WHERE session_id = $1',
      [session.sessionId],
    );
    expect(rows).toHaveLength(0);
  });

  it('rejects deleting a DRAFT session that already has session_log history (409)', async () => {
    const admin = await createAdmin();
    const lotId = await createTestLot('SINGLE');
    await addDraftListing(session.sessionId, auth, lotId);

    const auditRes = await pool.query(
      `INSERT INTO audit_log (log_type, actor_type, action_type, action_description, admin_id)
       VALUES ('SESSION', 'ADMIN', 'RETURN_SESSION_TO_DRAFT', 'Fix pricing', $1)
       RETURNING log_id`,
      [admin.userId],
    );
    await pool.query(
      `INSERT INTO session_log (log_id, log_type, previous_session_status, new_session_status, session_id)
       VALUES ($1, 'SESSION', 'PENDING_APPROVAL', 'DRAFT', $2)`,
      [auditRes.rows[0].log_id, session.sessionId],
    );

    await withAuth(
      request(app).delete(`/api/sessions/${session.sessionId}`),
      auth,
    ).expect(409);

    const sessionRows = await pool.query(
      'SELECT session_status FROM auction_session WHERE session_id = $1',
      [session.sessionId],
    );
    expect(sessionRows.rows).toHaveLength(1);
    expect(await getLotStatus(lotId)).toBe('LISTED');
  });

  it.each(['PENDING_APPROVAL', 'SCHEDULED', 'LIVE', 'SUSPENDED', 'CLOSED', 'CANCELLED'])(
    'rejects deleting a %s session (409)',
    async (status) => {
      await pool.query(
        'UPDATE auction_session SET session_status = $2 WHERE session_id = $1',
        [session.sessionId, status],
      );

      await withAuth(
        request(app).delete(`/api/sessions/${session.sessionId}`),
        auth,
      ).expect(409);
    },
  );

  it('enforces auth, CSRF, role, ownership, and 404', async () => {
    const otherSeller = await createSeller();
    const otherSellerAuth = await createAuth(otherSeller.userId);
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);

    await request(app).delete(`/api/sessions/${session.sessionId}`).expect(401);

    await request(app)
      .delete(`/api/sessions/${session.sessionId}`)
      .set('Cookie', auth.cookie)
      .expect(403);

    await withAuth(
      request(app).delete(`/api/sessions/${session.sessionId}`),
      otherSellerAuth,
    ).expect(403);

    await withAuth(
      request(app).delete(`/api/sessions/${session.sessionId}`),
      adminAuth,
    ).expect(403);

    await withAuth(request(app).delete('/api/sessions/999999'), auth).expect(
      404,
    );
  });
});

describe('PATCH /api/sessions/:id/listings/:listingId (Seller DRAFT listing editing)', () => {
  let seller;
  let auth;
  let session;
  let lotId;
  let listing;

  beforeEach(async () => {
    seller = await createSeller();
    auth = await createAuth(seller.userId);
    session = await createDraftSession(auth, { depositAmount: '5000.00' });
    lotId = await createTestLot('SINGLE');
    listing = await addDraftListing(session.sessionId, auth, lotId, {
      startingPrice: '100000.00',
      minBidIncrement: '1000.00',
    });
  });

  it('updates startingPrice and minBidIncrement individually or together', async () => {
    const first = await withAuth(
      request(app).patch(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    )
      .send({ startingPrice: '5000.01' })
      .expect(200);

    expect(first.body).toEqual({
      listingId: listing.listingId,
      lotId,
      sessionId: session.sessionId,
      startingPrice: '5000.01',
      minBidIncrement: '1000.00',
      listingStatus: 'SCHEDULED',
    });

    const second = await withAuth(
      request(app).patch(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    )
      .send({ startingPrice: '75000.50', minBidIncrement: '250.25' })
      .expect(200);

    expect(second.body).toMatchObject({
      startingPrice: '75000.50',
      minBidIncrement: '250.25',
    });
  });

  it.each(['5000.00', '4999.99'])(
    'rejects startingPrice %s <= session depositAmount (400)',
    async (startingPrice) => {
      await withAuth(
        request(app).patch(
          `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
        ),
        auth,
      )
        .send({ startingPrice })
        .expect(400);

      const { rows } = await pool.query(
        'SELECT starting_price FROM auction_listing WHERE listing_id = $1',
        [listing.listingId],
      );
      expect(rows[0].starting_price).toBe('100000.00');
    },
  );

  it('rejects empty body, invalid money, and unknown fields (400)', async () => {
    await withAuth(
      request(app).patch(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    )
      .send({})
      .expect(400);

    await withAuth(
      request(app).patch(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    )
      .send({ minBidIncrement: '0' })
      .expect(400);

    await withAuth(
      request(app).patch(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    )
      .send({ lotId: '999' })
      .expect(400);
  });

  it('rejects edits when session is not DRAFT (409)', async () => {
    await pool.query(
      "UPDATE auction_session SET session_status = 'PENDING_APPROVAL' WHERE session_id = $1",
      [session.sessionId],
    );

    await withAuth(
      request(app).patch(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    )
      .send({ minBidIncrement: '2000.00' })
      .expect(409);
  });

  it('returns 404 when listing does not exist or belongs to another session, and 403 for wrong seller', async () => {
    const secondSession = await createDraftSession(auth);
    const otherSeller = await createSeller();
    const otherSellerAuth = await createAuth(otherSeller.userId);

    // Listing belongs to session, not secondSession.
    await withAuth(
      request(app).patch(
        `/api/sessions/${secondSession.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    )
      .send({ minBidIncrement: '500.00' })
      .expect(404);

    await withAuth(
      request(app).patch(
        `/api/sessions/${session.sessionId}/listings/999999`,
      ),
      auth,
    )
      .send({ minBidIncrement: '500.00' })
      .expect(404);

    await withAuth(
      request(app).patch(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      otherSellerAuth,
    )
      .send({ minBidIncrement: '500.00' })
      .expect(403);
  });

  it('serializes concurrent deposit raise vs listing price drop so starting_price > deposit_amount holds', async () => {
    const [sessionRes, listingRes] = await Promise.all([
      withAuth(
        request(app).patch(`/api/sessions/${session.sessionId}`),
        auth,
      ).send({ depositAmount: '20000.00' }),
      withAuth(
        request(app).patch(
          `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
        ),
        auth,
      ).send({ startingPrice: '15000.00' }),
    ]);

    const validOutcome =
      (sessionRes.status === 200 && listingRes.status === 400) ||
      (sessionRes.status === 409 && listingRes.status === 200);
    expect(validOutcome).toBe(true);

    const { rows } = await pool.query(
      `SELECT al.starting_price, s.deposit_amount
       FROM auction_listing al
       JOIN auction_session s ON s.session_id = al.session_id
       WHERE al.listing_id = $1`,
      [listing.listingId],
    );
    expect(Number(rows[0].starting_price)).toBeGreaterThan(
      Number(rows[0].deposit_amount),
    );
  });
});

describe('DELETE /api/sessions/:id/listings/:listingId (Seller DRAFT listing removal)', () => {
  let seller;
  let auth;
  let session;
  let lotId;
  let listing;

  beforeEach(async () => {
    seller = await createSeller();
    auth = await createAuth(seller.userId);
    session = await createDraftSession(auth);
    lotId = await createTestLot('SINGLE');
    listing = await addDraftListing(session.sessionId, auth, lotId);
  });

  it('removes a draft listing, frees the lot back to AVAILABLE, and preserves prior historical listings', async () => {
    // Also add a historical UNSOLD listing for the same lot from an older closed session.
    const oldSession = await pool.query(
      `INSERT INTO auction_session
         (start_time, end_time, deposit_amount, session_type, session_status, seller_id)
       VALUES (NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day', 5000, 'SINGLE_VEHICLES', 'CLOSED', $1)
       RETURNING session_id`,
      [seller.userId],
    );
    const oldListing = await pool.query(
      `INSERT INTO auction_listing
         (starting_price, min_bid_increment, lot_id, session_id, listing_status)
       VALUES (50000, 1000, $1, $2, 'UNSOLD')
       RETURNING listing_id`,
      [lotId, oldSession.rows[0].session_id],
    );

    await withAuth(
      request(app).delete(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    ).expect(204);

    const draftListingRows = await pool.query(
      'SELECT 1 FROM auction_listing WHERE listing_id = $1',
      [listing.listingId],
    );
    expect(draftListingRows.rows).toHaveLength(0);

    // Prior historical listing must stay intact.
    const oldListingRows = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [oldListing.rows[0].listing_id],
    );
    expect(oldListingRows.rows).toEqual([{ listing_status: 'UNSOLD' }]);

    expect(await getLotStatus(lotId)).toBe('AVAILABLE');
  });

  it('rejects removal when session is not DRAFT (409)', async () => {
    await pool.query(
      "UPDATE auction_session SET session_status = 'SCHEDULED' WHERE session_id = $1",
      [session.sessionId],
    );

    await withAuth(
      request(app).delete(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    ).expect(409);

    expect(await getLotStatus(lotId)).toBe('LISTED');
  });

  it('enforces auth, CSRF, ownership, and 404 for wrong session or missing listing', async () => {
    const secondSession = await createDraftSession(auth);
    const otherSeller = await createSeller();
    const otherSellerAuth = await createAuth(otherSeller.userId);

    await request(app)
      .delete(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      )
      .expect(401);

    await request(app)
      .delete(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      )
      .set('Cookie', auth.cookie)
      .expect(403);

    await withAuth(
      request(app).delete(
        `/api/sessions/${session.sessionId}/listings/${listing.listingId}`,
      ),
      otherSellerAuth,
    ).expect(403);

    await withAuth(
      request(app).delete(
        `/api/sessions/${secondSession.sessionId}/listings/${listing.listingId}`,
      ),
      auth,
    ).expect(404);

    await withAuth(
      request(app).delete(
        `/api/sessions/${session.sessionId}/listings/999999`,
      ),
      auth,
    ).expect(404);

    expect(await getLotStatus(lotId)).toBe('LISTED');
  });
});
