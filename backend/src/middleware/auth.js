const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config/env');
const HttpError = require('./httpError');

function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Missing token'));
  try {
    req.user = jwt.verify(token, jwtSecret); // { user_id, role }
    next();
  } catch {
    next(new HttpError(401, 'Invalid token'));
  }
}

const requireRole = (...roles) => (req, _res, next) =>
  roles.includes(req.user?.role) ? next() : next(new HttpError(403, 'Forbidden'));

module.exports = { authenticate, requireRole };
