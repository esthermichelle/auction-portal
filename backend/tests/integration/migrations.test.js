import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { listPublicTables, runTestMigrations } from '../helpers/db.js';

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

describe('SQL migrations (up -> down -> up)', () => {
  afterAll(async () => {
    await runTestMigrations('up');
    await pool.end();
  });

  it('applies cleanly, rolls back every table, and re-applies cleanly', async () => {
    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    expect(await listAuthIndexes()).toEqual(AUTH_INDEXES);

    await runTestMigrations('down');
    expect(await listPublicTables()).toEqual([]);
    expect(await listAuthIndexes()).toEqual([]);

    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    expect(await listAuthIndexes()).toEqual(AUTH_INDEXES);
  });

  it('rolls back and re-applies the auth sessions migration cleanly on its own', async () => {
    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    expect(await listAuthIndexes()).toEqual(AUTH_INDEXES);

    // count: 2 because add-defaulted-account-status now sits on top of the
    // auth sessions migration and must be rolled back first.
    await runTestMigrations('down', { count: 2 });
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

    await runTestMigrations('down', { count: 1 });
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
    await expectLegacyStatusChecks();

    await runTestMigrations('up');
    await expectDefaultedStatusChecks();
  });

  it('refuses to roll back the DEFAULTED migration while a DEFAULTED user exists', async () => {
    await runTestMigrations('up');
    const { rows } = await pool.query(
      `INSERT INTO users (user_role, email, username, password, account_status)
       VALUES ('BIDDER', 'defaulted-down@example.test', 'defaulted_down', 'hash', 'DEFAULTED')
       RETURNING user_id`,
    );

    try {
      // The down migration must fail loudly instead of silently rewriting the
      // user's status; node-pg-migrate rolls the failed migration back.
      await expect(runTestMigrations('down', { count: 1 })).rejects.toThrow();
      await expectDefaultedStatusChecks();
    } finally {
      await pool.query(`DELETE FROM users WHERE user_id = $1`, [
        rows[0].user_id,
      ]);
    }
  });
});
