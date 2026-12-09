const { withTransaction } = require('../../db/pool');
// auth: business rules. Use withTransaction() whenever several repository calls must succeed together.
// Scope: register, login, JWT, eligibility check (Feature 3: account_status=active, verification=approved, dealer tax card valid past session end)
module.exports = {};
