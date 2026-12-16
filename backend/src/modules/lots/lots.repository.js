import { ITEM_TYPES } from '../../config/constants.js';
import { pool } from '../../db/pool.js';

const ITEM_DETAIL_SELECT = `
  SELECT
    i.item_id,
    i.lot_id,
    i.item_type,
    i.item_status,
    i.description,
    i.photo_url,
    i.yard_id,
    i.body_id,
    ss.yard_name,
    ss.location,
    gb.body_name,
    gb.contact_information,
    c.chassis_number,
    c.engine_cc,
    c.condition,
    s.material_type,
    s.estimated_weight
  FROM item i
  JOIN storage_site ss ON ss.yard_id = i.yard_id
  LEFT JOIN government_body gb ON gb.body_id = i.body_id
  LEFT JOIN car c ON c.item_id = i.item_id
  LEFT JOIN scrap s ON s.item_id = i.item_id
`;

function mapLotHeader(row) {
  return {
    lotId: row.lot_id,
    lotType: row.lot_type,
    lotStatus: row.lot_status,
  };
}

function mapStorageSiteFromItemRow(row) {
  return {
    yardId: row.yard_id,
    yardName: row.yard_name,
    location: row.location,
  };
}

function mapItemRow(row) {
  const base = {
    itemId: row.item_id,
    lotId: row.lot_id,
    itemType: row.item_type,
    itemStatus: row.item_status,
    description: row.description,
    photoUrl: row.photo_url,
    yardId: row.yard_id,
    bodyId: row.body_id,
    governmentBody: row.body_id
      ? {
          bodyId: row.body_id,
          bodyName: row.body_name,
          contactInformation: row.contact_information,
        }
      : null,
  };

  if (row.item_type === ITEM_TYPES.CAR) {
    return {
      ...base,
      chassisNumber: row.chassis_number,
      engineCc: row.engine_cc,
      condition: row.condition,
    };
  }

  return {
    ...base,
    materialType: row.material_type,
    estimatedWeight: row.estimated_weight,
  };
}

function buildLotFilterWhere(filters) {
  const conditions = [];
  const params = [];

  const addCondition = (clauseTemplate, value) => {
    if (value === undefined) {
      return;
    }
    params.push(value);
    conditions.push(clauseTemplate.replace('?', `$${params.length}`));
  };

  addCondition('l.lot_type = ?', filters.lotType);
  addCondition('l.lot_status = ?', filters.lotStatus);
  addCondition(
    'EXISTS (SELECT 1 FROM item i WHERE i.lot_id = l.lot_id AND i.yard_id = ?)',
    filters.yardId,
  );
  addCondition(
    'EXISTS (SELECT 1 FROM item i WHERE i.lot_id = l.lot_id AND i.body_id = ?)',
    filters.bodyId,
  );

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereSql, params };
}

async function attachItemsToLots(lots, client) {
  if (lots.length === 0) {
    return [];
  }

  const lotIds = lots.map((lot) => lot.lotId);
  const { rows } = await client.query(
    `${ITEM_DETAIL_SELECT}
     WHERE i.lot_id = ANY($1::bigint[])
     ORDER BY i.lot_id ASC, i.item_id ASC`,
    [lotIds],
  );

  const itemsByLotId = new Map();
  const storageSiteByLotId = new Map();

  for (const row of rows) {
    if (!itemsByLotId.has(row.lot_id)) {
      itemsByLotId.set(row.lot_id, []);
      storageSiteByLotId.set(row.lot_id, mapStorageSiteFromItemRow(row));
    }
    itemsByLotId.get(row.lot_id).push(mapItemRow(row));
  }

  return lots.map((lot) => ({
    ...lot,
    storageSite: storageSiteByLotId.get(lot.lotId) ?? null,
    items: itemsByLotId.get(lot.lotId) ?? [],
  }));
}

// --- Reads ---

export async function findLots(filters, { limit, offset }, client = pool) {
  const { whereSql, params } = buildLotFilterWhere(filters);
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const { rows } = await client.query(
    `WITH filtered AS (
       SELECT l.lot_id, l.lot_type, l.lot_status
       FROM lot l
       ${whereSql}
     ), page AS (
       SELECT lot_id, lot_type, lot_status
       FROM filtered
       ORDER BY lot_id ASC
       LIMIT ${limitParam} OFFSET ${offsetParam}::bigint
     )
     SELECT totals.total_items, p.lot_id, p.lot_type, p.lot_status
     FROM (SELECT COUNT(*)::int AS total_items FROM filtered) totals
     LEFT JOIN page p ON TRUE
     ORDER BY p.lot_id ASC`,
    [...params, limit, offset],
  );

  const totalItems = rows[0].total_items;
  const lotHeaders = rows
    .filter((row) => row.lot_id !== null)
    .map(mapLotHeader);
  const items = await attachItemsToLots(lotHeaders, client);

  return { totalItems, items };
}

export async function findLotById(lotId, client = pool) {
  const { rows } = await client.query(
    `SELECT lot_id, lot_type, lot_status
     FROM lot
     WHERE lot_id = $1`,
    [lotId],
  );

  if (!rows[0]) {
    return null;
  }

  const [lot] = await attachItemsToLots([mapLotHeader(rows[0])], client);
  return lot;
}

export async function findItemById(itemId, client = pool) {
  const { rows } = await client.query(
    `${ITEM_DETAIL_SELECT}
     WHERE i.item_id = $1`,
    [itemId],
  );

  return rows[0] ? mapItemRow(rows[0]) : null;
}

export async function findItemLotId(itemId, client) {
  const { rows } = await client.query(
    `SELECT lot_id FROM item WHERE item_id = $1`,
    [itemId],
  );

  return rows[0] ? rows[0].lot_id : null;
}

// --- Locks & Integrity Checks ---

export async function lockLotById(lotId, client) {
  const { rows } = await client.query(
    `SELECT lot_id, lot_type, lot_status
     FROM lot
     WHERE lot_id = $1
     FOR UPDATE`,
    [lotId],
  );

  return rows[0] ? mapLotHeader(rows[0]) : null;
}

// FOR KEY SHARE allows concurrent lots to reference the same yard while
// blocking a simultaneous DELETE on that storage_site row.
export async function lockStorageSiteExists(yardId, client) {
  const { rows } = await client.query(
    `SELECT yard_id
     FROM storage_site
     WHERE yard_id = $1
     FOR KEY SHARE`,
    [yardId],
  );

  return rows.length > 0;
}

export async function lockGovernmentBodiesExist(bodyIds, client) {
  if (bodyIds.length === 0) {
    return true;
  }

  const { rows } = await client.query(
    `SELECT body_id
     FROM government_body
     WHERE body_id = ANY($1::bigint[])
     ORDER BY body_id ASC
     FOR KEY SHARE`,
    [bodyIds],
  );

  return rows.length === bodyIds.length;
}

export async function hasAuctionListings(lotId, client) {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM auction_listing WHERE lot_id = $1
     ) AS has_listings`,
    [lotId],
  );

  return rows[0].has_listings;
}

export async function findLotYardId(lotId, client) {
  const { rows } = await client.query(
    `SELECT yard_id
     FROM item
     WHERE lot_id = $1
     ORDER BY item_id ASC
     LIMIT 1`,
    [lotId],
  );

  return rows[0] ? rows[0].yard_id : null;
}

export async function countLotItems(lotId, client) {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS count
     FROM item
     WHERE lot_id = $1`,
    [lotId],
  );

  return rows[0].count;
}

// --- Writes ---

export async function insertLot(lotType, client) {
  const { rows } = await client.query(
    `INSERT INTO lot (lot_type)
     VALUES ($1)
     RETURNING lot_id, lot_type, lot_status`,
    [lotType],
  );

  return mapLotHeader(rows[0]);
}

export async function insertItemWithSubtype({ lotId, yardId, item }, client) {
  const itemRes = await client.query(
    `INSERT INTO item (
       item_type, description, photo_url, body_id, yard_id, lot_id
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING item_id`,
    [
      item.itemType,
      item.description,
      item.photoUrl,
      item.bodyId,
      yardId,
      lotId,
    ],
  );
  const itemId = itemRes.rows[0].item_id;

  if (item.itemType === ITEM_TYPES.CAR) {
    await client.query(
      `INSERT INTO car (
         item_id, item_type, chassis_number, engine_cc, condition
       )
       VALUES ($1, $2, $3, $4, $5)`,
      [
        itemId,
        ITEM_TYPES.CAR,
        item.chassisNumber,
        item.engineCc,
        item.condition,
      ],
    );
  } else {
    await client.query(
      `INSERT INTO scrap (
         item_id, item_type, material_type, estimated_weight
       )
       VALUES ($1, $2, $3, $4)`,
      [itemId, ITEM_TYPES.SCRAP, item.materialType, item.estimatedWeight],
    );
  }

  return itemId;
}

export async function updateLotItemsYard(lotId, yardId, client) {
  await client.query(
    `UPDATE item
     SET yard_id = $2
     WHERE lot_id = $1`,
    [lotId, yardId],
  );
}

export async function deleteLotCascade(lotId, client) {
  await client.query(
    `DELETE FROM car
     WHERE item_id IN (SELECT item_id FROM item WHERE lot_id = $1)`,
    [lotId],
  );
  await client.query(
    `DELETE FROM scrap
     WHERE item_id IN (SELECT item_id FROM item WHERE lot_id = $1)`,
    [lotId],
  );
  await client.query(`DELETE FROM item WHERE lot_id = $1`, [lotId]);
  await client.query(`DELETE FROM lot WHERE lot_id = $1`, [lotId]);
}

export async function updateItemBase(
  itemId,
  { description, photoUrl, bodyId },
  client,
) {
  const hasPhotoUrl = photoUrl !== undefined;
  const hasBodyId = bodyId !== undefined;

  await client.query(
    `UPDATE item
     SET description = COALESCE($2, description),
         photo_url = CASE WHEN $3::boolean THEN $4 ELSE photo_url END,
         body_id = CASE WHEN $5::boolean THEN $6 ELSE body_id END
     WHERE item_id = $1`,
    [
      itemId,
      description ?? null,
      hasPhotoUrl,
      photoUrl ?? null,
      hasBodyId,
      bodyId ?? null,
    ],
  );
}

export async function updateCarSubtype(
  itemId,
  { chassisNumber, engineCc, condition },
  client,
) {
  const hasEngineCc = engineCc !== undefined;
  const hasCondition = condition !== undefined;

  await client.query(
    `UPDATE car
     SET chassis_number = COALESCE($2, chassis_number),
         engine_cc = CASE WHEN $3::boolean THEN $4 ELSE engine_cc END,
         condition = CASE WHEN $5::boolean THEN $6 ELSE condition END
     WHERE item_id = $1`,
    [
      itemId,
      chassisNumber ?? null,
      hasEngineCc,
      engineCc ?? null,
      hasCondition,
      condition ?? null,
    ],
  );
}

export async function updateScrapSubtype(
  itemId,
  { materialType, estimatedWeight },
  client,
) {
  await client.query(
    `UPDATE scrap
     SET material_type = COALESCE($2, material_type),
         estimated_weight = COALESCE($3, estimated_weight)
     WHERE item_id = $1`,
    [itemId, materialType ?? null, estimatedWeight ?? null],
  );
}

export async function deleteItemWithSubtype(itemId, itemType, client) {
  if (itemType === ITEM_TYPES.CAR) {
    await client.query(`DELETE FROM car WHERE item_id = $1`, [itemId]);
  } else {
    await client.query(`DELETE FROM scrap WHERE item_id = $1`, [itemId]);
  }

  await client.query(`DELETE FROM item WHERE item_id = $1`, [itemId]);
}
