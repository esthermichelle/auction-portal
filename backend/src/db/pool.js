const { Pool } = require('pg');
const { databaseUrl } = require('../config/env');

const pool = new Pool({ connectionString: databaseUrl });

// Repositories call run(client).query(...). With no client they use the pool;
// with a client they join the caller's transaction.
const run = (client) => client || pool;

// Services wrap multi-step business operations in ONE transaction:
//   await withTransaction(async (client) => { repoA.x(..., client); repoB.y(..., client); });
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, run, withTransaction };
