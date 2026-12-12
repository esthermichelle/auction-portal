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
  'users',
];

describe('SQL migrations (up -> down -> up)', () => {
  afterAll(async () => {
    await runTestMigrations('up');
    await pool.end();
  });

  it('applies cleanly, rolls back every table, and re-applies cleanly', async () => {
    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);

    await runTestMigrations('down');
    expect(await listPublicTables()).toEqual([]);

    await runTestMigrations('up');
    expect(await listPublicTables()).toEqual(EXPECTED_TABLES);
  });
});
