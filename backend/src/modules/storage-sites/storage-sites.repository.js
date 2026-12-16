import { pool } from '../../db/pool.js';

const STORAGE_SITE_COLUMNS = 'yard_id, yard_name, location';

function mapStorageSite(row) {
  return {
    yardId: row.yard_id,
    yardName: row.yard_name,
    location: row.location,
  };
}

export async function findStorageSites({ limit, offset }, client = pool) {
  const { rows } = await client.query(
    `WITH page AS (
       SELECT ${STORAGE_SITE_COLUMNS}
       FROM storage_site
       ORDER BY yard_id ASC
       LIMIT $1 OFFSET $2::bigint
     )
     SELECT totals.total_items, p.yard_id, p.yard_name, p.location
     FROM (SELECT COUNT(*)::int AS total_items FROM storage_site) totals
     LEFT JOIN page p ON TRUE
     ORDER BY p.yard_id ASC`,
    [limit, offset],
  );

  return {
    totalItems: rows[0].total_items,
    items: rows
      .filter((row) => row.yard_id !== null)
      .map(mapStorageSite),
  };
}

export async function findStorageSiteById(yardId, client = pool) {
  const { rows } = await client.query(
    `SELECT ${STORAGE_SITE_COLUMNS}
     FROM storage_site
     WHERE yard_id = $1`,
    [yardId],
  );

  return rows[0] ? mapStorageSite(rows[0]) : null;
}

export async function insertStorageSite({ yardName, location }, client = pool) {
  const { rows } = await client.query(
    `INSERT INTO storage_site (yard_name, location)
     VALUES ($1, $2)
     RETURNING ${STORAGE_SITE_COLUMNS}`,
    [yardName, location],
  );

  return mapStorageSite(rows[0]);
}

export async function updateStorageSite(
  yardId,
  { yardName, location },
  client = pool,
) {
  const { rows } = await client.query(
    `UPDATE storage_site
     SET yard_name = COALESCE($2, yard_name),
         location = COALESCE($3, location)
     WHERE yard_id = $1
     RETURNING ${STORAGE_SITE_COLUMNS}`,
    [yardId, yardName ?? null, location ?? null],
  );

  return rows[0] ? mapStorageSite(rows[0]) : null;
}

export async function deleteStorageSite(yardId, client = pool) {
  const { rows } = await client.query(
    `DELETE FROM storage_site
     WHERE yard_id = $1
     RETURNING yard_id`,
    [yardId],
  );

  return rows.length > 0;
}
