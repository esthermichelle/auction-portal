const { withTransaction } = require('../../db/pool');
// settlement: business rules. Use withTransaction() whenever several repository calls must succeed together.
// Scope: EXTRA FEATURE: close session, pick winners, refund non-winners, seller/admin approval, Process Defaults, fresh auction
module.exports = {};
