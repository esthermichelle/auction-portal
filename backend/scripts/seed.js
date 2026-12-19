import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from '../src/db/pool.js';
import { hashPassword } from '../src/modules/auth/password.utils.js';

const TRUNCATE_SQL = `
  TRUNCATE TABLE
    session_log,
    user_log,
    audit_log,
    release_pass,
    payment,
    bid,
    auction_listing,
    participates_in,
    monitors,
    auction_session,
    scrap,
    car,
    item,
    lot,
    storage_site,
    government_body,
    user_sessions,
    dealer_bidder,
    individual_bidder,
    bidder,
    seller,
    admin,
    users
  RESTART IDENTITY CASCADE
`;

function requireSeedPassword(envVarName) {
  const value = process.env[envVarName];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${envVarName} is required in .env to run the dev seeder`);
  }
  if (value.length > 128) {
    throw new Error(`${envVarName} must not exceed 128 characters`);
  }
  return value;
}

async function assertSafeDevDatabase(client, nodeEnv) {
  if (nodeEnv === 'production' || nodeEnv === 'test') {
    throw new Error(
      `Refusing to seed when NODE_ENV="${nodeEnv}" (development only)`,
    );
  }

  const { rows } = await client.query(
    'SELECT current_database() AS database_name',
  );
  const dbName = rows[0]?.database_name ?? '';
  if (!dbName || dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to truncate/seed database "${dbName}" (cannot target *_test)`,
    );
  }
  return dbName;
}

async function insertUser(
  client,
  { role, email, username, passwordHash, accountStatus = 'ACTIVE' },
) {
  const { rows } = await client.query(
    `INSERT INTO users (user_role, email, username, password, account_status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING user_id`,
    [role, email.toLowerCase(), username, passwordHash, accountStatus],
  );
  return rows[0].user_id;
}

async function insertAdminAccount(client, user, passwordHash) {
  const userId = await insertUser(client, {
    role: 'ADMIN',
    email: user.email,
    username: user.username,
    passwordHash,
  });
  await client.query(
    `INSERT INTO admin (user_id, user_role, fname, minit, lname, national_id, department)
     VALUES ($1, 'ADMIN', $2, $3, $4, $5, $6)`,
    [
      userId,
      user.fname,
      user.minit ?? null,
      user.lname,
      user.nationalId,
      user.department,
    ],
  );
  return userId;
}

async function insertSellerAccount(client, user, passwordHash) {
  const userId = await insertUser(client, {
    role: 'SELLER',
    email: user.email,
    username: user.username,
    passwordHash,
  });
  await client.query(
    `INSERT INTO seller (
       user_id, user_role, fname, minit, lname, national_id, department, employee_code
     )
     VALUES ($1, 'SELLER', $2, $3, $4, $5, $6, $7)`,
    [
      userId,
      user.fname,
      user.minit ?? null,
      user.lname,
      user.nationalId,
      user.department,
      user.employeeCode,
    ],
  );
  return userId;
}

async function insertIndividualBidderAccount(client, user, passwordHash) {
  const userId = await insertUser(client, {
    role: 'BIDDER',
    email: user.email,
    username: user.username,
    passwordHash,
    accountStatus: user.accountStatus ?? 'ACTIVE',
  });
  await client.query(
    `INSERT INTO bidder (user_id, user_role, bidder_type, verification_status)
     VALUES ($1, 'BIDDER', 'INDIVIDUAL', $2)`,
    [userId, user.verificationStatus],
  );
  await client.query(
    `INSERT INTO individual_bidder (user_id, bidder_type, fname, minit, lname, national_id)
     VALUES ($1, 'INDIVIDUAL', $2, $3, $4, $5)`,
    [userId, user.fname, user.minit ?? null, user.lname, user.nationalId],
  );
  return userId;
}

async function insertDealerBidderAccount(client, user, passwordHash) {
  const userId = await insertUser(client, {
    role: 'BIDDER',
    email: user.email,
    username: user.username,
    passwordHash,
    accountStatus: user.accountStatus ?? 'ACTIVE',
  });
  await client.query(
    `INSERT INTO bidder (user_id, user_role, bidder_type, verification_status)
     VALUES ($1, 'BIDDER', 'DEALER', $2)`,
    [userId, user.verificationStatus],
  );
  await client.query(
    `INSERT INTO dealer_bidder (
       user_id, bidder_type, company_name, commercial_register_no,
       tax_register_no, tax_card_expiry_date
     )
     VALUES ($1, 'DEALER', $2, $3, $4, $5)`,
    [
      userId,
      user.companyName,
      user.commercialRegisterNo,
      user.taxRegisterNo,
      user.taxCardExpiryDate,
    ],
  );
  return userId;
}

async function insertUserAudit(
  client,
  {
    actorType = 'ADMIN',
    adminId = null,
    actionType,
    description = null,
    targetUserId,
    previousAccountStatus = null,
    newAccountStatus = null,
    timestampOffset = '0 seconds',
  },
) {
  const { rows } = await client.query(
    `INSERT INTO audit_log (
       log_type, actor_type, action_type, action_timestamp, action_description, admin_id
     )
     VALUES ('USER', $1, $2, NOW() + $3::interval, $4, $5)
     RETURNING log_id`,
    [actorType, actionType, timestampOffset, description, adminId],
  );
  await client.query(
    `INSERT INTO user_log (
       log_id, log_type, previous_account_status, new_account_status, target_user_id
     )
     VALUES ($1, 'USER', $2, $3, $4)`,
    [rows[0].log_id, previousAccountStatus, newAccountStatus, targetUserId],
  );
}

async function insertSessionAudit(
  client,
  {
    actorType = 'ADMIN',
    adminId = null,
    actionType,
    description = null,
    sessionId,
    previousSessionStatus = null,
    newSessionStatus = null,
    timestampOffset = '0 seconds',
  },
) {
  const { rows } = await client.query(
    `INSERT INTO audit_log (
       log_type, actor_type, action_type, action_timestamp, action_description, admin_id
     )
     VALUES ('SESSION', $1, $2, NOW() + $3::interval, $4, $5)
     RETURNING log_id`,
    [actorType, actionType, timestampOffset, description, adminId],
  );
  await client.query(
    `INSERT INTO session_log (
       log_id, log_type, previous_session_status, new_session_status, session_id
     )
     VALUES ($1, 'SESSION', $2, $3, $4)`,
    [rows[0].log_id, previousSessionStatus, newSessionStatus, sessionId],
  );
}

async function insertStorageSite(client, { yardName, location }) {
  const { rows } = await client.query(
    `INSERT INTO storage_site (yard_name, location)
     VALUES ($1, $2)
     RETURNING yard_id`,
    [yardName, location],
  );
  return rows[0].yard_id;
}

async function insertGovernmentBody(client, { bodyName, contactInformation }) {
  const { rows } = await client.query(
    `INSERT INTO government_body (body_name, contact_information)
     VALUES ($1, $2)
     RETURNING body_id`,
    [bodyName, contactInformation],
  );
  return rows[0].body_id;
}

async function insertLotWithItems(
  client,
  { lotType, lotStatus = 'AVAILABLE', yardId, items },
) {
  const { rows } = await client.query(
    `INSERT INTO lot (lot_type, lot_status)
     VALUES ($1, $2)
     RETURNING lot_id`,
    [lotType, lotStatus],
  );
  const lotId = rows[0].lot_id;

  for (const item of items) {
    const itemRes = await client.query(
      `INSERT INTO item (
         item_type, description, photo_url, item_status, body_id, yard_id, lot_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING item_id`,
      [
        item.itemType,
        item.description,
        item.photoUrl ?? null,
        item.itemStatus ?? 'IN_YARD',
        item.bodyId ?? null,
        yardId,
        lotId,
      ],
    );
    const itemId = itemRes.rows[0].item_id;

    if (item.itemType === 'CAR') {
      await client.query(
        `INSERT INTO car (item_id, item_type, chassis_number, engine_cc, condition)
         VALUES ($1, 'CAR', $2, $3, $4)`,
        [
          itemId,
          item.chassisNumber,
          item.engineCc ?? null,
          item.condition ?? null,
        ],
      );
    } else {
      await client.query(
        `INSERT INTO scrap (item_id, item_type, material_type, estimated_weight)
         VALUES ($1, 'SCRAP', $2, $3)`,
        [itemId, item.materialType, item.estimatedWeight],
      );
    }
  }

  return lotId;
}

async function insertAuctionSession(
  client,
  {
    startOffset,
    endOffset,
    sessionStatus,
    depositAmount,
    sessionType,
    sellerId,
  },
) {
  const { rows } = await client.query(
    `INSERT INTO auction_session (
       start_time, end_time, session_status, deposit_amount, session_type, seller_id
     )
     VALUES (
       NOW() + $1::interval,
       NOW() + $2::interval,
       $3,
       $4,
       $5,
       $6
     )
     RETURNING session_id`,
    [startOffset, endOffset, sessionStatus, depositAmount, sessionType, sellerId],
  );
  return rows[0].session_id;
}

async function insertAuctionListing(
  client,
  {
    lotId,
    sessionId,
    startingPrice,
    minBidIncrement,
    listingStatus,
    winnerBidderId = null,
    winningPrice = null,
    winOffset = null,
    approvedBySellerId = null,
    approvalOffset = null,
    approvalStatus = null,
  },
) {
  const { rows } = await client.query(
    `INSERT INTO auction_listing (
       starting_price,
       min_bid_increment,
       listing_status,
       lot_id,
       session_id,
       winner_bidder_id,
       winning_price,
       win_date,
       approved_by_seller_id,
       approval_date,
       approval_status
     )
     VALUES (
       $1,
       $2,
       $3,
       $4,
       $5,
       $6,
       $7,
       CASE WHEN $8::interval IS NULL THEN NULL ELSE NOW() + $8::interval END,
       $9,
       CASE WHEN $10::interval IS NULL THEN NULL ELSE NOW() + $10::interval END,
       $11
     )
     RETURNING listing_id`,
    [
      startingPrice,
      minBidIncrement,
      listingStatus,
      lotId,
      sessionId,
      winnerBidderId,
      winningPrice,
      winOffset,
      approvedBySellerId,
      approvalOffset,
      approvalStatus,
    ],
  );
  return rows[0].listing_id;
}

async function registerParticipantWithDeposit(
  client,
  {
    bidderId,
    sessionId,
    amount,
    refundStatus = 'HELD',
    registerOffset = '-1 day',
    refCode,
  },
) {
  await client.query(
    `INSERT INTO participates_in (bidder_id, session_id, register_date, refund_status)
     VALUES ($1, $2, NOW() + $3::interval, $4)`,
    [bidderId, sessionId, registerOffset, refundStatus],
  );

  await client.query(
    `INSERT INTO payment (
       payment_type,
       payment_status,
       transaction_reference,
       amount,
       payment_method,
       payment_date,
       bidder_id,
       session_id
     )
     VALUES ('DEPOSIT', 'PAID', $1, $2, 'SIMULATED', NOW() + $3::interval, $4, $5)`,
    [refCode, amount, registerOffset, bidderId, sessionId],
  );
}

async function insertBid(
  client,
  { listingId, bidderId, amount, offset = '-1 hour' },
) {
  await client.query(
    `INSERT INTO bid (bid_amount, bid_timestamp, bidder_id, listing_id)
     VALUES ($1, NOW() + $2::interval, $3, $4)`,
    [amount, offset, bidderId, listingId],
  );
}

async function insertInstallmentPayment(
  client,
  {
    paymentType,
    paymentStatus,
    amount,
    dueOffset,
    bidderId,
    listingId,
    paymentOffset = null,
    refCode = null,
  },
) {
  await client.query(
    `INSERT INTO payment (
       payment_type,
       payment_status,
       transaction_reference,
       amount,
       payment_method,
       payment_date,
       due_date,
       bidder_id,
       listing_id
     )
     VALUES (
       $1,
       $2,
       $3,
       $4,
       CASE WHEN $5::interval IS NULL THEN NULL ELSE 'SIMULATED' END,
       CASE WHEN $5::interval IS NULL THEN NULL ELSE NOW() + $5::interval END,
       NOW() + $6::interval,
       $7,
       $8
     )`,
    [
      paymentType,
      paymentStatus,
      refCode,
      amount,
      paymentOffset,
      dueOffset,
      bidderId,
      listingId,
    ],
  );
}

async function insertReleasePass(
  client,
  { code, sellerId, listingId, issueOffset = '-1 day' },
) {
  await client.query(
    `INSERT INTO release_pass (
       release_pass_code, issue_date, release_status, seller_id, listing_id
     )
     VALUES ($1, NOW() + $2::interval, 'ISSUED', $3, $4)`,
    [code, issueOffset, sellerId, listingId],
  );
}

async function seedUsers(client, hashes) {
  const adminId = await insertAdminAccount(
    client,
    {
      email: 'admin@auction.gov.eg',
      username: 'admin_gags',
      fname: 'Khaled',
      minit: 'M',
      lname: 'El-Masry',
      nationalId: '28503150100101',
      department: 'General Authority Oversight',
    },
    hashes.admin,
  );
  await insertUserAudit(client, {
    actorType: 'SYSTEM',
    adminId: null,
    actionType: 'BOOTSTRAP_ADMIN',
    description: 'Initial development administrator bootstrap',
    targetUserId: adminId,
    previousAccountStatus: null,
    newAccountStatus: 'ACTIVE',
    timestampOffset: '-30 days',
  });

  const seller1Id = await insertSellerAccount(
    client,
    {
      email: 'seller@auction.gov.eg',
      username: 'seller_customs',
      fname: 'Tarek',
      minit: 'A',
      lname: 'Hassan',
      nationalId: '28807120100202',
      department: 'Alexandria Customs Disposal',
      employeeCode: 'GAGS-101',
    },
    hashes.seller,
  );
  await insertUserAudit(client, {
    adminId,
    actionType: 'CREATE_SELLER',
    description: 'Provisioned primary customs auction seller',
    targetUserId: seller1Id,
    previousAccountStatus: null,
    newAccountStatus: 'ACTIVE',
    timestampOffset: '-25 days',
  });

  const seller2Id = await insertSellerAccount(
    client,
    {
      email: 'seller2@auction.gov.eg',
      username: 'seller_ports',
      fname: 'Mona',
      minit: null,
      lname: 'Ibrahim',
      nationalId: '29004220100303',
      department: 'Suez & Cairo Depots',
      employeeCode: 'GAGS-102',
    },
    hashes.seller,
  );
  await insertUserAudit(client, {
    adminId,
    actionType: 'CREATE_SELLER',
    description: 'Provisioned secondary regional depot seller',
    targetUserId: seller2Id,
    previousAccountStatus: null,
    newAccountStatus: 'ACTIVE',
    timestampOffset: '-24 days',
  });

  const bidder1Id = await insertIndividualBidderAccount(
    client,
    {
      email: 'bidder1@example.com',
      username: 'bidder_ahmed',
      fname: 'Ahmed',
      minit: 'S',
      lname: 'Mahmoud',
      nationalId: '29301150100404',
      verificationStatus: 'VERIFIED',
    },
    hashes.bidder,
  );
  await insertUserAudit(client, {
    adminId,
    actionType: 'APPROVE_BIDDER_VERIFICATION',
    description: 'National ID verified against civil registry',
    targetUserId: bidder1Id,
    timestampOffset: '-20 days',
  });

  const bidder2Id = await insertIndividualBidderAccount(
    client,
    {
      email: 'bidder2@example.com',
      username: 'bidder_sara',
      fname: 'Sara',
      minit: 'N',
      lname: 'Adel',
      nationalId: '29509080100505',
      verificationStatus: 'VERIFIED',
    },
    hashes.bidder,
  );
  await insertUserAudit(client, {
    adminId,
    actionType: 'APPROVE_BIDDER_VERIFICATION',
    description: 'National ID verified against civil registry',
    targetUserId: bidder2Id,
    timestampOffset: '-19 days',
  });

  const pendingBidderId = await insertIndividualBidderAccount(
    client,
    {
      email: 'pending.bidder@example.com',
      username: 'bidder_pending',
      fname: 'Youssef',
      minit: null,
      lname: 'Fathy',
      nationalId: '29706010100606',
      verificationStatus: 'PENDING',
    },
    hashes.bidder,
  );

  const rejectedBidderId = await insertIndividualBidderAccount(
    client,
    {
      email: 'rejected.bidder@example.com',
      username: 'bidder_rejected',
      fname: 'Nour',
      minit: null,
      lname: 'Samir',
      nationalId: '29611190100707',
      verificationStatus: 'REJECTED',
    },
    hashes.bidder,
  );
  await insertUserAudit(client, {
    adminId,
    actionType: 'REJECT_BIDDER_VERIFICATION',
    description: 'National ID scan is blurry; please resubmit a clear copy.',
    targetUserId: rejectedBidderId,
    timestampOffset: '-7 days',
  });

  const dealer1Id = await insertDealerBidderAccount(
    client,
    {
      email: 'dealer@example.com',
      username: 'dealer_nile',
      companyName: 'Nile Delta Motors & Metals Co.',
      commercialRegisterNo: 'CR-EGY-44810',
      taxRegisterNo: 'TR-EGY-902311',
      taxCardExpiryDate: '2029-12-31',
      verificationStatus: 'VERIFIED',
    },
    hashes.bidder,
  );
  await insertUserAudit(client, {
    adminId,
    actionType: 'APPROVE_BIDDER_VERIFICATION',
    description: 'Commercial register and tax card verified',
    targetUserId: dealer1Id,
    timestampOffset: '-18 days',
  });

  const expiredDealerId = await insertDealerBidderAccount(
    client,
    {
      email: 'expired.dealer@example.com',
      username: 'dealer_expired',
      companyName: 'Red Sea Salvage Trading LLC',
      commercialRegisterNo: 'CR-EGY-55920',
      taxRegisterNo: 'TR-EGY-771204',
      taxCardExpiryDate: '2025-01-15',
      verificationStatus: 'EXPIRED',
    },
    hashes.bidder,
  );

  const defaultedBidderId = await insertIndividualBidderAccount(
    client,
    {
      email: 'defaulted.bidder@example.com',
      username: 'bidder_defaulted',
      fname: 'Hany',
      minit: 'R',
      lname: 'Gamal',
      nationalId: '29108200100808',
      verificationStatus: 'VERIFIED',
      accountStatus: 'DEFAULTED',
    },
    hashes.bidder,
  );

  return {
    adminId,
    seller1Id,
    seller2Id,
    bidder1Id,
    bidder2Id,
    pendingBidderId,
    rejectedBidderId,
    dealer1Id,
    expiredDealerId,
    defaultedBidderId,
  };
}

async function seedReferenceData(client) {
  const alexYardId = await insertStorageSite(client, {
    yardName: 'Alexandria Port Customs Yard',
    location: 'Gate 14, Western Harbour, Alexandria',
  });
  const cairoYardId = await insertStorageSite(client, {
    yardName: 'Cairo Nasr City Central Depot',
    location: 'Al-Nasr Road, Sector 4, Nasr City, Cairo',
  });
  const suezYardId = await insertStorageSite(client, {
    yardName: 'Suez Port Storage Yard',
    location: 'Port Tawfik Customs Enclosure, Suez',
  });
  // Intentionally unreferenced so Admin delete can be tested without 409.
  await insertStorageSite(client, {
    yardName: 'Damietta Temporary Annex',
    location: 'East Quay Annex, Damietta Port',
  });

  const customsBodyId = await insertGovernmentBody(client, {
    bodyName: 'Egyptian Customs Authority',
    contactInformation: 'customs-disposal@mof.gov.eg',
  });
  const gagsBodyId = await insertGovernmentBody(client, {
    bodyName: 'General Authority for Governmental Services',
    contactInformation: 'auctions@gags.gov.eg',
  });
  const trafficBodyId = await insertGovernmentBody(client, {
    bodyName: 'Ministry of Interior — Fleet Disposal',
    contactInformation: 'fleet-surplus@moi.gov.eg',
  });
  // Intentionally unreferenced so Admin delete can be tested without 409.
  await insertGovernmentBody(client, {
    bodyName: 'Egyptian National Railways Surplus',
    contactInformation: 'surplus@enr.gov.eg',
  });

  return {
    yards: { alexYardId, cairoYardId, suezYardId },
    bodies: { customsBodyId, gagsBodyId, trafficBodyId },
  };
}

async function seedSessionsAndLifecycle(client, users, refs) {
  const { alexYardId, cairoYardId, suezYardId } = refs.yards;
  const { customsBodyId, gagsBodyId, trafficBodyId } = refs.bodies;

  // --- Available (unlisted) lots for Seller creation & editing flows ---
  await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'AVAILABLE',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2022 Toyota Corolla 1.6L Sedan — White',
        photoUrl: 'https://placehold.co/800x500/png?text=2022+Toyota+Corolla',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2022-0001',
        engineCc: 1598,
        condition: 'Very good exterior; 42,000 km; starts normally',
      },
    ],
  });
  await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'AVAILABLE',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2021 Hyundai Elantra HD — Silver',
        photoUrl: 'https://placehold.co/800x500/png?text=2021+Hyundai+Elantra',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2021-0002',
        engineCc: 1591,
        condition: 'Minor front bumper scuff; complete paperwork',
      },
    ],
  });
  await insertLotWithItems(client, {
    lotType: 'BULK',
    lotStatus: 'AVAILABLE',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2020 Nissan Sunny Fleet Unit #1',
        photoUrl: 'https://placehold.co/800x500/png?text=Nissan+Sunny+1',
        bodyId: trafficBodyId,
        chassisNumber: 'EGY-CAR-2020-0003',
        engineCc: 1498,
        condition: 'Decommissioned patrol support sedan; fair',
      },
      {
        itemType: 'CAR',
        description: '2020 Nissan Sunny Fleet Unit #2',
        photoUrl: 'https://placehold.co/800x500/png?text=Nissan+Sunny+2',
        bodyId: trafficBodyId,
        chassisNumber: 'EGY-CAR-2020-0004',
        engineCc: 1498,
        condition: 'Needs battery replacement; chassis intact',
      },
    ],
  });
  await insertLotWithItems(client, {
    lotType: 'SCRAP',
    lotStatus: 'AVAILABLE',
    yardId: suezYardId,
    items: [
      {
        itemType: 'SCRAP',
        description: 'Sorted seized aluminum & copper cable scrap',
        photoUrl: 'https://placehold.co/800x500/png?text=Aluminum+Scrap',
        bodyId: customsBodyId,
        materialType: 'Aluminum & Copper Mix',
        estimatedWeight: '4250.50',
      },
    ],
  });

  // --- 1. DRAFT session (clean draft) ---
  const draftSessionId = await insertAuctionSession(client, {
    startOffset: '5 days',
    endOffset: '6 days',
    sessionStatus: 'DRAFT',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller1Id,
  });
  const draftLotId = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2020 Kia Cerato LX — Dark Blue',
        photoUrl: 'https://placehold.co/800x500/png?text=2020+Kia+Cerato',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2020-0005',
        engineCc: 1591,
        condition: 'Clean interior; inspected',
      },
    ],
  });
  await insertAuctionListing(client, {
    lotId: draftLotId,
    sessionId: draftSessionId,
    startingPrice: '150000.00',
    minBidIncrement: '2500.00',
    listingStatus: 'SCHEDULED',
  });

  // --- 2. Returned DRAFT session (has returnReason in SESSION_LOG) ---
  const returnedDraftId = await insertAuctionSession(client, {
    startOffset: '4 days',
    endOffset: '5 days',
    sessionStatus: 'DRAFT',
    depositAmount: '4000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller1Id,
  });
  const returnedLotId = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2019 Mitsubishi Lancer EX — Grey',
        photoUrl: 'https://placehold.co/800x500/png?text=2019+Lancer+EX',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2019-0006',
        engineCc: 1590,
        condition: 'Inspection sheet attached; awaiting reserve review',
      },
    ],
  });
  await insertAuctionListing(client, {
    lotId: returnedLotId,
    sessionId: returnedDraftId,
    startingPrice: '120000.00',
    minBidIncrement: '2000.00',
    listingStatus: 'SCHEDULED',
  });
  await insertSessionAudit(client, {
    adminId: users.adminId,
    actionType: 'RETURN_SESSION_TO_DRAFT',
    description:
      'Please verify chassis inspection notes and adjust starting price.',
    sessionId: returnedDraftId,
    previousSessionStatus: 'PENDING_APPROVAL',
    newSessionStatus: 'DRAFT',
    timestampOffset: '-1 day',
  });

  // --- 3. PENDING_APPROVAL session (ready for Admin approve/return) ---
  const pendingApprovalSessionId = await insertAuctionSession(client, {
    startOffset: '3 days',
    endOffset: '4 days',
    sessionStatus: 'PENDING_APPROVAL',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller1Id,
  });
  const pendingLot1 = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2021 Chevrolet Optra — Black',
        photoUrl: 'https://placehold.co/800x500/png?text=2021+Chevy+Optra',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2021-0007',
        engineCc: 1485,
        condition: 'Good running condition',
      },
    ],
  });
  const pendingLot2 = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2020 Peugeot 301 Active — Pearl White',
        photoUrl: 'https://placehold.co/800x500/png?text=2020+Peugeot+301',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2020-0008',
        engineCc: 1587,
        condition: 'Minor door dent; serviced',
      },
    ],
  });
  await insertAuctionListing(client, {
    lotId: pendingLot1,
    sessionId: pendingApprovalSessionId,
    startingPrice: '140000.00',
    minBidIncrement: '2000.00',
    listingStatus: 'SCHEDULED',
  });
  await insertAuctionListing(client, {
    lotId: pendingLot2,
    sessionId: pendingApprovalSessionId,
    startingPrice: '165000.00',
    minBidIncrement: '2500.00',
    listingStatus: 'SCHEDULED',
  });

  // --- 4. SCHEDULED SINGLE_VEHICLES (open for bidder registration) ---
  const scheduledSingleId = await insertAuctionSession(client, {
    startOffset: '2 days',
    endOffset: '3 days',
    sessionStatus: 'SCHEDULED',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller1Id,
  });
  await insertSessionAudit(client, {
    adminId: users.adminId,
    actionType: 'APPROVE_SESSION',
    description: 'Approved upcoming single-vehicle customs auction',
    sessionId: scheduledSingleId,
    previousSessionStatus: 'PENDING_APPROVAL',
    newSessionStatus: 'SCHEDULED',
    timestampOffset: '-12 hours',
  });
  const schedLot1 = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2022 Skoda Octavia A8 — Graphite',
        photoUrl: 'https://placehold.co/800x500/png?text=2022+Skoda+Octavia',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2022-0009',
        engineCc: 1395,
        condition: 'Customs seized showroom condition; 18,500 km',
      },
    ],
  });
  const schedLot2 = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2021 Renault Megane Sedan — Bronze',
        photoUrl: 'https://placehold.co/800x500/png?text=2021+Renault+Megane',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2021-0010',
        engineCc: 1598,
        condition: 'Good overall; key + customs release ready',
      },
    ],
  });
  await insertAuctionListing(client, {
    lotId: schedLot1,
    sessionId: scheduledSingleId,
    startingPrice: '320000.00',
    minBidIncrement: '5000.00',
    listingStatus: 'SCHEDULED',
  });
  await insertAuctionListing(client, {
    lotId: schedLot2,
    sessionId: scheduledSingleId,
    startingPrice: '240000.00',
    minBidIncrement: '4000.00',
    listingStatus: 'SCHEDULED',
  });
  // Register bidder2 so bidder1 & dealer1 can still test registering in the UI.
  await registerParticipantWithDeposit(client, {
    bidderId: users.bidder2Id,
    sessionId: scheduledSingleId,
    amount: '5000.00',
    refundStatus: 'HELD',
    registerOffset: '-6 hours',
    refCode: 'SIM-DEV-DEP-SCHEDA-B2',
  });

  // --- 5. SCHEDULED BULK_AND_SCRAP (dealers only) ---
  const scheduledBulkId = await insertAuctionSession(client, {
    startOffset: '3 days',
    endOffset: '4 days',
    sessionStatus: 'SCHEDULED',
    depositAmount: '15000.00',
    sessionType: 'BULK_AND_SCRAP',
    sellerId: users.seller2Id,
  });
  await insertSessionAudit(client, {
    adminId: users.adminId,
    actionType: 'APPROVE_SESSION',
    description: 'Approved bulk pickup fleet and port scrap auction',
    sessionId: scheduledBulkId,
    previousSessionStatus: 'PENDING_APPROVAL',
    newSessionStatus: 'SCHEDULED',
    timestampOffset: '-10 hours',
  });
  const schedBulkLot = await insertLotWithItems(client, {
    lotType: 'BULK',
    lotStatus: 'LISTED',
    yardId: suezYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2020 Toyota Hilux Double Cab #1',
        photoUrl: 'https://placehold.co/800x500/png?text=Hilux+Fleet+1',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2020-0011',
        engineCc: 2393,
        condition: 'Diesel 4x4; operational',
      },
      {
        itemType: 'CAR',
        description: '2020 Toyota Hilux Double Cab #2',
        photoUrl: 'https://placehold.co/800x500/png?text=Hilux+Fleet+2',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2020-0012',
        engineCc: 2393,
        condition: 'Diesel 4x4; operational',
      },
    ],
  });
  const schedScrapLot = await insertLotWithItems(client, {
    lotType: 'SCRAP',
    lotStatus: 'LISTED',
    yardId: suezYardId,
    items: [
      {
        itemType: 'SCRAP',
        description: 'Industrial steel beams and brass valves',
        photoUrl: 'https://placehold.co/800x500/png?text=Steel+Brass+Scrap',
        bodyId: customsBodyId,
        materialType: 'Heavy Structural Steel & Brass',
        estimatedWeight: '8500.00',
      },
    ],
  });
  await insertAuctionListing(client, {
    lotId: schedBulkLot,
    sessionId: scheduledBulkId,
    startingPrice: '600000.00',
    minBidIncrement: '10000.00',
    listingStatus: 'SCHEDULED',
  });
  await insertAuctionListing(client, {
    lotId: schedScrapLot,
    sessionId: scheduledBulkId,
    startingPrice: '180000.00',
    minBidIncrement: '5000.00',
    listingStatus: 'SCHEDULED',
  });

  // --- 6. LIVE SINGLE_VEHICLES (active bidding) ---
  const liveSingleId = await insertAuctionSession(client, {
    startOffset: '-2 hours',
    endOffset: '2 days',
    sessionStatus: 'LIVE',
    depositAmount: '10000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller1Id,
  });
  await client.query(
    'INSERT INTO monitors (admin_id, session_id) VALUES ($1, $2)',
    [users.adminId, liveSingleId],
  );
  await insertSessionAudit(client, {
    adminId: users.adminId,
    actionType: 'APPROVE_SESSION',
    description: 'Approved live single-vehicle customs auction',
    sessionId: liveSingleId,
    previousSessionStatus: 'PENDING_APPROVAL',
    newSessionStatus: 'SCHEDULED',
    timestampOffset: '-2 days',
  });
  await insertSessionAudit(client, {
    actorType: 'SYSTEM',
    actionType: 'OPEN_SESSION',
    sessionId: liveSingleId,
    previousSessionStatus: 'SCHEDULED',
    newSessionStatus: 'LIVE',
    timestampOffset: '-2 hours',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.bidder1Id,
    sessionId: liveSingleId,
    amount: '10000.00',
    refundStatus: 'HELD',
    registerOffset: '-1 day',
    refCode: 'SIM-DEV-DEP-LIVEA-B1',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.bidder2Id,
    sessionId: liveSingleId,
    amount: '10000.00',
    refundStatus: 'HELD',
    registerOffset: '-1 day',
    refCode: 'SIM-DEV-DEP-LIVEA-B2',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.dealer1Id,
    sessionId: liveSingleId,
    amount: '10000.00',
    refundStatus: 'HELD',
    registerOffset: '-1 day',
    refCode: 'SIM-DEV-DEP-LIVEA-D1',
  });

  const liveLot1 = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2023 Mercedes-Benz C180 Avantgarde — Obsidian Black',
        photoUrl: 'https://placehold.co/800x500/png?text=2023+Mercedes+C180',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2023-0013',
        engineCc: 1496,
        condition: 'Customs seized; 9,200 km; near mint',
      },
    ],
  });
  const liveLot2 = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2022 BMW 320i M Sport — Alpine White',
        photoUrl: 'https://placehold.co/800x500/png?text=2022+BMW+320i',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2022-0014',
        engineCc: 1998,
        condition: '14,800 km; complete customs dossier',
      },
    ],
  });
  const liveLot3 = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2020 Volkswagen Passat Comfortline — Silver',
        photoUrl: 'https://placehold.co/800x500/png?text=2020+VW+Passat',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2020-0015',
        engineCc: 1395,
        condition: 'Ex-diplomatic service fleet; well maintained',
      },
    ],
  });
  const liveListing1 = await insertAuctionListing(client, {
    lotId: liveLot1,
    sessionId: liveSingleId,
    startingPrice: '900000.00',
    minBidIncrement: '10000.00',
    listingStatus: 'LIVE',
  });
  const liveListing2 = await insertAuctionListing(client, {
    lotId: liveLot2,
    sessionId: liveSingleId,
    startingPrice: '850000.00',
    minBidIncrement: '10000.00',
    listingStatus: 'LIVE',
  });
  await insertAuctionListing(client, {
    lotId: liveLot3,
    sessionId: liveSingleId,
    startingPrice: '420000.00',
    minBidIncrement: '5000.00',
    listingStatus: 'LIVE',
  });

  await insertBid(client, {
    listingId: liveListing1,
    bidderId: users.bidder1Id,
    amount: '900000.00',
    offset: '-90 minutes',
  });
  await insertBid(client, {
    listingId: liveListing1,
    bidderId: users.bidder2Id,
    amount: '915000.00',
    offset: '-65 minutes',
  });
  await insertBid(client, {
    listingId: liveListing1,
    bidderId: users.dealer1Id,
    amount: '930000.00',
    offset: '-30 minutes',
  });
  await insertBid(client, {
    listingId: liveListing1,
    bidderId: users.bidder2Id,
    amount: '945000.00',
    offset: '-10 minutes',
  });

  await insertBid(client, {
    listingId: liveListing2,
    bidderId: users.bidder1Id,
    amount: '860000.00',
    offset: '-40 minutes',
  });

  // --- 7. LIVE BULK_AND_SCRAP (active dealer bidding) ---
  const liveBulkId = await insertAuctionSession(client, {
    startOffset: '-1 hour',
    endOffset: '3 days',
    sessionStatus: 'LIVE',
    depositAmount: '20000.00',
    sessionType: 'BULK_AND_SCRAP',
    sellerId: users.seller2Id,
  });
  await insertSessionAudit(client, {
    actorType: 'SYSTEM',
    actionType: 'OPEN_SESSION',
    sessionId: liveBulkId,
    previousSessionStatus: 'SCHEDULED',
    newSessionStatus: 'LIVE',
    timestampOffset: '-1 hour',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.dealer1Id,
    sessionId: liveBulkId,
    amount: '20000.00',
    refundStatus: 'HELD',
    registerOffset: '-1 day',
    refCode: 'SIM-DEV-DEP-LIVEB-D1',
  });
  const liveBulkLot = await insertLotWithItems(client, {
    lotType: 'BULK',
    lotStatus: 'LISTED',
    yardId: suezYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2019 Isuzu NPR Box Truck #1',
        photoUrl: 'https://placehold.co/800x500/png?text=Isuzu+NPR+1',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2019-0016',
        engineCc: 5193,
        condition: 'Running diesel chassis; customs lot',
      },
      {
        itemType: 'CAR',
        description: '2019 Isuzu NPR Box Truck #2',
        photoUrl: 'https://placehold.co/800x500/png?text=Isuzu+NPR+2',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2019-0017',
        engineCc: 5193,
        condition: 'Minor body rust; engine starts',
      },
      {
        itemType: 'CAR',
        description: '2019 Isuzu NPR Box Truck #3',
        photoUrl: 'https://placehold.co/800x500/png?text=Isuzu+NPR+3',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2019-0018',
        engineCc: 5193,
        condition: 'Requires tire replacement',
      },
    ],
  });
  const liveScrapLot = await insertLotWithItems(client, {
    lotType: 'SCRAP',
    lotStatus: 'LISTED',
    yardId: suezYardId,
    items: [
      {
        itemType: 'SCRAP',
        description: 'Containerized port steel & copper scrap bales',
        photoUrl: 'https://placehold.co/800x500/png?text=Port+Scrap+Bales',
        bodyId: customsBodyId,
        materialType: 'Mixed Ferrous & Copper Scrap',
        estimatedWeight: '12400.75',
      },
    ],
  });
  const liveBulkListing = await insertAuctionListing(client, {
    lotId: liveBulkLot,
    sessionId: liveBulkId,
    startingPrice: '950000.00',
    minBidIncrement: '15000.00',
    listingStatus: 'LIVE',
  });
  await insertAuctionListing(client, {
    lotId: liveScrapLot,
    sessionId: liveBulkId,
    startingPrice: '280000.00',
    minBidIncrement: '5000.00',
    listingStatus: 'LIVE',
  });
  await insertBid(client, {
    listingId: liveBulkListing,
    bidderId: users.dealer1Id,
    amount: '965000.00',
    offset: '-25 minutes',
  });

  // --- 8. SUSPENDED session (for Admin resume / extend / cancel controls) ---
  const suspendedSessionId = await insertAuctionSession(client, {
    startOffset: '-4 hours',
    endOffset: '1 day',
    sessionStatus: 'SUSPENDED',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller1Id,
  });
  await client.query(
    'INSERT INTO monitors (admin_id, session_id) VALUES ($1, $2)',
    [users.adminId, suspendedSessionId],
  );
  await insertSessionAudit(client, {
    adminId: users.adminId,
    actionType: 'SUSPEND_SESSION',
    description: 'Paused temporarily pending yard manifest verification.',
    sessionId: suspendedSessionId,
    previousSessionStatus: 'LIVE',
    newSessionStatus: 'SUSPENDED',
    timestampOffset: '-30 minutes',
  });
  const suspendedLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2021 Audi A4 S-Line — Manhattan Grey',
        photoUrl: 'https://placehold.co/800x500/png?text=2021+Audi+A4',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2021-0019',
        engineCc: 1984,
        condition: 'Paused for chassis plate re-verification',
      },
    ],
  });
  await insertAuctionListing(client, {
    lotId: suspendedLot,
    sessionId: suspendedSessionId,
    startingPrice: '750000.00',
    minBidIncrement: '10000.00',
    listingStatus: 'LIVE',
  });

  // --- 9. CLOSED session covering all Phase 5 settlement stages ---
  const closedSessionId = await insertAuctionSession(client, {
    startOffset: '-5 days',
    endOffset: '-3 days',
    sessionStatus: 'CLOSED',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller1Id,
  });
  await insertSessionAudit(client, {
    actorType: 'SYSTEM',
    actionType: 'CLOSE_SESSION',
    sessionId: closedSessionId,
    previousSessionStatus: 'LIVE',
    newSessionStatus: 'CLOSED',
    timestampOffset: '-3 days',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.bidder1Id,
    sessionId: closedSessionId,
    amount: '5000.00',
    refundStatus: 'HELD',
    registerOffset: '-6 days',
    refCode: 'SIM-DEV-DEP-CLOSEDF-B1',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.bidder2Id,
    sessionId: closedSessionId,
    amount: '5000.00',
    refundStatus: 'HELD',
    registerOffset: '-6 days',
    refCode: 'SIM-DEV-DEP-CLOSEDF-B2',
  });
  // Dealer won 0 lots in this closed session -> deposit is ELIGIBLE for Admin refund.
  await registerParticipantWithDeposit(client, {
    bidderId: users.dealer1Id,
    sessionId: closedSessionId,
    amount: '5000.00',
    refundStatus: 'ELIGIBLE',
    registerOffset: '-6 days',
    refCode: 'SIM-DEV-DEP-CLOSEDF-D1',
  });

  // 9a. PENDING_APPROVAL listing (waiting for Seller approve/reject)
  const pendingDecisionLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2021 Mazda 3 Hatchback — Soul Red',
        photoUrl: 'https://placehold.co/800x500/png?text=2021+Mazda+3',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2021-0020',
        engineCc: 1998,
        condition: '31,000 km; clean title',
      },
    ],
  });
  const pendingDecisionListing = await insertAuctionListing(client, {
    lotId: pendingDecisionLot,
    sessionId: closedSessionId,
    startingPrice: '150000.00',
    minBidIncrement: '2500.00',
    listingStatus: 'PENDING_APPROVAL',
    winnerBidderId: users.bidder2Id,
    winningPrice: '185000.00',
    winOffset: '-3 days',
    approvalStatus: 'PENDING',
  });
  await insertBid(client, {
    listingId: pendingDecisionListing,
    bidderId: users.dealer1Id,
    amount: '175000.00',
    offset: '-4 days',
  });
  await insertBid(client, {
    listingId: pendingDecisionListing,
    bidderId: users.bidder2Id,
    amount: '185000.00',
    offset: '-3 days -1 hour',
  });

  // 9b. AWAITING_DOWN_PAYMENT listing (30% & 70% PENDING for bidder1)
  const awaitingDownLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2022 Honda Civic Touring — Midnight Blue',
        photoUrl: 'https://placehold.co/800x500/png?text=2022+Honda+Civic',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2022-0021',
        engineCc: 1498,
        condition: '22,000 km; ready for settlement',
      },
    ],
  });
  const awaitingDownListing = await insertAuctionListing(client, {
    lotId: awaitingDownLot,
    sessionId: closedSessionId,
    startingPrice: '180000.00',
    minBidIncrement: '5000.00',
    listingStatus: 'AWAITING_DOWN_PAYMENT',
    winnerBidderId: users.bidder1Id,
    winningPrice: '220000.00',
    winOffset: '-3 days',
    approvedBySellerId: users.seller1Id,
    approvalOffset: '-2 days',
    approvalStatus: 'APPROVED',
  });
  await insertBid(client, {
    listingId: awaitingDownListing,
    bidderId: users.bidder1Id,
    amount: '220000.00',
    offset: '-3 days -2 hours',
  });
  await insertInstallmentPayment(client, {
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'PENDING',
    amount: '66000.00',
    dueOffset: '1 day',
    bidderId: users.bidder1Id,
    listingId: awaitingDownListing,
  });
  await insertInstallmentPayment(client, {
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'PENDING',
    amount: '154000.00',
    dueOffset: '5 days',
    bidderId: users.bidder1Id,
    listingId: awaitingDownListing,
  });

  // 9c. AWAITING_FINAL_PAYMENT listing (30% PAID, 70% PENDING for bidder2)
  const awaitingFinalLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'LISTED',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2020 Nissan Qashqai — Magnetic Grey',
        photoUrl: 'https://placehold.co/800x500/png?text=2020+Nissan+Qashqai',
        bodyId: trafficBodyId,
        chassisNumber: 'EGY-CAR-2020-0022',
        engineCc: 1197,
        condition: '38,500 km; 30% down payment settled',
      },
    ],
  });
  const awaitingFinalListing = await insertAuctionListing(client, {
    lotId: awaitingFinalLot,
    sessionId: closedSessionId,
    startingPrice: '160000.00',
    minBidIncrement: '5000.00',
    listingStatus: 'AWAITING_FINAL_PAYMENT',
    winnerBidderId: users.bidder2Id,
    winningPrice: '195000.00',
    winOffset: '-3 days',
    approvedBySellerId: users.seller1Id,
    approvalOffset: '-2 days',
    approvalStatus: 'APPROVED',
  });
  await insertBid(client, {
    listingId: awaitingFinalListing,
    bidderId: users.bidder2Id,
    amount: '195000.00',
    offset: '-3 days -2 hours',
  });
  await insertInstallmentPayment(client, {
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'PAID',
    amount: '58500.00',
    dueOffset: '1 day',
    paymentOffset: '-1 day',
    refCode: 'SIM-DEV-INST-DOWN-B2',
    bidderId: users.bidder2Id,
    listingId: awaitingFinalListing,
  });
  await insertInstallmentPayment(client, {
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'PENDING',
    amount: '136500.00',
    dueOffset: '5 days',
    bidderId: users.bidder2Id,
    listingId: awaitingFinalListing,
  });

  // 9d. PAID listing + SOLD lot + RELEASED item + RELEASE_PASS for bidder1
  const paidLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'SOLD',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2021 Kia Sportage EX — Black Cherry',
        photoUrl: 'https://placehold.co/800x500/png?text=2021+Kia+Sportage',
        itemStatus: 'RELEASED',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2021-0023',
        engineCc: 1591,
        condition: 'Fully settled and released at Alexandria Gate 14',
      },
    ],
  });
  const paidListing = await insertAuctionListing(client, {
    lotId: paidLot,
    sessionId: closedSessionId,
    startingPrice: '200000.00',
    minBidIncrement: '5000.00',
    listingStatus: 'PAID',
    winnerBidderId: users.bidder1Id,
    winningPrice: '250000.00',
    winOffset: '-3 days',
    approvedBySellerId: users.seller1Id,
    approvalOffset: '-2 days',
    approvalStatus: 'APPROVED',
  });
  await insertBid(client, {
    listingId: paidListing,
    bidderId: users.bidder1Id,
    amount: '250000.00',
    offset: '-3 days -1 hour',
  });
  await insertInstallmentPayment(client, {
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'PAID',
    amount: '75000.00',
    dueOffset: '1 day',
    paymentOffset: '-2 days',
    refCode: 'SIM-DEV-INST-DOWN-B1',
    bidderId: users.bidder1Id,
    listingId: paidListing,
  });
  await insertInstallmentPayment(client, {
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'PAID',
    amount: '175000.00',
    dueOffset: '5 days',
    paymentOffset: '-1 day',
    refCode: 'SIM-DEV-INST-FINAL-B1',
    bidderId: users.bidder1Id,
    listingId: paidListing,
  });
  await insertReleasePass(client, {
    code: 'RP-' + randomBytes(6).toString('hex').toUpperCase(),
    sellerId: users.seller1Id,
    listingId: paidListing,
    issueOffset: '-12 hours',
  });

  // 9e. UNSOLD & REJECTED listings (lots back to AVAILABLE)
  const unsoldLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'AVAILABLE',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2018 Chevrolet Aveo — White',
        photoUrl: 'https://placehold.co/800x500/png?text=2018+Chevy+Aveo',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2018-0024',
        engineCc: 1498,
        condition: 'Previous auction unsold; eligible to re-list',
      },
    ],
  });
  await insertAuctionListing(client, {
    lotId: unsoldLot,
    sessionId: closedSessionId,
    startingPrice: '95000.00',
    minBidIncrement: '2000.00',
    listingStatus: 'UNSOLD',
  });

  const rejectedLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'AVAILABLE',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2019 Fiat Tipo Sedan — Blue',
        photoUrl: 'https://placehold.co/800x500/png?text=2019+Fiat+Tipo',
        bodyId: trafficBodyId,
        chassisNumber: 'EGY-CAR-2019-0025',
        engineCc: 1598,
        condition: 'Winner rejected below reserve guideline; re-listable',
      },
    ],
  });
  const rejectedListing = await insertAuctionListing(client, {
    lotId: rejectedLot,
    sessionId: closedSessionId,
    startingPrice: '110000.00',
    minBidIncrement: '2500.00',
    listingStatus: 'REJECTED',
    winnerBidderId: users.bidder2Id,
    winningPrice: '112500.00',
    winOffset: '-3 days',
    approvedBySellerId: users.seller1Id,
    approvalOffset: '-2 days',
    approvalStatus: 'REJECTED',
  });
  await insertBid(client, {
    listingId: rejectedListing,
    bidderId: users.bidder2Id,
    amount: '112500.00',
    offset: '-3 days -3 hours',
  });

  // --- 10. CLOSED session demonstrating DEFAULTED account + partial default isolation ---
  const defaultSessionId = await insertAuctionSession(client, {
    startOffset: '-12 days',
    endOffset: '-10 days',
    sessionStatus: 'CLOSED',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller2Id,
  });
  await insertSessionAudit(client, {
    actorType: 'SYSTEM',
    actionType: 'CLOSE_SESSION',
    sessionId: defaultSessionId,
    previousSessionStatus: 'LIVE',
    newSessionStatus: 'CLOSED',
    timestampOffset: '-10 days',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.defaultedBidderId,
    sessionId: defaultSessionId,
    amount: '5000.00',
    refundStatus: 'FORFEITED',
    registerOffset: '-13 days',
    refCode: 'SIM-DEV-DEP-DEFG-DB',
  });

  // Paid lot retains SOLD & RELEASE_PASS even after defaulting on another lot.
  const defPaidLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'SOLD',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2020 Toyota Yaris Sedan — Silver',
        photoUrl: 'https://placehold.co/800x500/png?text=2020+Toyota+Yaris',
        itemStatus: 'RELEASED',
        bodyId: gagsBodyId,
        chassisNumber: 'EGY-CAR-2020-0026',
        engineCc: 1496,
        condition: 'Settled prior to default on companion lot',
      },
    ],
  });
  const defPaidListing = await insertAuctionListing(client, {
    lotId: defPaidLot,
    sessionId: defaultSessionId,
    startingPrice: '120000.00',
    minBidIncrement: '2500.00',
    listingStatus: 'PAID',
    winnerBidderId: users.defaultedBidderId,
    winningPrice: '140000.00',
    winOffset: '-10 days',
    approvedBySellerId: users.seller2Id,
    approvalOffset: '-9 days',
    approvalStatus: 'APPROVED',
  });
  await insertBid(client, {
    listingId: defPaidListing,
    bidderId: users.defaultedBidderId,
    amount: '140000.00',
    offset: '-10 days -1 hour',
  });
  await insertInstallmentPayment(client, {
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'PAID',
    amount: '42000.00',
    dueOffset: '-6 days',
    paymentOffset: '-8 days',
    refCode: 'SIM-DEV-INST-DEF-PAID1',
    bidderId: users.defaultedBidderId,
    listingId: defPaidListing,
  });
  await insertInstallmentPayment(client, {
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'PAID',
    amount: '98000.00',
    dueOffset: '-2 days',
    paymentOffset: '-7 days',
    refCode: 'SIM-DEV-INST-DEF-PAID2',
    bidderId: users.defaultedBidderId,
    listingId: defPaidListing,
  });
  await insertReleasePass(client, {
    code: 'RP-' + randomBytes(6).toString('hex').toUpperCase(),
    sellerId: users.seller2Id,
    listingId: defPaidListing,
    issueOffset: '-6 days',
  });

  // Companion lot defaulted on final balance -> FORFEITED down + OVERDUE final.
  const defLostLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'AVAILABLE',
    yardId: cairoYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2021 Suzuki Ciaz — Pearl White',
        photoUrl: 'https://placehold.co/800x500/png?text=2021+Suzuki+Ciaz',
        bodyId: trafficBodyId,
        chassisNumber: 'EGY-CAR-2021-0027',
        engineCc: 1462,
        condition: 'Returned to inventory after bidder payment default',
      },
    ],
  });
  const defLostListing = await insertAuctionListing(client, {
    lotId: defLostLot,
    sessionId: defaultSessionId,
    startingPrice: '100000.00',
    minBidIncrement: '2000.00',
    listingStatus: 'DEFAULTED',
    winnerBidderId: users.defaultedBidderId,
    winningPrice: '110000.00',
    winOffset: '-10 days',
    approvedBySellerId: users.seller2Id,
    approvalOffset: '-9 days',
    approvalStatus: 'APPROVED',
  });
  await insertBid(client, {
    listingId: defLostListing,
    bidderId: users.defaultedBidderId,
    amount: '110000.00',
    offset: '-10 days -2 hours',
  });
  await insertInstallmentPayment(client, {
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'FORFEITED',
    amount: '33000.00',
    dueOffset: '-6 days',
    paymentOffset: '-8 days',
    refCode: 'SIM-DEV-INST-DEF-FORF',
    bidderId: users.defaultedBidderId,
    listingId: defLostListing,
  });
  await insertInstallmentPayment(client, {
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'OVERDUE',
    amount: '77000.00',
    dueOffset: '-2 days',
    bidderId: users.defaultedBidderId,
    listingId: defLostListing,
  });
  await insertUserAudit(client, {
    actorType: 'SYSTEM',
    adminId: null,
    actionType: 'AUTO_DEFAULT_BIDDER',
    description: `Overdue FINAL_BALANCE on listing #${defLostListing} in session #${defaultSessionId}`,
    targetUserId: users.defaultedBidderId,
    previousAccountStatus: 'ACTIVE',
    newAccountStatus: 'DEFAULTED',
    timestampOffset: '-2 days',
  });

  // --- 11. CANCELLED session (ELIGIBLE + REFUNDED deposit showcase) ---
  const cancelledSessionId = await insertAuctionSession(client, {
    startOffset: '-3 days',
    endOffset: '-1 day',
    sessionStatus: 'CANCELLED',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    sellerId: users.seller2Id,
  });
  await insertSessionAudit(client, {
    adminId: users.adminId,
    actionType: 'CANCEL_SESSION',
    description: 'Cancelled due to customs hold court injunction.',
    sessionId: cancelledSessionId,
    previousSessionStatus: 'SCHEDULED',
    newSessionStatus: 'CANCELLED',
    timestampOffset: '-4 days',
  });
  const cancelledLot = await insertLotWithItems(client, {
    lotType: 'SINGLE',
    lotStatus: 'AVAILABLE',
    yardId: alexYardId,
    items: [
      {
        itemType: 'CAR',
        description: '2020 Opel Astra Turbo — Red',
        photoUrl: 'https://placehold.co/800x500/png?text=2020+Opel+Astra',
        bodyId: customsBodyId,
        chassisNumber: 'EGY-CAR-2020-0028',
        engineCc: 1399,
        condition: 'Released from cancelled session; re-listable',
      },
    ],
  });
  await insertAuctionListing(client, {
    lotId: cancelledLot,
    sessionId: cancelledSessionId,
    startingPrice: '175000.00',
    minBidIncrement: '2500.00',
    listingStatus: 'CANCELLED',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.bidder2Id,
    sessionId: cancelledSessionId,
    amount: '5000.00',
    refundStatus: 'ELIGIBLE',
    registerOffset: '-5 days',
    refCode: 'SIM-DEV-DEP-CANCH-B2',
  });
  await registerParticipantWithDeposit(client, {
    bidderId: users.bidder1Id,
    sessionId: cancelledSessionId,
    amount: '5000.00',
    refundStatus: 'REFUNDED',
    registerOffset: '-5 days',
    refCode: 'SIM-DEV-DEP-CANCH-B1',
  });
  await insertUserAudit(client, {
    adminId: users.adminId,
    actionType: 'REFUND_DEPOSIT',
    description: `Refunded eligible deposit for cancelled session #${cancelledSessionId}`,
    targetUserId: users.bidder1Id,
    timestampOffset: '-3 days',
  });
}

export async function runDevSeed() {
  const { env } = await import('../src/config/env.js');
  const adminPassword = requireSeedPassword('SEED_ADMIN_PASSWORD');
  const sellerPassword = requireSeedPassword('SEED_SELLER_PASSWORD');
  const bidderPassword = requireSeedPassword('SEED_BIDDER_PASSWORD');

  // Hash outside the DB transaction using the same Argon2id config as auth.
  const [adminHash, sellerHash, bidderHash] = await Promise.all([
    hashPassword(adminPassword),
    hashPassword(sellerPassword),
    hashPassword(bidderPassword),
  ]);

  let seededDbName = '';
  await withTransaction(async (client) => {
    seededDbName = await assertSafeDevDatabase(client, env.nodeEnv);
    await client.query(TRUNCATE_SQL);

    const users = await seedUsers(client, {
      admin: adminHash,
      seller: sellerHash,
      bidder: bidderHash,
    });
    const refs = await seedReferenceData(client);
    await seedSessionsAndLifecycle(client, users, refs);
  });

  console.log(
    `Development database "${seededDbName}" reset and seeded successfully.`,
  );
}

const isDirectEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntrypoint) {
  try {
    await runDevSeed();
  } catch (err) {
    console.error('Seeding failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

/*
 * ============================================================================
 * Seeded Development Accounts & Passes Reference
 * ----------------------------------------------------------------------------
 * Passwords are read from backend/.env (never hardcoded in source):
 *   - ADMIN accounts  -> SEED_ADMIN_PASSWORD
 *   - SELLER accounts -> SEED_SELLER_PASSWORD
 *   - BIDDER accounts -> SEED_BIDDER_PASSWORD
 *
 * Accounts created:
 *   1. Email: admin@auction.gov.eg      | Username: admin_gags       | Role: ADMIN  | Status: ACTIVE    | Password env: SEED_ADMIN_PASSWORD
 *   2. Email: seller@auction.gov.eg     | Username: seller_customs   | Role: SELLER | Status: ACTIVE    | Password env: SEED_SELLER_PASSWORD
 *   3. Email: seller2@auction.gov.eg    | Username: seller_ports     | Role: SELLER | Status: ACTIVE    | Password env: SEED_SELLER_PASSWORD
 *   4. Email: bidder1@example.com       | Username: bidder_ahmed     | Role: BIDDER (INDIVIDUAL, VERIFIED, ACTIVE)    | Password env: SEED_BIDDER_PASSWORD
 *   5. Email: bidder2@example.com       | Username: bidder_sara      | Role: BIDDER (INDIVIDUAL, VERIFIED, ACTIVE)    | Password env: SEED_BIDDER_PASSWORD
 *   6. Email: pending.bidder@example.com| Username: bidder_pending   | Role: BIDDER (INDIVIDUAL, PENDING, ACTIVE)     | Password env: SEED_BIDDER_PASSWORD
 *   7. Email: rejected.bidder@example.com|Username: bidder_rejected  | Role: BIDDER (INDIVIDUAL, REJECTED, ACTIVE)    | Password env: SEED_BIDDER_PASSWORD
 *   8. Email: dealer@example.com        | Username: dealer_nile      | Role: BIDDER (DEALER, VERIFIED, ACTIVE)        | Password env: SEED_BIDDER_PASSWORD
 *   9. Email: expired.dealer@example.com| Username: dealer_expired   | Role: BIDDER (DEALER, EXPIRED, ACTIVE)         | Password env: SEED_BIDDER_PASSWORD
 *  10. Email: defaulted.bidder@example.com|Username: bidder_defaulted| Role: BIDDER (INDIVIDUAL, VERIFIED, DEFAULTED) | Password env: SEED_BIDDER_PASSWORD
 *
 * Seeded Customs Release Passes:
 *   - Generated pass -> bidder1@example.com (2021 Kia Sportage EX, PAID/SOLD)
 *   - Generated pass -> defaulted.bidder@example.com (2020 Toyota Yaris, PAID/SOLD prior to default)
 * ============================================================================
 */
