const repo = require('./items.repository');

// Business rules live here, not in controllers or repositories.
async function listAvailable() {
  return repo.findAvailable();
}
module.exports = { listAvailable };
