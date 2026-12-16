import { pool } from '../../db/pool.js';

const GOVERNMENT_BODY_COLUMNS = 'body_id, body_name, contact_information';

function mapGovernmentBody(row) {
  return {
    bodyId: row.body_id,
    bodyName: row.body_name,
    contactInformation: row.contact_information,
  };
}

export async function findGovernmentBodies({ limit, offset }, client = pool) {
  const { rows } = await client.query(
    `WITH page AS (
       SELECT ${GOVERNMENT_BODY_COLUMNS}
       FROM government_body
       ORDER BY body_id ASC
       LIMIT $1 OFFSET $2::bigint
     )
     SELECT totals.total_items, p.body_id, p.body_name, p.contact_information
     FROM (SELECT COUNT(*)::int AS total_items FROM government_body) totals
     LEFT JOIN page p ON TRUE
     ORDER BY p.body_id ASC`,
    [limit, offset],
  );

  return {
    totalItems: rows[0].total_items,
    items: rows
      .filter((row) => row.body_id !== null)
      .map(mapGovernmentBody),
  };
}

export async function findGovernmentBodyById(bodyId, client = pool) {
  const { rows } = await client.query(
    `SELECT ${GOVERNMENT_BODY_COLUMNS}
     FROM government_body
     WHERE body_id = $1`,
    [bodyId],
  );

  return rows[0] ? mapGovernmentBody(rows[0]) : null;
}

export async function insertGovernmentBody(
  { bodyName, contactInformation = null },
  client = pool,
) {
  const { rows } = await client.query(
    `INSERT INTO government_body (body_name, contact_information)
     VALUES ($1, $2)
     RETURNING ${GOVERNMENT_BODY_COLUMNS}`,
    [bodyName, contactInformation],
  );

  return mapGovernmentBody(rows[0]);
}

export async function updateGovernmentBody(
  bodyId,
  { bodyName, contactInformation },
  client = pool,
) {
  const hasContactInformation = contactInformation !== undefined;
  const { rows } = await client.query(
    `UPDATE government_body
     SET body_name = COALESCE($2, body_name),
         contact_information = CASE
           WHEN $3::boolean THEN $4
           ELSE contact_information
         END
     WHERE body_id = $1
     RETURNING ${GOVERNMENT_BODY_COLUMNS}`,
    [bodyId, bodyName ?? null, hasContactInformation, contactInformation ?? null],
  );

  return rows[0] ? mapGovernmentBody(rows[0]) : null;
}

export async function deleteGovernmentBody(bodyId, client = pool) {
  const { rows } = await client.query(
    `DELETE FROM government_body
     WHERE body_id = $1
     RETURNING body_id`,
    [bodyId],
  );

  return rows.length > 0;
}
