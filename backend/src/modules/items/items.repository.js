const { run } = require('../../db/pool');

// SQL only. Accept an optional client so a service can run this inside its transaction.
async function findAvailable(client) {
  const { rows } = await run(client).query(
    `SELECT item_id, item_type, description, photo_url, item_status, yard_id
       FROM item WHERE item_status = 'available' ORDER BY item_id`);
  return rows;
}
module.exports = { findAvailable };
