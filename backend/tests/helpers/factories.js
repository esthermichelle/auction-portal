import { pool } from '../../src/db/pool.js';

let seq = 0;

function nextId() {
  seq += 1;
  return seq;
}

export async function createAdmin(overrides = {}, client = pool) {
  const n = nextId();
  const {
    email = `admin-${n}@example.test`,
    username = `admin_${n}`,
    password = 'hashed-password-placeholder',
    accountStatus = 'ACTIVE',
    fname = 'Admin',
    lname = `User${n}`,
    nationalId = `2900101${String(n).padStart(7, '0')}`,
    department = 'Oversight',
  } = overrides;

  const userRes = await client.query(
    `INSERT INTO users (user_role, email, username, password, account_status)
     VALUES ('ADMIN', $1, $2, $3, $4)
     RETURNING user_id`,
    [email, username, password, accountStatus],
  );
  const userId = userRes.rows[0].user_id;

  await client.query(
    `INSERT INTO admin (user_id, user_role, fname, lname, national_id, department)
     VALUES ($1, 'ADMIN', $2, $3, $4, $5)`,
    [userId, fname, lname, nationalId, department],
  );

  return { userId, email, userRole: 'ADMIN' };
}

export async function createSeller(overrides = {}, client = pool) {
  const n = nextId();
  const {
    email = `seller-${n}@example.test`,
    username = `seller_${n}`,
    password = 'hashed-password-placeholder',
    accountStatus = 'ACTIVE',
    fname = 'Seller',
    lname = `User${n}`,
    nationalId = `2910101${String(n).padStart(7, '0')}`,
    department = 'Customs',
    employeeCode = `EMP-${n}`,
  } = overrides;

  const userRes = await client.query(
    `INSERT INTO users (user_role, email, username, password, account_status)
     VALUES ('SELLER', $1, $2, $3, $4)
     RETURNING user_id`,
    [email, username, password, accountStatus],
  );
  const userId = userRes.rows[0].user_id;

  await client.query(
    `INSERT INTO seller (
       user_id, user_role, fname, lname, national_id, department, employee_code
     )
     VALUES ($1, 'SELLER', $2, $3, $4, $5, $6)`,
    [userId, fname, lname, nationalId, department, employeeCode],
  );

  return { userId, email, userRole: 'SELLER' };
}

export async function createBidder(overrides = {}, client = pool) {
  const n = nextId();
  const {
    email = `bidder-${n}@example.test`,
    username = `bidder_${n}`,
    password = 'hashed-password-placeholder',
    accountStatus = 'ACTIVE',
    bidderType = 'INDIVIDUAL',
    verificationStatus = 'VERIFIED',
    fname = 'Bidder',
    lname = `User${n}`,
    nationalId = `2920101${String(n).padStart(7, '0')}`,
    companyName = `Trading Co ${n}`,
    commercialRegisterNo = `CR-${n}`,
    taxRegisterNo = `TR-${n}`,
    taxCardExpiryDate = '2030-12-31',
  } = overrides;

  const userRes = await client.query(
    `INSERT INTO users (user_role, email, username, password, account_status)
     VALUES ('BIDDER', $1, $2, $3, $4)
     RETURNING user_id`,
    [email, username, password, accountStatus],
  );
  const userId = userRes.rows[0].user_id;

  await client.query(
    `INSERT INTO bidder (user_id, user_role, bidder_type, verification_status)
     VALUES ($1, 'BIDDER', $2, $3)`,
    [userId, bidderType, verificationStatus],
  );

  if (bidderType === 'INDIVIDUAL') {
    await client.query(
      `INSERT INTO individual_bidder (user_id, bidder_type, fname, lname, national_id)
       VALUES ($1, 'INDIVIDUAL', $2, $3, $4)`,
      [userId, fname, lname, nationalId],
    );
  } else if (bidderType === 'DEALER') {
    await client.query(
      `INSERT INTO dealer_bidder (
         user_id, bidder_type, company_name, commercial_register_no, tax_register_no, tax_card_expiry_date
       )
       VALUES ($1, 'DEALER', $2, $3, $4, $5)`,
      [
        userId,
        companyName,
        commercialRegisterNo,
        taxRegisterNo,
        taxCardExpiryDate,
      ],
    );
  }

  return { userId, email, userRole: 'BIDDER', bidderType };
}

export async function createStorageSite(overrides = {}, client = pool) {
  const n = nextId();
  const { yardName = `Yard ${n}`, location = `Alexandria Port ${n}` } =
    overrides;

  const { rows } = await client.query(
    `INSERT INTO storage_site (yard_name, location)
     VALUES ($1, $2)
     RETURNING yard_id`,
    [yardName, location],
  );

  return { yardId: rows[0].yard_id };
}

export async function createGovernmentBody(overrides = {}, client = pool) {
  const n = nextId();
  const {
    bodyName = `Ministry ${n}`,
    contactInformation = `contact-${n}@gov.eg`,
  } = overrides;

  const { rows } = await client.query(
    `INSERT INTO government_body (body_name, contact_information)
     VALUES ($1, $2)
     RETURNING body_id`,
    [bodyName, contactInformation],
  );

  return { bodyId: rows[0].body_id };
}

export async function createLot(overrides = {}, client = pool) {
  const { lotType = 'SINGLE', lotStatus = 'AVAILABLE' } = overrides;

  const { rows } = await client.query(
    `INSERT INTO lot (lot_type, lot_status)
     VALUES ($1, $2)
     RETURNING lot_id`,
    [lotType, lotStatus],
  );

  return { lotId: rows[0].lot_id };
}

export async function createItem(overrides = {}, client = pool) {
  const n = nextId();
  const yardId = overrides.yardId ?? (await createStorageSite({}, client)).yardId;
  const lotId = overrides.lotId ?? (await createLot({}, client)).lotId;
  const {
    itemType = 'CAR',
    description = `Asset item ${n}`,
    bodyId = null,
  } = overrides;

  const { rows } = await client.query(
    `INSERT INTO item (item_type, description, yard_id, lot_id, body_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING item_id`,
    [itemType, description, yardId, lotId, bodyId],
  );

  return { itemId: rows[0].item_id, itemType, yardId, lotId, bodyId };
}

export async function createSession(overrides = {}, client = pool) {
  const sellerId =
    overrides.sellerId ?? (await createSeller({}, client)).userId;
  const {
    startTime = '2026-01-01T10:00:00Z',
    endTime = '2026-01-02T10:00:00Z',
    sessionStatus = 'DRAFT',
    depositAmount = '5000.00',
    sessionType = 'SINGLE_VEHICLES',
  } = overrides;

  const { rows } = await client.query(
    `INSERT INTO auction_session (
       start_time, end_time, session_status, deposit_amount, session_type, seller_id
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING session_id`,
    [startTime, endTime, sessionStatus, depositAmount, sessionType, sellerId],
  );

  return { sessionId: rows[0].session_id, sellerId };
}

export async function createListing(overrides = {}, client = pool) {
  const lotId = overrides.lotId ?? (await createLot({}, client)).lotId;
  const sessionId =
    overrides.sessionId ?? (await createSession({}, client)).sessionId;
  const {
    startingPrice = '10000.00',
    minBidIncrement = '500.00',
    listingStatus = 'SCHEDULED',
  } = overrides;

  const { rows } = await client.query(
    `INSERT INTO auction_listing (
       starting_price, min_bid_increment, listing_status, lot_id, session_id
     )
     VALUES ($1, $2, $3, $4, $5)
     RETURNING listing_id`,
    [startingPrice, minBidIncrement, listingStatus, lotId, sessionId],
  );

  return { listingId: rows[0].listing_id, lotId, sessionId };
}
