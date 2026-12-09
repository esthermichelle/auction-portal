const { run } = require('../../db/pool');
// bids: SQL only. Every function takes an optional client as its last argument.
// Scope: place bid (DB trigger enforces deposit, window, increment), bid history
module.exports = {};
