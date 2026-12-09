const { withTransaction } = require('../../db/pool');
// sessions: business rules. Use withTransaction() whenever several repository calls must succeed together.
// Scope: auction sessions, item_session listings, bidder registration + deposit (one transaction)
module.exports = {};
