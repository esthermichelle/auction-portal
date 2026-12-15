import { describe, expect, it } from 'vitest';
import { assertTestDatabase } from '../helpers/db-guard.js';

function fakeClient(dbName) {
  return {
    async query() {
      return { rows: [{ db_name: dbName }] };
    },
  };
}

describe('assertTestDatabase', () => {
  it('accepts database names ending in _test when NODE_ENV is test', async () => {
    await expect(
      assertTestDatabase(fakeClient('Auction_test'), 'test'),
    ).resolves.toBe('Auction_test');

    await expect(
      assertTestDatabase(fakeClient('auction_portal_test'), 'test'),
    ).resolves.toBe('auction_portal_test');
  });

  it('rejects non-test NODE_ENV even when the database name ends in _test', async () => {
    await expect(
      assertTestDatabase(fakeClient('Auction_test'), 'development'),
    ).rejects.toThrow(/NODE_ENV="development"/);

    await expect(
      assertTestDatabase(fakeClient('Auction_test'), 'production'),
    ).rejects.toThrow(/NODE_ENV="production"/);
  });

  it('rejects databases whose name does not end in _test', async () => {
    await expect(
      assertTestDatabase(fakeClient('auction_portal'), 'test'),
    ).rejects.toThrow(/Refusing to touch database "auction_portal"/);

    await expect(
      assertTestDatabase(fakeClient('postgres'), 'test'),
    ).rejects.toThrow(/ending in "_test"/);
  });
});
