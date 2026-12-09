const { withTransaction } = require('../../db/pool');
// payments: business rules. Use withTransaction() whenever several repository calls must succeed together.
// Scope: deposit and item payments, final-payment deposit credit, release pass
module.exports = {};
