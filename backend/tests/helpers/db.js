import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';
import { pool } from '../../src/db/pool.js';
import { assertTestDatabase } from './db-guard.js';

export { assertTestDatabase };

const MIGRATIONS_DIR = fileURLToPath(
  new URL('../../migrations', import.meta.url),
);
export const MIGRATIONS_TABLE = 'pgmigrations';

const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: (msg) => console.error(msg),
};

export async function runTestMigrations(direction = 'up', { count } = {}) {
  const client = await pool.connect();
  let runError;

  try {
    await assertTestDatabase(client);

    const migrationCount =
      count ?? (direction === 'down' ? Number.POSITIVE_INFINITY : undefined);

    return await runner({
      dbClient: client,
      dir: path.resolve(MIGRATIONS_DIR),
      direction,
      migrationsTable: MIGRATIONS_TABLE,
      count: migrationCount,
      logger: silentLogger,
    });
  } catch (err) {
    runError = err;
    throw err;
  } finally {
    // A failed migration leaves this connection inside an aborted transaction
    // and still holding node-pg-migrate's session advisory lock, so destroy it
    // (release(err)) instead of handing it back to the pool for later queries.
    client.release(runError);
  }
}

export async function listPublicTables(client = pool) {
  const { rows } = await client.query(
    `SELECT tablename
     FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename <> $1
     ORDER BY tablename`,
    [MIGRATIONS_TABLE],
  );

  return rows.map((row) => row.tablename);
}

export async function resetDatabase() {
  const client = await pool.connect();

  try {
    await assertTestDatabase(client);
    const tables = await listPublicTables(client);

    if (tables.length === 0) {
      return;
    }

    const quotedTables = tables
      .map((name) => `"${name.replaceAll('"', '""')}"`)
      .join(', ');

    await client.query(
      `TRUNCATE TABLE ${quotedTables} RESTART IDENTITY CASCADE`,
    );
  } finally {
    client.release();
  }
}
