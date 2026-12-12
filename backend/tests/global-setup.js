import { pool } from '../src/db/pool.js';
import { runTestMigrations } from './helpers/db.js';

export default async function globalSetup() {
  try {
    await runTestMigrations('up');
  } finally {
    await pool.end();
  }
}
