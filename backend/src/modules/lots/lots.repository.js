import { pool } from '../../db/pool.js';

/**
 * Lots and items persistence (SQL only).
 * Every function accepts an optional pg client as its last argument so
 * services can run several calls inside one transaction.
 */

const ACTIVE_LISTING_STATUSES = [
  'SCHEDULED',
  'LIVE',
  'PENDING_APPROVAL',
  'AWAITING_DOWN_PAYMENT',
  'AWAITING_FINAL_PAYMENT',
  'PAID',
];

export async function insertLot(client, lotType) {
  const db = client ?? pool;
  const { rows } = await db.query(
    `INSERT INTO lot (lot_type, lot_status)
     VALUES ($1, 'AVAILABLE')
     RETURNING lot_id, lot_type, lot_status`,
    [lotType],
  );
  return rows[0];
}

export async function insertItem(client, item) {
  const db = client ?? pool;
  const { rows } = await db.query(
    `INSERT INTO item (item_type, description, photo_url, body_id, yard_id, lot_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING item_id, item_type, description, photo_url, body_id, yard_id, lot_id`,
    [
      item.itemType,
      item.description,
      item.photoUrl ?? null,
      item.bodyId ?? null,
      item.yardId,
      item.lotId,
    ],
  );
  return rows[0];
}

export async function insertCar(client, car) {
  const db = client ?? pool;
  const { rows } = await db.query(
    `INSERT INTO car (item_id, chassis_number, engine_cc, condition)
     VALUES ($1, $2, $3, $4)
     RETURNING item_id, chassis_number, engine_cc, condition`,
    [
      car.itemId,
      car.chassisNumber,
      car.engineCc ?? null,
      car.condition ?? null,
    ],
  );
  return rows[0];
}

export async function insertScrap(client, scrap) {
  const db = client ?? pool;
  const { rows } = await db.query(
    `INSERT INTO scrap (item_id, material_type, estimated_weight)
     VALUES ($1, $2, $3)
     RETURNING item_id, material_type, estimated_weight`,
    [scrap.itemId, scrap.materialType, scrap.estimatedWeight],
  );
  return rows[0];
}

export async function findLotById(dbOrClient, lotId) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT lot_id, lot_type, lot_status
     FROM lot
     WHERE lot_id = $1`,
    [lotId],
  );
  return rows[0] ?? null;
}

export async function listLots(dbOrClient, status) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT l.lot_id, l.lot_type, l.lot_status,
            COUNT(i.item_id)::int AS item_count
     FROM lot l
     LEFT JOIN item i ON i.lot_id = l.lot_id
     WHERE ($1::text IS NULL OR l.lot_status = $1)
     GROUP BY l.lot_id
     ORDER BY l.lot_id DESC`,
    [status ?? null],
  );
  return rows;
}

export async function listItemsByLotId(dbOrClient, lotId) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT i.item_id, i.item_type, i.description, i.photo_url,
            i.body_id, i.yard_id, i.lot_id, i.item_status,
            c.chassis_number, c.engine_cc, c.condition,
            s.material_type, s.estimated_weight
     FROM item i
     LEFT JOIN car c ON c.item_id = i.item_id
     LEFT JOIN scrap s ON s.item_id = i.item_id
     WHERE i.lot_id = $1
     ORDER BY i.item_id ASC`,
    [lotId],
  );
  return rows;
}

export async function findItemById(dbOrClient, itemId) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT item_id, item_type, description, photo_url, body_id, yard_id, lot_id
     FROM item
     WHERE item_id = $1`,
    [itemId],
  );
  return rows[0] ?? null;
}

export async function lockChassisNumber(client, chassisNumber) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    chassisNumber,
  ]);
}

export async function chassisNumberExists(dbOrClient, chassisNumber) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT 1 FROM car WHERE chassis_number = $1 LIMIT 1`,
    [chassisNumber],
  );
  return rows.length > 0;
}

export async function updateItem(dbOrClient, itemId, fields) {
  const db = dbOrClient ?? pool;
  const sets = [];
  const values = [];

  if (fields.description !== undefined) {
    values.push(fields.description);
    sets.push(`description = $${values.length}`);
  }
  if (fields.photoUrl !== undefined) {
    values.push(fields.photoUrl);
    sets.push(`photo_url = $${values.length}`);
  }
  if (sets.length === 0) {
    return findItemById(db, itemId);
  }

  values.push(itemId);
  const { rows } = await db.query(
    `UPDATE item SET ${sets.join(', ')} WHERE item_id = $${values.length}
     RETURNING item_id, item_type, description, photo_url, body_id, yard_id, lot_id`,
    values,
  );
  return rows[0] ?? null;
}

export async function hasLiveListing(dbOrClient, lotId) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT 1
     FROM auction_listing
     WHERE lot_id = $1 AND listing_status = ANY($2::text[])
     LIMIT 1`,
    [lotId, ACTIVE_LISTING_STATUSES],
  );
  return rows.length > 0;
}
