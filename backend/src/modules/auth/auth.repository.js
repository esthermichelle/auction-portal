const { run } = require('../../db/pool');
// auth: SQL only. Every function takes an optional client as its last argument.
// Scope: register, login, JWT, eligibility check (Feature 3: account_status=active, verification=approved, dealer tax card valid past session end)
module.exports = {};
