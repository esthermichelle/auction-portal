// Applies backend/migrations/*.sql in filename order, once each. Usage: npm run migrate
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
require('dotenv').config();

(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const dir = path.join(__dirname, '..', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    const done = await client.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [f]);
    if (done.rowCount) { console.log('skip ', f); continue; }
    await client.query(fs.readFileSync(path.join(dir, f), 'utf8')); // each file has its own BEGIN/COMMIT
    await client.query('INSERT INTO schema_migrations(filename) VALUES ($1)', [f]);
    console.log('apply', f);
  }
  await client.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
