import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import {
  listPublicTables,
  resetDatabase,
  runTestMigrations,
} from '../helpers/db.js';

const EXPECTED_TABLES = [
  'admin',
  'auction_listing',
  'auction_session',
  'audit_log',
  'bid',
  'bidder',
  'car',
  'dealer_bidder',
  'government_body',
  'individual_bidder',
  'item',
  'lot',
  'monitors',
  'participates_in',
  'payment',
  'release_pass',
  'scrap',
  'seller',
  'session_log',
  'storage_site',
  'user_log',
  'user_sessions',
  'users',
];

const AUTH_MIGRATION = '1797086273082_add-auth-sessions';
const DEFAULTED_MIGRATION = '1797257974454_add-defaulted-account-status';
const BIDDING_MIGRATION = '1797318536855_add-bidding-rules';
const INVENTORY_MIGRATION = '1797442170266_add-inventory-constraints';
const CANCELLED_PAYMENT_MIGRATION =
  '1797467638060_add-cancelled-payment-status';

const AUTH_INDEXES = [
  'idx_user_sessions_expires_at',
  'idx_user_sessions_user_id',
  'uq_users_email_lower',
];

// Explicitly named CHECKs added by the add-defaulted-account-status migration.
const DEFAULTED_STATUS_CHECKS = [
  'ck_user_log_new_account_status',
  'ck_user_log_previous_account_status',
  'ck_users_account_status',
];

// Postgres auto-generated names for the original inline CHECKs, which the
// down migration must restore so the schema returns to its exact prior shape.
const LEGACY_STATUS_CHECKS = [
  'user_log_new_account_status_check',
  'user_log_previous_account_status_check',
  'users_account_status_check',
];

async function listAccountStatusChecks() {
  const { rows } = await pool.query(
    `SELECT conname, pg_get_constraintdef(oid) AS definition
     FROM pg_constraint
     WHERE contype = 'c'
       AND conname = ANY($1::text[])
     ORDER BY conname`,
    [[...DEFAULTED_STATUS_CHECKS, ...LEGACY_STATUS_CHECKS]],
  );

  return rows;
}

async function expectDefaultedStatusChecks() {
  const checks = await listAccountStatusChecks();
  expect(checks.map((check) => check.conname)).toEqual(DEFAULTED_STATUS_CHECKS);
  for (const check of checks) {
    expect(check.definition).toContain("'DEFAULTED'");
  }
}

async function expectLegacyStatusChecks() {
  const checks = await listAccountStatusChecks();
  expect(checks.map((check) => check.conname)).toEqual(LEGACY_STATUS_CHECKS);
  for (const check of checks) {
    expect(check.definition).not.toContain("'DEFAULTED'");
  }
}

async function listAuthIndexes() {
  const { rows } = await pool.query(
    `SELECT indexname
     FROM pg_indexes
     WHERE schemaname = 'public'
       AND indexname = ANY($1::text[])
     ORDER BY indexname`,
    [AUTH_INDEXES],
  );

  return rows.map((row) => row.indexname);
}

async function findBiddingIndex() {
  const { rows } = await pool.query(
    `SELECT indexdef FROM pg_indexes
     WHERE schemaname = 'public' AND tablename = 'bid'
       AND indexname = 'uq_bid_listing_amount'`,
  );
  return rows[0]?.indexdef ?? null;
}

async function expectBiddingIndex() {
  const definition = await findBiddingIndex();
  expect(definition).toContain('CREATE UNIQUE INDEX uq_bid_listing_amount');
  expect(definition).toContain('(listing_id, bid_amount)');
}

async function findItemStatusCheck() {
  const { rows } = await pool.query(
    `SELECT pg_get_constraintdef(oid) AS definition
     FROM pg_constraint
     WHERE contype = 'c'
       AND conname = 'ck_item_item_status'`,
  );
  return rows[0]?.definition ?? null;
}

async function findChassisNumberIndex() {
  const { rows } = await pool.query(
    `SELECT indexdef FROM pg_indexes
     WHERE schemaname = 'public' AND tablename = 'car'
       AND indexname = 'uq_car_chassis_number_lower'`,
  );
  return rows[0]?.indexdef ?? null;
}

async function expectInventoryConstraints() {
  const checkDef = await findItemStatusCheck();
  expect(checkDef).toContain("'IN_YARD'");
  expect(checkDef).toContain("'RELEASED'");

  const indexDef = await findChassisNumberIndex();
  expect(indexDef).toContain(
    'CREATE UNIQUE INDEX uq_car_chassis_number_lower',
  );
  expect(indexDef).toContain('lower(chassis_number)');
}

async function listPaymentStatusChecks() {
  const { rows } = await pool.query(
    `SELECT conname, pg_get_constraintdef(oid) AS definition
     FROM pg_constraint
     WHERE contype = 'c'
       AND conname = ANY($1::text[])
     ORDER BY conname`,
    [['ck_payment_payment_status', 'payment_payment_status_check']],
  );
  return rows;
}

async function expectCancelledPaymentStatusCheck() {
  const checks = await listPaymentStatusChecks();
  expect(checks.map((c) => c.conname)).toEqual(['ck_payment_payment_status']);
  expect(checks[0].definition).toContain("'CANCELLED'");
}

async function expectLegacyPaymentStatusCheck() {
  const checks = await listPaymentStatusChecks();
  expect(checks.map((c) => c.conname)).toEqual([
    'payment_payment_status_check',
  ]);
  expect(checks[0].definition).not.toContain("'CANCELLED'");
}

async function listAppliedMigrations() {
  const { rows } = await pool.query('SELECT name FROM pgmigrations ORDER BY id DESC');
  return rows.map((row) => row.name);
}

// Rollbacks run newest-first. Derive the count from the named target instead
// of assuming a fixed number of migrations sits above it.
async function rollbackTo(name, { includeTarget = true } = {}) {
  const applied = await listAppliedMigrations();
  expect(applied).toContain(name);
  const count = applied.indexOf(name) + (includeTarget ? 1 : 0);
  if (count > 0) {
    await runTestMigrations('down', { count });
  }
  expect(await listAppliedMigrations()).toEqual(applied.slice(count));
}

describe('SQL migrations (up -> down -> up)', () => {
  beforeEach(async () => {
    await runTestMigrations('up');
    await resetDatabase();
  });

  afterAll(async () => {
    await runTestMigrations('up');
    await pool.end();
  });

  it('applies cleanly, rolls back every table, and re-applies cleanly', async () => {
    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    expect(await listAuthIndexes()).toEqual(AUTH_INDEXES);
    await expectBiddingIndex();
    await expectInventoryConstraints();

    await runTestMigrations('down');
    expect(await listPublicTables()).toEqual([]);
    expect(await listAuthIndexes()).toEqual([]);
    expect(await findBiddingIndex()).toBeNull();
    expect(await findItemStatusCheck()).toBeNull();
    expect(await findChassisNumberIndex()).toBeNull();

    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    expect(await listAuthIndexes()).toEqual(AUTH_INDEXES);
    await expectBiddingIndex();
    await expectInventoryConstraints();
  });

  it('rolls back and re-applies the auth sessions migration cleanly on its own', async () => {
    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    expect(await listAuthIndexes()).toEqual(AUTH_INDEXES);

    await rollbackTo(AUTH_MIGRATION);
    expect(await listPublicTables()).toEqual(
      EXPECTED_TABLES.filter((table) => table !== 'user_sessions'),
    );
    expect(await listAuthIndexes()).toEqual([]);

    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    expect(await listAuthIndexes()).toEqual(AUTH_INDEXES);
  });

  it('rolls back and re-applies the DEFAULTED account status migration on its own', async () => {
    await runTestMigrations('up');
    await expectDefaultedStatusChecks();

    await rollbackTo(DEFAULTED_MIGRATION);
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    await expectLegacyStatusChecks();

    await runTestMigrations('up');
    await expectDefaultedStatusChecks();
  });

  it('refuses to roll back the DEFAULTED migration while a DEFAULTED user exists', async () => {
    await runTestMigrations('up');
    // Remove only newer migrations so the next down operation targets DEFAULTED.
    await rollbackTo(DEFAULTED_MIGRATION, { includeTarget: false });
    expect((await listAppliedMigrations())[0]).toBe(DEFAULTED_MIGRATION);
    await expectDefaultedStatusChecks();

    const { rows } = await pool.query(
      `INSERT INTO users (user_role, email, username, password, account_status)
       VALUES ('BIDDER', 'defaulted-down@example.test', 'defaulted_down', 'hash', 'DEFAULTED')
       RETURNING user_id`,
    );

    try {
      // The down migration must fail loudly instead of silently rewriting the
      // user's status; node-pg-migrate rolls the failed migration back.
      await expect(runTestMigrations('down', { count: 1 })).rejects.toThrow();
      expect((await listAppliedMigrations())[0]).toBe(DEFAULTED_MIGRATION);
      await expectDefaultedStatusChecks();
    } finally {
      await pool.query(`DELETE FROM users WHERE user_id = $1`, [
        rows[0].user_id,
      ]);
      await runTestMigrations('up');
    }
  });

  it('rolls back and re-applies the bidding unique index without changing tables or account checks', async () => {
    await runTestMigrations('up');
    await expectBiddingIndex();

    await rollbackTo(BIDDING_MIGRATION);
    expect(await findBiddingIndex()).toBeNull();
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    expect(await listAuthIndexes()).toEqual(AUTH_INDEXES);
    await expectDefaultedStatusChecks();

    await runTestMigrations('up');
    await expectBiddingIndex();
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    await expectDefaultedStatusChecks();
  });

  it('rolls back and re-applies the inventory constraints migration on its own', async () => {
    await runTestMigrations('up');
    await expectInventoryConstraints();

    await rollbackTo(INVENTORY_MIGRATION);
    expect(await findItemStatusCheck()).toBeNull();
    expect(await findChassisNumberIndex()).toBeNull();
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    await expectBiddingIndex();

    await runTestMigrations('up');
    await expectInventoryConstraints();
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    await expectBiddingIndex();
  });

  it('rolls back and re-applies the cancelled payment status migration on its own', async () => {
    await runTestMigrations('up');
    await expectCancelledPaymentStatusCheck();

    await rollbackTo(CANCELLED_PAYMENT_MIGRATION);
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    await expectLegacyPaymentStatusCheck();

    await runTestMigrations('up');
    await expectCancelledPaymentStatusCheck();
  });

  it('refuses to roll back the cancelled payment status migration while a CANCELLED payment exists', async () => {
    await runTestMigrations('up');
    await rollbackTo(CANCELLED_PAYMENT_MIGRATION, { includeTarget: false });
    expect((await listAppliedMigrations())[0]).toBe(
      CANCELLED_PAYMENT_MIGRATION,
    );
    await expectCancelledPaymentStatusCheck();

    const userRes = await pool.query(
      `INSERT INTO users (user_role, email, username, password)
       VALUES ('BIDDER', 'cancelled-down@example.test', 'cancelled_down', 'hash')
       RETURNING user_id`,
    );
    const bidderId = userRes.rows[0].user_id;
    await pool.query(
      `INSERT INTO bidder (user_id, user_role, bidder_type, verification_status)
       VALUES ($1, 'BIDDER', 'INDIVIDUAL', 'VERIFIED')`,
      [bidderId],
    );
    const sellerRes = await pool.query(
      `INSERT INTO users (user_role, email, username, password)
       VALUES ('SELLER', 'cancelled-seller@example.test', 'cancelled_seller', 'hash')
       RETURNING user_id`,
    );
    const sellerId = sellerRes.rows[0].user_id;
    await pool.query(
      `INSERT INTO seller (user_id, user_role, fname, lname, national_id, department, employee_code)
       VALUES ($1, 'SELLER', 'S', 'U', '29901010000099', 'Customs', 'EMP-99')`,
      [sellerId],
    );
    const sessionRes = await pool.query(
      `INSERT INTO auction_session (start_time, end_time, deposit_amount, session_type, seller_id)
       VALUES (NOW() + INTERVAL '1 hour', NOW() + INTERVAL '2 hours', 1000, 'SINGLE_VEHICLES', $1)
       RETURNING session_id`,
      [sellerId],
    );
    const sessionId = sessionRes.rows[0].session_id;
    const lotRes = await pool.query(
      `INSERT INTO lot (lot_type) VALUES ('SINGLE') RETURNING lot_id`,
    );
    const lotId = lotRes.rows[0].lot_id;
    const listingRes = await pool.query(
      `INSERT INTO auction_listing (starting_price, min_bid_increment, lot_id, session_id)
       VALUES (5000, 100, $1, $2) RETURNING listing_id`,
      [lotId, sessionId],
    );
    const listingId = listingRes.rows[0].listing_id;
    const paymentRes = await pool.query(
      `INSERT INTO payment (payment_type, payment_status, amount, bidder_id, listing_id)
       VALUES ('FINAL_BALANCE', 'CANCELLED', 3500.00, $1, $2)
       RETURNING payment_id`,
      [bidderId, listingId],
    );

    try {
      await expect(runTestMigrations('down', { count: 1 })).rejects.toThrow();
      expect((await listAppliedMigrations())[0]).toBe(
        CANCELLED_PAYMENT_MIGRATION,
      );
      await expectCancelledPaymentStatusCheck();
    } finally {
      await pool.query('DELETE FROM payment WHERE payment_id = $1', [
        paymentRes.rows[0].payment_id,
      ]);
      await pool.query('DELETE FROM auction_listing WHERE listing_id = $1', [
        listingId,
      ]);
      await pool.query('DELETE FROM lot WHERE lot_id = $1', [lotId]);
      await pool.query('DELETE FROM auction_session WHERE session_id = $1', [
        sessionId,
      ]);
      await pool.query('DELETE FROM seller WHERE user_id = $1', [sellerId]);
      await pool.query('DELETE FROM bidder WHERE user_id = $1', [bidderId]);
      await pool.query('DELETE FROM users WHERE user_id = ANY($1::bigint[])', [
        [bidderId, sellerId],
      ]);
      await runTestMigrations('up');
    }
  });
});
