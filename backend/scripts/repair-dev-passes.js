import { randomBytes } from 'node:crypto';
import { env } from '../src/config/env.js';
import { pool, withTransaction } from '../src/db/pool.js';
import { verifyReleasePassParamsSchema } from '../src/modules/release-passes/release-passes.schema.js';

try {
  const host = new URL(env.databaseUrl).hostname;
  if (env.nodeEnv !== 'development' || !['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    throw new Error('Local development only.');
  }
  const changes = await withTransaction(async (client) => {
    const { rows: [db] } = await client.query('SELECT current_database() AS name, inet_server_addr() AS host');
    if (db.name !== 'auction_portal' || !['127.0.0.1', '::1'].includes(db.host)) {
      throw new Error('Expected the local auction_portal database.');
    }
    const changed = [];
    for (const oldCode of ['RP-DEV-2026-0001', 'RP-DEV-2026-0002']) {
      const code = 'RP-' + randomBytes(6).toString('hex').toUpperCase();
      verifyReleasePassParamsSchema.parse({ code });
      const { rows } = await client.query(
        `UPDATE release_pass SET release_pass_code = $1
         WHERE release_pass_code = $2 RETURNING listing_id`, [code, oldCode]);
      if (rows.length) changed.push(rows[0].listing_id);
    }
    return changed;
  });
  console.log(changes.length ? 'Updated passes for listings ' + changes.join(', ') : 'No legacy demo passes found.');
} catch (error) {
  console.error('Repair failed.', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
