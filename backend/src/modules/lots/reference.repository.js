import { pool } from '../../db/pool.js';

/**
 * Reference data persistence (storage sites and government bodies).
 * SQL only; an optional client may be passed as the last argument.
 */

const STORAGE_SITE_COLUMNS = {
  yardName: 'yard_name',
  location: 'location',
};

const GOVERNMENT_BODY_COLUMNS = {
  bodyName: 'body_name',
  contactInformation: 'contact_information',
};

function buildUpdate(table, columns, idColumn, id, fields) {
  const sets = [];
  const values = [];
  for (const [key, column] of Object.entries(columns)) {
    if (fields[key] !== undefined) {
      values.push(fields[key]);
      sets.push(`${column} = $${values.length}`);
    }
  }
  if (sets.length === 0) {
    return null;
  }
  values.push(id);
  return {
    text: `UPDATE ${table} SET ${sets.join(', ')} WHERE ${idColumn} = $${values.length}`,
    values,
  };
}

export async function listStorageSites(dbOrClient) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT yard_id, yard_name, location
     FROM storage_site
     ORDER BY yard_id ASC`,
  );
  return rows;
}

export async function findStorageSiteById(dbOrClient, yardId) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT yard_id, yard_name, location
     FROM storage_site
     WHERE yard_id = $1`,
    [yardId],
  );
  return rows[0] ?? null;
}

export async function insertStorageSite(dbOrClient, site) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `INSERT INTO storage_site (yard_name, location)
     VALUES ($1, $2)
     RETURNING yard_id, yard_name, location`,
    [site.yardName, site.location],
  );
  return rows[0];
}

export async function updateStorageSite(dbOrClient, yardId, fields) {
  const db = dbOrClient ?? pool;
  const update = buildUpdate(
    'storage_site',
    STORAGE_SITE_COLUMNS,
    'yard_id',
    yardId,
    fields,
  );
  if (!update) {
    return findStorageSiteById(db, yardId);
  }
  const { rows } = await db.query(
    `${update.text} RETURNING yard_id, yard_name, location`,
    update.values,
  );
  return rows[0] ?? null;
}

export async function listGovernmentBodies(dbOrClient) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT body_id, body_name, contact_information
     FROM government_body
     ORDER BY body_id ASC`,
  );
  return rows;
}

export async function findGovernmentBodyById(dbOrClient, bodyId) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT body_id, body_name, contact_information
     FROM government_body
     WHERE body_id = $1`,
    [bodyId],
  );
  return rows[0] ?? null;
}

export async function insertGovernmentBody(dbOrClient, body) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `INSERT INTO government_body (body_name, contact_information)
     VALUES ($1, $2)
     RETURNING body_id, body_name, contact_information`,
    [body.bodyName, body.contactInformation ?? null],
  );
  return rows[0];
}

export async function updateGovernmentBody(dbOrClient, bodyId, fields) {
  const db = dbOrClient ?? pool;
  const update = buildUpdate(
    'government_body',
    GOVERNMENT_BODY_COLUMNS,
    'body_id',
    bodyId,
    fields,
  );
  if (!update) {
    return findGovernmentBodyById(db, bodyId);
  }
  const { rows } = await db.query(
    `${update.text} RETURNING body_id, body_name, contact_information`,
    update.values,
  );
  return rows[0] ?? null;
}
