import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';
import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';
import {
  extendAuctionSession,
  resumeAuctionSession,
  returnAuctionSession,
  suspendAuctionSession,
} from '../../src/modules/sessions/sessions.service.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
} from '../helpers/factories.js';

const app = createApp();
const NONEXISTENT_ADMIN_ID = '9223372036854775807';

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

async function createSessionFixture(
  sellerId,
  {
    status = 'LIVE',
    startOffsetHours = -1,
    endOffsetHours = 4,
  } = {},
) {
  const { rows } = await pool.query(
    `INSERT INTO auction_session (
       start_time,
       end_time,
       deposit_amount,
       session_type,
       session_status,
       seller_id
     )
     VALUES (
       NOW() + ($2::int * INTERVAL '1 hour'),
       NOW() + ($3::int * INTERVAL '1 hour'),
       5000,
       'SINGLE_VEHICLES',
       $1,
       $4
     )
     RETURNING session_id, start_time, end_time, session_status`,
    [status, startOffsetHours, endOffsetHours, sellerId],
  );
  return rows[0];
}

async function createListingFixture(
  sessionId,
  listingStatus = 'SCHEDULED',
  lotStatus = 'LISTED',
) {
  const {
    rows: [lot],
  } = await pool.query(
    `INSERT INTO lot (lot_type, lot_status)
     VALUES ('SINGLE', $1)
     RETURNING lot_id`,
    [lotStatus],
  );

  const {
    rows: [listing],
  } = await pool.query(
    `INSERT INTO auction_listing (
       starting_price,
       min_bid_increment,
       lot_id,
       session_id,
       listing_status
     )
     VALUES (100000, 1000, $1, $2, $3)
     RETURNING listing_id`,
    [lot.lot_id, sessionId, listingStatus],
  );

  return { lotId: lot.lot_id, listingId: listing.listing_id };
}

async function getSessionRow(sessionId) {
  const { rows } = await pool.query(
    `SELECT session_id, session_status, start_time, end_time
     FROM auction_session
     WHERE session_id = $1`,
    [sessionId],
  );
  return rows[0] ?? null;
}

async function getSessionLogs(sessionId) {
  const { rows } = await pool.query(
    `SELECT
       a.actor_type,
       a.admin_id,
       a.action_type,
       a.action_description,
       s.previous_session_status,
       s.new_session_status
     FROM session_log s
     JOIN audit_log a ON a.log_id = s.log_id
     WHERE s.session_id = $1
     ORDER BY a.log_id`,
    [sessionId],
  );
  return rows;
}

async function getMonitorAdminIds(sessionId) {
  const { rows } = await pool.query(
    `SELECT admin_id
     FROM monitors
     WHERE session_id = $1
     ORDER BY admin_id`,
    [sessionId],
  );
  return rows.map((row) => row.admin_id);
}

async function getDbTimestampOffset(intervalSql) {
  const { rows } = await pool.query(
    `SELECT (NOW() + ($1)::interval) AS ts`,
    [intervalSql],
  );
  return rows[0].ts.toISOString();
}

describe('POST /api/sessions/:id/return (Admin return to DRAFT)', () => {
  let seller;
  let admin;
  let sellerAuth;
  let adminAuth;

  beforeEach(async () => {
    seller = await createSeller();
    admin = await createAdmin();
    sellerAuth = await createAuth(seller.userId);
    adminAuth = await createAuth(admin.userId);
  });

  it('returns PENDING_APPROVAL -> DRAFT with SESSION_LOG, preserves listings/lots, and blocks subsequent hard-delete', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'PENDING_APPROVAL',
      startOffsetHours: 2,
      endOffsetHours: 10,
    });
    const { lotId, listingId } = await createListingFixture(
      session.session_id,
      'SCHEDULED',
    );

    const res = await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/return`),
      adminAuth,
    )
      .send({ reason: '  Please fix starting prices  ' })
      .expect(200);

    expect(res.body.sessionStatus).toBe('DRAFT');

    const logs = await getSessionLogs(session.session_id);
    expect(logs).toEqual([
      {
        actor_type: 'ADMIN',
        admin_id: admin.userId,
        action_type: 'RETURN_SESSION_TO_DRAFT',
        action_description: 'Please fix starting prices',
        previous_session_status: 'PENDING_APPROVAL',
        new_session_status: 'DRAFT',
      },
    ]);
    expect(await getMonitorAdminIds(session.session_id)).toEqual([]);

    // Seller can now edit the returned draft and its listing, but cannot hard-delete it.
    await withAuth(
      request(app).patch(
        `/api/sessions/${session.session_id}/listings/${listingId}`,
      ),
      sellerAuth,
    )
      .send({ startingPrice: '120000.00' })
      .expect(200);

    await withAuth(
      request(app).delete(`/api/sessions/${session.session_id}`),
      sellerAuth,
    ).expect(409);

    const {
      rows: [lot],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lotId,
    ]);
    expect(lot.lot_status).toBe('LISTED');
  });

  it.each([{}, { reason: '' }, { reason: '   ' }])(
    'rejects missing or blank return reason: %j (400)',
    async (body) => {
      const session = await createSessionFixture(seller.userId, {
        status: 'PENDING_APPROVAL',
        startOffsetHours: 2,
        endOffsetHours: 10,
      });

      await withAuth(
        request(app).post(`/api/sessions/${session.session_id}/return`),
        adminAuth,
      )
        .send(body)
        .expect(400);

      expect((await getSessionRow(session.session_id)).session_status).toBe(
        'PENDING_APPROVAL',
      );
      expect(await getSessionLogs(session.session_id)).toEqual([]);
    },
  );

  it.each(['DRAFT', 'SCHEDULED', 'LIVE', 'SUSPENDED', 'CLOSED', 'CANCELLED'])(
    'rejects returning a %s session (409)',
    async (status) => {
      const session = await createSessionFixture(seller.userId, {
        status,
        startOffsetHours: 2,
        endOffsetHours: 10,
      });

      await withAuth(
        request(app).post(`/api/sessions/${session.session_id}/return`),
        adminAuth,
      )
        .send({ reason: 'Not pending' })
        .expect(409);

      expect((await getSessionRow(session.session_id)).session_status).toBe(
        status,
      );
      expect(await getSessionLogs(session.session_id)).toEqual([]);
    },
  );

  it('enforces auth, CSRF, ADMIN role, and 404', async () => {
    const bidder = await createBidder();
    const bidderAuth = await createAuth(bidder.userId);
    const session = await createSessionFixture(seller.userId, {
      status: 'PENDING_APPROVAL',
      startOffsetHours: 2,
      endOffsetHours: 10,
    });

    await request(app)
      .post(`/api/sessions/${session.session_id}/return`)
      .send({ reason: 'Check' })
      .expect(401);

    await request(app)
      .post(`/api/sessions/${session.session_id}/return`)
      .set('Cookie', adminAuth.cookie)
      .send({ reason: 'Check' })
      .expect(403);

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/return`),
      sellerAuth,
    )
      .send({ reason: 'Check' })
      .expect(403);

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/return`),
      bidderAuth,
    )
      .send({ reason: 'Check' })
      .expect(403);

    await withAuth(request(app).post('/api/sessions/999999/return'), adminAuth)
      .send({ reason: 'Check' })
      .expect(404);
  });

  it('rolls back status change when audit insert fails', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'PENDING_APPROVAL',
      startOffsetHours: 2,
      endOffsetHours: 10,
    });

    await expect(
      returnAuctionSession(NONEXISTENT_ADMIN_ID, session.session_id, 'Rollback'),
    ).rejects.toMatchObject({ code: '23503' });

    expect((await getSessionRow(session.session_id)).session_status).toBe(
      'PENDING_APPROVAL',
    );
    expect(await getSessionLogs(session.session_id)).toEqual([]);
  });
});

describe('POST & DELETE /api/sessions/:id/monitors (Admin monitoring)', () => {
  let seller;
  let admin;
  let otherAdmin;
  let adminAuth;
  let otherAdminAuth;

  beforeEach(async () => {
    seller = await createSeller();
    admin = await createAdmin();
    otherAdmin = await createAdmin();
    adminAuth = await createAuth(admin.userId);
    otherAdminAuth = await createAuth(otherAdmin.userId);
  });

  it.each(['SCHEDULED', 'LIVE', 'SUSPENDED'])(
    'allows an admin to join monitoring on a %s session idempotently without writing session_log',
    async (status) => {
      const session = await createSessionFixture(seller.userId, {
        status,
        startOffsetHours: status === 'SCHEDULED' ? 2 : -1,
        endOffsetHours: 6,
      });

      const first = await withAuth(
        request(app).post(`/api/sessions/${session.session_id}/monitors`),
        adminAuth,
      ).expect(200);

      expect(first.body).toEqual({
        adminId: admin.userId,
        sessionId: session.session_id,
      });

      // Repeating join is idempotent.
      await withAuth(
        request(app).post(`/api/sessions/${session.session_id}/monitors`),
        adminAuth,
      ).expect(200);

      expect(await getMonitorAdminIds(session.session_id)).toEqual([
        admin.userId,
      ]);
      expect(await getSessionLogs(session.session_id)).toEqual([]);
    },
  );

  it.each(['DRAFT', 'PENDING_APPROVAL', 'CLOSED', 'CANCELLED'])(
    'rejects joining monitors on a %s session (409)',
    async (status) => {
      const session = await createSessionFixture(seller.userId, {
        status,
        startOffsetHours: 2,
        endOffsetHours: 6,
      });

      await withAuth(
        request(app).post(`/api/sessions/${session.session_id}/monitors`),
        adminAuth,
      ).expect(409);

      expect(await getMonitorAdminIds(session.session_id)).toEqual([]);
    },
  );

  it('allows an admin to leave monitoring idempotently without affecting other monitors', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
    });

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/monitors`),
      adminAuth,
    ).expect(200);
    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/monitors`),
      otherAdminAuth,
    ).expect(200);

    await withAuth(
      request(app).delete(`/api/sessions/${session.session_id}/monitors`),
      adminAuth,
    ).expect(204);

    expect(await getMonitorAdminIds(session.session_id)).toEqual([
      otherAdmin.userId,
    ]);

    // Leaving again when not monitoring is idempotent.
    await withAuth(
      request(app).delete(`/api/sessions/${session.session_id}/monitors`),
      adminAuth,
    ).expect(204);
  });

  it('enforces auth, CSRF, ADMIN role, and 404 on join and leave', async () => {
    const sellerAuth = await createAuth(seller.userId);
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
    });

    await request(app)
      .post(`/api/sessions/${session.session_id}/monitors`)
      .expect(401);
    await request(app)
      .delete(`/api/sessions/${session.session_id}/monitors`)
      .expect(401);

    await request(app)
      .post(`/api/sessions/${session.session_id}/monitors`)
      .set('Cookie', adminAuth.cookie)
      .expect(403);
    await request(app)
      .delete(`/api/sessions/${session.session_id}/monitors`)
      .set('Cookie', adminAuth.cookie)
      .expect(403);

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/monitors`),
      sellerAuth,
    ).expect(403);
    await withAuth(
      request(app).delete(`/api/sessions/${session.session_id}/monitors`),
      sellerAuth,
    ).expect(403);

    await withAuth(
      request(app).post('/api/sessions/999999/monitors'),
      adminAuth,
    ).expect(404);
    await withAuth(
      request(app).delete('/api/sessions/999999/monitors'),
      adminAuth,
    ).expect(404);
  });
});

describe('POST /api/sessions/:id/suspend (Admin emergency pause)', () => {
  let seller;
  let admin;
  let adminAuth;

  beforeEach(async () => {
    seller = await createSeller();
    admin = await createAdmin();
    adminAuth = await createAuth(admin.userId);
  });

  it('suspends a LIVE session before end_time, keeps listings LIVE, auto-upserts monitor, and logs SUSPEND_SESSION', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
      startOffsetHours: -1,
      endOffsetHours: 4,
    });
    const { listingId } = await createListingFixture(
      session.session_id,
      'LIVE',
    );

    const res = await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/suspend`),
      adminAuth,
    )
      .send({ reason: 'Suspicious bidding spike' })
      .expect(200);

    expect(res.body.sessionStatus).toBe('SUSPENDED');

    const {
      rows: [listing],
    } = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [listingId],
    );
    expect(listing.listing_status).toBe('LIVE');

    expect(await getMonitorAdminIds(session.session_id)).toEqual([
      admin.userId,
    ]);
    expect(await getSessionLogs(session.session_id)).toEqual([
      {
        actor_type: 'ADMIN',
        admin_id: admin.userId,
        action_type: 'SUSPEND_SESSION',
        action_description: 'Suspicious bidding spike',
        previous_session_status: 'LIVE',
        new_session_status: 'SUSPENDED',
      },
    ]);
  });

  it('rejects suspending a LIVE session whose end_time has already passed (409)', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
      startOffsetHours: -4,
      endOffsetHours: -1,
    });

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/suspend`),
      adminAuth,
    )
      .send({ reason: 'Too late' })
      .expect(409);

    expect((await getSessionRow(session.session_id)).session_status).toBe(
      'LIVE',
    );
    expect(await getMonitorAdminIds(session.session_id)).toEqual([]);
    expect(await getSessionLogs(session.session_id)).toEqual([]);
  });

  it.each(['DRAFT', 'PENDING_APPROVAL', 'SCHEDULED', 'SUSPENDED', 'CLOSED', 'CANCELLED'])(
    'rejects suspending a %s session (409)',
    async (status) => {
      const session = await createSessionFixture(seller.userId, {
        status,
        startOffsetHours: -1,
        endOffsetHours: 4,
      });

      await withAuth(
        request(app).post(`/api/sessions/${session.session_id}/suspend`),
        adminAuth,
      )
        .send({ reason: 'Not live' })
        .expect(409);
    },
  );

  it('rejects missing/blank reason (400), non-admin/CSRF (403), unauthenticated (401), and missing session (404)', async () => {
    const sellerAuth = await createAuth(seller.userId);
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
    });

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/suspend`),
      adminAuth,
    )
      .send({ reason: '   ' })
      .expect(400);

    await request(app)
      .post(`/api/sessions/${session.session_id}/suspend`)
      .send({ reason: 'Incident' })
      .expect(401);

    await request(app)
      .post(`/api/sessions/${session.session_id}/suspend`)
      .set('Cookie', adminAuth.cookie)
      .send({ reason: 'Incident' })
      .expect(403);

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/suspend`),
      sellerAuth,
    )
      .send({ reason: 'Incident' })
      .expect(403);

    await withAuth(
      request(app).post('/api/sessions/999999/suspend'),
      adminAuth,
    )
      .send({ reason: 'Incident' })
      .expect(404);
  });

  it('rolls back suspend status and monitor insert when audit log insert fails', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
    });

    await expect(
      suspendAuctionSession(
        NONEXISTENT_ADMIN_ID,
        session.session_id,
        'Rollback test',
      ),
    ).rejects.toMatchObject({ code: '23503' });

    expect((await getSessionRow(session.session_id)).session_status).toBe(
      'LIVE',
    );
    expect(await getMonitorAdminIds(session.session_id)).toEqual([]);
    expect(await getSessionLogs(session.session_id)).toEqual([]);
  });
});

describe('POST /api/sessions/:id/resume (Admin resume SUSPENDED -> LIVE)', () => {
  let seller;
  let admin;
  let adminAuth;

  beforeEach(async () => {
    seller = await createSeller();
    admin = await createAdmin();
    adminAuth = await createAuth(admin.userId);
  });

  it('resumes a SUSPENDED session with omitted body when end_time is still in the future', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'SUSPENDED',
      startOffsetHours: -1,
      endOffsetHours: 4,
    });

    const res = await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/resume`),
      adminAuth,
    ).expect(200);

    expect(res.body.sessionStatus).toBe('LIVE');
    expect(new Date(res.body.endTime).toISOString()).toBe(
      session.end_time.toISOString(),
    );
    expect(await getMonitorAdminIds(session.session_id)).toEqual([
      admin.userId,
    ]);
    expect(await getSessionLogs(session.session_id)).toEqual([
      {
        actor_type: 'ADMIN',
        admin_id: admin.userId,
        action_type: 'RESUME_SESSION',
        action_description: null,
        previous_session_status: 'SUSPENDED',
        new_session_status: 'LIVE',
      },
    ]);
  });

  it('resumes a SUSPENDED session with an optional reason only', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'SUSPENDED',
      startOffsetHours: -1,
      endOffsetHours: 4,
    });

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/resume`),
      adminAuth,
    )
      .send({ reason: 'Issue cleared' })
      .expect(200);

    const logs = await getSessionLogs(session.session_id);
    expect(logs[0].action_description).toBe('Issue cleared');
  });

  it('requires newEndTime when end_time already passed (409) and resumes once a valid future newEndTime is provided', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'SUSPENDED',
      startOffsetHours: -4,
      endOffsetHours: -1,
    });

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/resume`),
      adminAuth,
    )
      .send({})
      .expect(409);

    const newEndTime = await getDbTimestampOffset('3 hours');
    const res = await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/resume`),
      adminAuth,
    )
      .send({ newEndTime, reason: 'Extended after outage' })
      .expect(200);

    expect(res.body.sessionStatus).toBe('LIVE');
    expect(new Date(res.body.endTime).toISOString()).toBe(newEndTime);
    expect(await getMonitorAdminIds(session.session_id)).toEqual([
      admin.userId,
    ]);

    const logs = await getSessionLogs(session.session_id);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      actor_type: 'ADMIN',
      admin_id: admin.userId,
      action_type: 'RESUME_SESSION',
      previous_session_status: 'SUSPENDED',
      new_session_status: 'LIVE',
    });
    expect(logs[0].action_description).toContain('Extended after outage');
    expect(logs[0].action_description).toContain(newEndTime);
  });

  it('rejects shortening end_time or setting newEndTime in the past (400)', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'SUSPENDED',
      startOffsetHours: -1,
      endOffsetHours: 6,
    });

    const earlierFuture = await getDbTimestampOffset('2 hours');
    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/resume`),
      adminAuth,
    )
      .send({ newEndTime: earlierFuture })
      .expect(400);

    const pastTime = await getDbTimestampOffset('-10 minutes');
    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/resume`),
      adminAuth,
    )
      .send({ newEndTime: pastTime })
      .expect(400);

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/resume`),
      adminAuth,
    )
      .send({ reason: '   ' })
      .expect(400);

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/resume`),
      adminAuth,
    )
      .send({ unknownField: true })
      .expect(400);
  });

  it.each(['DRAFT', 'PENDING_APPROVAL', 'SCHEDULED', 'LIVE', 'CLOSED', 'CANCELLED'])(
    'rejects resuming a %s session (409)',
    async (status) => {
      const session = await createSessionFixture(seller.userId, {
        status,
        startOffsetHours: -1,
        endOffsetHours: 4,
      });

      await withAuth(
        request(app).post(`/api/sessions/${session.session_id}/resume`),
        adminAuth,
      )
        .send({})
        .expect(409);
    },
  );

  it('rolls back resume changes when audit insert fails', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'SUSPENDED',
      startOffsetHours: -1,
      endOffsetHours: 4,
    });
    const newEndTime = await getDbTimestampOffset('8 hours');

    await expect(
      resumeAuctionSession(NONEXISTENT_ADMIN_ID, session.session_id, {
        newEndTime,
        reason: 'Rollback',
      }),
    ).rejects.toMatchObject({ code: '23503' });

    const row = await getSessionRow(session.session_id);
    expect(row.session_status).toBe('SUSPENDED');
    expect(row.end_time.toISOString()).toBe(session.end_time.toISOString());
    expect(await getMonitorAdminIds(session.session_id)).toEqual([]);
    expect(await getSessionLogs(session.session_id)).toEqual([]);
  });
});

describe('PATCH /api/sessions/:id/extend (Admin extend end_time)', () => {
  let seller;
  let admin;
  let adminAuth;

  beforeEach(async () => {
    seller = await createSeller();
    admin = await createAdmin();
    adminAuth = await createAuth(admin.userId);
  });

  it.each([
    ['LIVE', -1, 4],
    ['SUSPENDED', -1, 4],
    ['SUSPENDED', -4, -1],
  ])(
    'extends %s session (start=%ih, end=%ih), auto-upserts monitor, and logs EXTEND_SESSION',
    async (status, startOffsetHours, endOffsetHours) => {
      const session = await createSessionFixture(seller.userId, {
        status,
        startOffsetHours,
        endOffsetHours,
      });
      const newEndTime = await getDbTimestampOffset('10 hours');

      const res = await withAuth(
        request(app).patch(`/api/sessions/${session.session_id}/extend`),
        adminAuth,
      )
        .send({ newEndTime, reason: 'High bidder traffic' })
        .expect(200);

      expect(res.body.sessionStatus).toBe(status);
      expect(new Date(res.body.endTime).toISOString()).toBe(newEndTime);
      expect(await getMonitorAdminIds(session.session_id)).toEqual([
        admin.userId,
      ]);

      const logs = await getSessionLogs(session.session_id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        actor_type: 'ADMIN',
        admin_id: admin.userId,
        action_type: 'EXTEND_SESSION',
        previous_session_status: status,
        new_session_status: status,
      });
      expect(logs[0].action_description).toContain('High bidder traffic');
      expect(logs[0].action_description).toContain(
        session.end_time.toISOString(),
      );
      expect(logs[0].action_description).toContain(newEndTime);
    },
  );

  it('rejects extending a LIVE session whose end_time already passed (409)', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
      startOffsetHours: -4,
      endOffsetHours: -1,
    });
    const newEndTime = await getDbTimestampOffset('2 hours');

    await withAuth(
      request(app).patch(`/api/sessions/${session.session_id}/extend`),
      adminAuth,
    )
      .send({ newEndTime, reason: 'Too late' })
      .expect(409);

    expect(await getMonitorAdminIds(session.session_id)).toEqual([]);
    expect(await getSessionLogs(session.session_id)).toEqual([]);
  });

  it.each(['DRAFT', 'PENDING_APPROVAL', 'SCHEDULED', 'CLOSED', 'CANCELLED'])(
    'rejects extending a %s session (409)',
    async (status) => {
      const session = await createSessionFixture(seller.userId, {
        status,
        startOffsetHours: 1,
        endOffsetHours: 4,
      });
      const newEndTime = await getDbTimestampOffset('8 hours');

      await withAuth(
        request(app).patch(`/api/sessions/${session.session_id}/extend`),
        adminAuth,
      )
        .send({ newEndTime, reason: 'Wrong state' })
        .expect(409);
    },
  );

  it('rejects non-increasing newEndTime, past newEndTime, or blank reason (400)', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
      startOffsetHours: -1,
      endOffsetHours: 6,
    });

    await withAuth(
      request(app).patch(`/api/sessions/${session.session_id}/extend`),
      adminAuth,
    )
      .send({
        newEndTime: session.end_time.toISOString(),
        reason: 'Equal time',
      })
      .expect(400);

    const earlierFuture = await getDbTimestampOffset('2 hours');
    await withAuth(
      request(app).patch(`/api/sessions/${session.session_id}/extend`),
      adminAuth,
    )
      .send({ newEndTime: earlierFuture, reason: 'Shorter time' })
      .expect(400);

    const pastTime = await getDbTimestampOffset('-1 hour');
    await withAuth(
      request(app).patch(`/api/sessions/${session.session_id}/extend`),
      adminAuth,
    )
      .send({ newEndTime: pastTime, reason: 'Past time' })
      .expect(400);

    const validFuture = await getDbTimestampOffset('10 hours');
    await withAuth(
      request(app).patch(`/api/sessions/${session.session_id}/extend`),
      adminAuth,
    )
      .send({ newEndTime: validFuture, reason: '   ' })
      .expect(400);
  });

  it('rolls back extend changes when audit insert fails', async () => {
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
      startOffsetHours: -1,
      endOffsetHours: 4,
    });
    const newEndTime = await getDbTimestampOffset('8 hours');

    await expect(
      extendAuctionSession(NONEXISTENT_ADMIN_ID, session.session_id, {
        newEndTime,
        reason: 'Rollback',
      }),
    ).rejects.toMatchObject({ code: '23503' });

    const row = await getSessionRow(session.session_id);
    expect(row.end_time.toISOString()).toBe(session.end_time.toISOString());
    expect(await getMonitorAdminIds(session.session_id)).toEqual([]);
    expect(await getSessionLogs(session.session_id)).toEqual([]);
  });
});

describe('POST /api/sessions/:id/cancel monitor auto-upsert', () => {
  it.each(['LIVE', 'SUSPENDED'])(
    'auto-upserts admin into monitors when cancelling a %s session',
    async (status) => {
      const seller = await createSeller();
      const admin = await createAdmin();
      const adminAuth = await createAuth(admin.userId);
      const session = await createSessionFixture(seller.userId, { status });

      await withAuth(
        request(app).post(`/api/sessions/${session.session_id}/cancel`),
        adminAuth,
      )
        .send({ reason: 'Emergency cancel' })
        .expect(200);

      expect(await getMonitorAdminIds(session.session_id)).toEqual([
        admin.userId,
      ]);
    },
  );

  it('does not insert into monitors when cancelling a SCHEDULED session', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);
    const session = await createSessionFixture(seller.userId, {
      status: 'SCHEDULED',
      startOffsetHours: 2,
      endOffsetHours: 6,
    });

    await withAuth(
      request(app).post(`/api/sessions/${session.session_id}/cancel`),
      adminAuth,
    )
      .send({ reason: 'Cancelled before opening' })
      .expect(200);

    expect(await getMonitorAdminIds(session.session_id)).toEqual([]);
  });
});

describe('Admin control concurrency serialization', () => {
  it('serializes simultaneous suspend requests on a LIVE session', async () => {
    const seller = await createSeller();
    const admin1 = await createAdmin();
    const admin2 = await createAdmin();
    const auth1 = await createAuth(admin1.userId);
    const auth2 = await createAuth(admin2.userId);
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
    });

    const responses = await Promise.all([
      withAuth(
        request(app).post(`/api/sessions/${session.session_id}/suspend`),
        auth1,
      ).send({ reason: 'First pause' }),
      withAuth(
        request(app).post(`/api/sessions/${session.session_id}/suspend`),
        auth2,
      ).send({ reason: 'Second pause' }),
    ]);

    expect(
      responses.map((res) => res.status).sort((a, b) => a - b),
    ).toEqual([200, 409]);
    expect((await getSessionRow(session.session_id)).session_status).toBe(
      'SUSPENDED',
    );
    expect(await getSessionLogs(session.session_id)).toHaveLength(1);
    expect(await getMonitorAdminIds(session.session_id)).toHaveLength(1);
  });

  it('serializes simultaneous resume requests on a SUSPENDED session', async () => {
    const seller = await createSeller();
    const admin1 = await createAdmin();
    const admin2 = await createAdmin();
    const auth1 = await createAuth(admin1.userId);
    const auth2 = await createAuth(admin2.userId);
    const session = await createSessionFixture(seller.userId, {
      status: 'SUSPENDED',
    });

    const responses = await Promise.all([
      withAuth(
        request(app).post(`/api/sessions/${session.session_id}/resume`),
        auth1,
      ).send({ reason: 'Resume 1' }),
      withAuth(
        request(app).post(`/api/sessions/${session.session_id}/resume`),
        auth2,
      ).send({ reason: 'Resume 2' }),
    ]);

    expect(
      responses.map((res) => res.status).sort((a, b) => a - b),
    ).toEqual([200, 409]);
    expect((await getSessionRow(session.session_id)).session_status).toBe(
      'LIVE',
    );
    expect(await getSessionLogs(session.session_id)).toHaveLength(1);
  });

  it('serializes simultaneous suspend vs cancel with a valid audit trail', async () => {
    const seller = await createSeller();
    const admin1 = await createAdmin();
    const admin2 = await createAdmin();
    const auth1 = await createAuth(admin1.userId);
    const auth2 = await createAuth(admin2.userId);
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
    });

    const [suspendRes, cancelRes] = await Promise.all([
      withAuth(
        request(app).post(`/api/sessions/${session.session_id}/suspend`),
        auth1,
      ).send({ reason: 'Pause first' }),
      withAuth(
        request(app).post(`/api/sessions/${session.session_id}/cancel`),
        auth2,
      ).send({ reason: 'Cancel session' }),
    ]);

    expect(cancelRes.status).toBe(200);
    expect([200, 409]).toContain(suspendRes.status);
    expect((await getSessionRow(session.session_id)).session_status).toBe(
      'CANCELLED',
    );

    const logs = await getSessionLogs(session.session_id);
    if (suspendRes.status === 200) {
      expect(logs.map((l) => l.action_type)).toEqual([
        'SUSPEND_SESSION',
        'CANCEL_SESSION',
      ]);
      expect(logs[1].previous_session_status).toBe('SUSPENDED');
    } else {
      expect(logs.map((l) => l.action_type)).toEqual(['CANCEL_SESSION']);
      expect(logs[0].previous_session_status).toBe('LIVE');
    }
  });

  it('handles concurrent monitor join requests by the same admin cleanly', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);
    const session = await createSessionFixture(seller.userId, {
      status: 'LIVE',
    });

    const responses = await Promise.all([
      withAuth(
        request(app).post(`/api/sessions/${session.session_id}/monitors`),
        adminAuth,
      ),
      withAuth(
        request(app).post(`/api/sessions/${session.session_id}/monitors`),
        adminAuth,
      ),
    ]);

    expect(responses.map((res) => res.status)).toEqual([200, 200]);
    expect(await getMonitorAdminIds(session.session_id)).toEqual([
      admin.userId,
    ]);
  });
});
