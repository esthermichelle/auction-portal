const { withTransaction } = require('../../db/pool');
// users: business rules. Use withTransaction() whenever several repository calls must succeed together.
// Scope: profiles, verification review, account status
module.exports = {};
