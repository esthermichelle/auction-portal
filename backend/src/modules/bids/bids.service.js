const { withTransaction } = require('../../db/pool');
// bids: business rules. Use withTransaction() whenever several repository calls must succeed together.
// Scope: place bid (DB trigger enforces deposit, window, increment), bid history
module.exports = {};
