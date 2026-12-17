import { afterAll, beforeEach, describe, expect, it } from 'vitest';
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
} from '../helpers/factories.js';

describe('PostgreSQL schema constraints and partial unique indexes', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('blocks inserting a SELLER user into the admin subtype table', async () => {
    const seller = await createSeller();

    await expect(
      pool.query(
        `INSERT INTO admin (user_id, user_role, fname, lname, national_id, department)
         VALUES ($1, 'ADMIN', 'Wrong', 'Role', '29901010000001', 'Oversight')`,
        [seller.userId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('blocks inserting a CAR item into the scrap subtype table', async () => {
    const carItem = await createItem({ itemType: 'CAR' });

    await expect(
      pool.query(
        `INSERT INTO scrap (item_id, item_type, material_type, estimated_weight)
         VALUES ($1, 'SCRAP', 'Steel', 1250.50)`,
        [carItem.itemId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('enforces ck_item_item_status for IN_YARD and RELEASED only', async () => {
    const item = await createItem({ itemType: 'CAR' });

    await expect(
      pool.query(
        `UPDATE item SET item_status = 'RELEASED' WHERE item_id = $1`,
        [item.itemId],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });

    await expect(
      pool.query(
        `UPDATE item SET item_status = 'UNKNOWN' WHERE item_id = $1`,
        [item.itemId],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_item_item_status',
    });
  });

  it('enforces case-insensitive uniqueness on car.chassis_number via uq_car_chassis_number_lower', async () => {
    const firstCar = await createItem({ itemType: 'CAR' });
    const secondCar = await createItem({ itemType: 'CAR' });

    await pool.query(
      `INSERT INTO car (item_id, item_type, chassis_number)
       VALUES ($1, 'CAR', 'JTDBR32E120054321')`,
      [firstCar.itemId],
    );

    await expect(
      pool.query(
        `INSERT INTO car (item_id, item_type, chassis_number)
         VALUES ($1, 'CAR', 'jtdbr32e120054321')`,
        [secondCar.itemId],
      ),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'uq_car_chassis_number_lower',
    });
  });

  it('allows EXPIRED verification_status for DEALER bidders only', async () => {
    const individual = await createBidder({ bidderType: 'INDIVIDUAL' });
    const dealer = await createBidder({ bidderType: 'DEALER' });

    await expect(
      pool.query(
        `UPDATE bidder SET verification_status = 'EXPIRED' WHERE user_id = $1`,
        [individual.userId],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      pool.query(
        `UPDATE bidder SET verification_status = 'EXPIRED' WHERE user_id = $1`,
        [dealer.userId],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it('allows DEFAULTED users.account_status and rejects unknown statuses', async () => {
    await expect(
      createBidder({ accountStatus: 'DEFAULTED' }),
    ).resolves.toMatchObject({ userRole: 'BIDDER' });

    await expect(
      createBidder({ accountStatus: 'FROZEN' }),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_users_account_status',
    });
  });

  it('allows DEFAULTED transitions in user_log and rejects unknown statuses', async () => {
    const bidder = await createBidder();
    const insertUserLog = async (previousStatus, newStatus) => {
      const audit = await pool.query(
        `INSERT INTO audit_log (log_type, actor_type, action_type, admin_id)
         VALUES ('USER', 'SYSTEM', 'AUTO_DEFAULT_BIDDER', NULL)
         RETURNING log_id`,
      );
      return pool.query(
        `INSERT INTO user_log (
           log_id, log_type, previous_account_status, new_account_status, target_user_id
         )
         VALUES ($1, 'USER', $2, $3, $4)`,
        [audit.rows[0].log_id, previousStatus, newStatus, bidder.userId],
      );
    };

    await expect(insertUserLog('ACTIVE', 'DEFAULTED')).resolves.toMatchObject({
      rowCount: 1,
    });
    await expect(insertUserLog('DEFAULTED', 'ACTIVE')).resolves.toMatchObject({
      rowCount: 1,
    });
    await expect(insertUserLog('ACTIVE', 'FROZEN')).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_user_log_new_account_status',
    });
    await expect(insertUserLog('FROZEN', 'ACTIVE')).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_user_log_previous_account_status',
    });
  });

  it('enforces ck_payment_target between DEPOSIT (session) and installments (listing)', async () => {
    const bidder = await createBidder();
    const session = await createSession();
    const listing = await createListing({ sessionId: session.sessionId });

    await expect(
      pool.query(
        `INSERT INTO payment (payment_type, amount, bidder_id, session_id, listing_id)
         VALUES ('DEPOSIT', 5000.00, $1, $2, $3)`,
        [bidder.userId, session.sessionId, listing.listingId],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      pool.query(
        `INSERT INTO payment (payment_type, amount, bidder_id, session_id, listing_id)
         VALUES ('DOWN_PAYMENT', 3000.00, $1, $2, NULL)`,
        [bidder.userId, session.sessionId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('enforces ck_payment_payment_status including CANCELLED and rejecting unknown statuses', async () => {
    const bidder = await createBidder();
    const listing = await createListing();

    await expect(
      pool.query(
        `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, listing_id)
         VALUES ('FINAL_BALANCE', 'CANCELLED', 7000.00, $1, $2)`,
        [bidder.userId, listing.listingId],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });

    await expect(
      pool.query(
        `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, listing_id)
         VALUES ('DOWN_PAYMENT', 'VOID', 3000.00, $1, $2)`,
        [bidder.userId, listing.listingId],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_payment_payment_status',
    });
  });

  it('enforces ck_audit_actor for ADMIN vs SYSTEM audit logs', async () => {
    const admin = await createAdmin();

    await expect(
      pool.query(
        `INSERT INTO audit_log (log_type, actor_type, action_type, admin_id)
         VALUES ('USER', 'ADMIN', 'BAN_USER', NULL)`,
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      pool.query(
        `INSERT INTO audit_log (log_type, actor_type, action_type, admin_id)
         VALUES ('SESSION', 'SYSTEM', 'AUTO_CLOSE', $1)`,
        [admin.userId],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      pool.query(
        `INSERT INTO audit_log (log_type, actor_type, action_type, admin_id)
         VALUES ('SESSION', 'SYSTEM', 'AUTO_CLOSE', NULL)
         RETURNING log_id`,
      ),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it('blocks duplicate active lot listings but allows re-listing after UNSOLD or DEFAULTED', async () => {
    const lot = await createLot();
    const session = await createSession();

    const first = await createListing({
      lotId: lot.lotId,
      sessionId: session.sessionId,
      listingStatus: 'LIVE',
    });

    await expect(
      createListing({
        lotId: lot.lotId,
        sessionId: session.sessionId,
        listingStatus: 'SCHEDULED',
      }),
    ).rejects.toMatchObject({ code: '23505' });

    await pool.query(
      `UPDATE auction_listing SET listing_status = 'UNSOLD' WHERE listing_id = $1`,
      [first.listingId],
    );

    const relisted = await createListing({
      lotId: lot.lotId,
      sessionId: session.sessionId,
      listingStatus: 'SCHEDULED',
    });
    expect(relisted.listingId).toBeTruthy();

    await pool.query(
      `UPDATE auction_listing SET listing_status = 'DEFAULTED' WHERE listing_id = $1`,
      [relisted.listingId],
    );

    const relistedAfterDefault = await createListing({
      lotId: lot.lotId,
      sessionId: session.sessionId,
      listingStatus: 'SCHEDULED',
    });
    expect(relistedAfterDefault.listingId).toBeTruthy();
  });

  it('enforces one active/paid DEPOSIT per (bidder, session) while allowing retry after FORFEITED', async () => {
    const bidder = await createBidder();
    const session = await createSession();

    const firstDeposit = await pool.query(
      `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, session_id)
       VALUES ('DEPOSIT', 'PAID', 5000.00, $1, $2)
       RETURNING payment_id`,
      [bidder.userId, session.sessionId],
    );

    await expect(
      pool.query(
        `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, session_id)
         VALUES ('DEPOSIT', 'PENDING', 5000.00, $1, $2)`,
        [bidder.userId, session.sessionId],
      ),
    ).rejects.toMatchObject({ code: '23505' });

    await pool.query(
      `UPDATE payment SET payment_status = 'FORFEITED' WHERE payment_id = $1`,
      [firstDeposit.rows[0].payment_id],
    );

    await expect(
      pool.query(
        `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, session_id)
         VALUES ('DEPOSIT', 'PENDING', 5000.00, $1, $2)`,
        [bidder.userId, session.sessionId],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it('allows one DOWN_PAYMENT and one FINAL_BALANCE per listing, blocking duplicates', async () => {
    const bidder = await createBidder();
    const listing = await createListing();

    await pool.query(
      `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, listing_id)
       VALUES ('DOWN_PAYMENT', 'PAID', 3000.00, $1, $2)`,
      [bidder.userId, listing.listingId],
    );

    await expect(
      pool.query(
        `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, listing_id)
         VALUES ('DOWN_PAYMENT', 'PENDING', 3000.00, $1, $2)`,
        [bidder.userId, listing.listingId],
      ),
    ).rejects.toMatchObject({ code: '23505' });

    await expect(
      pool.query(
        `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, listing_id)
         VALUES ('FINAL_BALANCE', 'PENDING', 7000.00, $1, $2)`,
        [bidder.userId, listing.listingId],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it('enforces case-insensitive email uniqueness via uq_users_email_lower', async () => {
    await createBidder({ email: 'CaseUser@Example.Test' });

    await expect(
      createBidder({ email: 'caseuser@example.test' }),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'uq_users_email_lower',
    });
  });

  it('enforces user_sessions primary key, foreign key, and expires_at > created_at check', async () => {
    const bidder = await createBidder();
    const secretHash = Buffer.alloc(32, 1);

    await expect(
      pool.query(
        `INSERT INTO user_sessions (
           session_id, secret_hash, csrf_token, user_id, created_at, expires_at
         )
         VALUES ('sess-equal', $1, 'csrf-1', $2, '2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z')`,
        [secretHash, bidder.userId],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_user_sessions_expires_after_created',
    });

    await expect(
      pool.query(
        `INSERT INTO user_sessions (
           session_id, secret_hash, csrf_token, user_id, created_at, expires_at
         )
         VALUES ('sess-before', $1, 'csrf-1', $2, '2026-01-01T10:00:00Z', '2026-01-01T09:00:00Z')`,
        [secretHash, bidder.userId],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_user_sessions_expires_after_created',
    });

    await expect(
      pool.query(
        `INSERT INTO user_sessions (
           session_id, secret_hash, csrf_token, user_id, expires_at
         )
         VALUES ('sess-orphan', $1, 'csrf-1', 999999999, now() + interval '8 hours')`,
        [secretHash],
      ),
    ).rejects.toMatchObject({ code: '23503' });

    await expect(
      pool.query(
        `INSERT INTO user_sessions (
           session_id, secret_hash, csrf_token, user_id, expires_at
         )
         VALUES ('sess-valid', $1, 'csrf-1', $2, now() + interval '8 hours')`,
        [secretHash, bidder.userId],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });

    await expect(
      pool.query(
        `INSERT INTO user_sessions (
           session_id, secret_hash, csrf_token, user_id, expires_at
         )
         VALUES ('sess-valid', $1, 'csrf-2', $2, now() + interval '8 hours')`,
        [secretHash, bidder.userId],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('cascades deletion from users to user_sessions without touching other users', async () => {
    const firstUser = await pool.query(
      `INSERT INTO users (user_role, email, username, password)
       VALUES ('BIDDER', 'cascade-one@example.test', 'cascade_1', 'hash')
       RETURNING user_id`,
    );
    const secondUser = await pool.query(
      `INSERT INTO users (user_role, email, username, password)
       VALUES ('BIDDER', 'cascade-two@example.test', 'cascade_2', 'hash')
       RETURNING user_id`,
    );
    const firstUserId = firstUser.rows[0].user_id;
    const secondUserId = secondUser.rows[0].user_id;
    const secretHash = Buffer.alloc(32, 2);

    await pool.query(
      `INSERT INTO user_sessions (session_id, secret_hash, csrf_token, user_id, expires_at)
       VALUES
         ('sess-u1-a', $1, 'csrf-a', $2, now() + interval '8 hours'),
         ('sess-u1-b', $1, 'csrf-b', $2, now() + interval '8 hours'),
         ('sess-u2-a', $1, 'csrf-c', $3, now() + interval '8 hours')`,
      [secretHash, firstUserId, secondUserId],
    );

    await pool.query(`DELETE FROM users WHERE user_id = $1`, [firstUserId]);

    const remaining = await pool.query(
      `SELECT session_id, user_id FROM user_sessions ORDER BY session_id`,
    );
    expect(remaining.rows).toEqual([
      { session_id: 'sess-u2-a', user_id: secondUserId },
    ]);
  });
});
