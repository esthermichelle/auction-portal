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
});
