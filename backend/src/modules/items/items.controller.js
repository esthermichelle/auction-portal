const service = require('./items.service');

// req/res only: parse input, call the service, send the response.
async function list(_req, res, next) {
  try { res.json(await service.listAvailable()); } catch (e) { next(e); }
}
module.exports = { list };
