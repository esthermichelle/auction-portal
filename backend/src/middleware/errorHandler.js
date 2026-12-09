// Postgres trigger/constraint errors (our business rules live in the DB too) become 400s.
module.exports = (err, _req, res, _next) => {
  const status = err.status || (err.code && /^(P0001|23)/.test(err.code) ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message });
};
