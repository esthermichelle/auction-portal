import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));

const { pool, withTransaction } = await import('../src/db/pool.js');
// Reusable function to create a user
async function createUser(client, role, email, username, hashedPassword) {
  const result = await client.query(
    `INSERT INTO users
         (user_role, email, username, password)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING
         RETURNING user_id`,
    [role, email, username, hashedPassword],
  );

  if (result.rows.length > 0) {
    return result.rows[0].user_id;
  }

  const existingUser = await client.query(
    `SELECT user_id, user_role FROM users WHERE email = $1`,
    [email],
  );
  if (
    existingUser.rows.length === 0 ||
    existingUser.rows[0].user_role !== role
  ) {
    throw new Error('Existing user does not match expected role');
  }
  return existingUser.rows[0].user_id;
}

async function createBidder(client, userId, bidderType) {
  await client.query(
    `INSERT INTO bidder
         (user_id, bidder_type, verification_status)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO NOTHING`,
    [userId, bidderType, 'VERIFIED'],
  );

  const result = await client.query(
    `SELECT bidder_type, verification_status FROM bidder WHERE user_id = $1`,
    [userId],
  );

  if (
    result.rows.length === 0 ||
    result.rows[0].bidder_type !== bidderType ||
    result.rows[0].verification_status !== 'VERIFIED'
  ) {
    throw new Error('Existing bidder does not match expected data');
  }
}
try {
  const { env } = await import('../src/config/env.js');
  if (env.nodeEnv === 'production') {
    throw new Error('Seeding is not allowed in production');
  }
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  const sellerPassword = process.env.SEED_SELLER_PASSWORD;

  if (!adminPassword || !sellerPassword) {
    throw new Error('Seed passwords are required');
  }
  const adminHash = await bcrypt.hash(adminPassword, 12);
  const sellerHash = await bcrypt.hash(sellerPassword, 12);
  const bidderPassword = process.env.SEED_BIDDER_PASSWORD;

  if (!bidderPassword) {
    throw new Error('SEED_BIDDER_PASSWORD is required');
  }

  const bidder1Hash = await bcrypt.hash(bidderPassword, 12);
  const bidder2Hash = await bcrypt.hash(bidderPassword, 12);
  const dealerHash = await bcrypt.hash(bidderPassword, 12);
  await withTransaction(async (client) => {
    const adminId = await createUser(
      client,
      'ADMIN',
      process.env.SEED_ADMIN_EMAIL || 'admin@example.com',
      process.env.SEED_ADMIN_USERNAME || 'admin',
      adminHash,
    );

    await client.query(
      `INSERT INTO admin(user_id, fname, lname, national_id, department)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (user_id) DO NOTHING`,
      [adminId, 'Test', 'Admin', 'TEST-ADMIN-001', 'Administration'],
    );

    const sellerId = await createUser(
      client,
      'SELLER',
      'seller@example.com',
      'seller',
      sellerHash,
    );
    await client.query(
      `INSERT INTO seller
             (user_id, fname, lname, national_id,
              department, employee_code)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (user_id) DO NOTHING`,
      [sellerId, 'Test', 'Seller', 'TEST-SELLER-001', 'Sales', 'EMP-001'],
    );

    const bidder1Id = await createUser(
      client,
      'BIDDER',
      'bidder1@example.com',
      'bidder1',
      bidder1Hash,
    );

    await createBidder(client, bidder1Id, 'INDIVIDUAL');

    await client.query(
      `INSERT INTO individual_bidder
            (user_id, fname, lname, national_id)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id) DO NOTHING`,
      [bidder1Id, 'Ahmed', 'Test', 'TEST-BIDDER-001'],
    );
    const bidder2Id = await createUser(
      client,
      'BIDDER',
      'bidder2@example.com',
      'bidder2',
      bidder2Hash,
    );
    await createBidder(client, bidder2Id, 'INDIVIDUAL');
    await client.query(
      `INSERT INTO individual_bidder
            (user_id, fname, lname, national_id)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id) DO NOTHING`,
      [bidder2Id, 'Sara', 'Test', 'TEST-BIDDER-002'],
    );

    const dealerId = await createUser(
      client,
      'BIDDER',
      'dealer@example.com',
      'dealer',
      dealerHash,
    );
    await createBidder(client, dealerId, 'DEALER');
    await client.query(
      `INSERT INTO dealer_bidder
            (user_id, company_name, commercial_register_no,
            tax_register_no, tax_card_expiry_date)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (user_id) DO NOTHING`,
      [
        dealerId,
        'Test Motors Company',
        'TEST-CR-001',
        'TEST-TAX-001',
        '2099-12-31',
      ],
    );
  });
  console.log('All five users seeded successfully');
} catch (err) {
  console.error('Seeding failed:', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
