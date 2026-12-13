import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';

/**
 * Minimal JWT authentication middleware.
 *
 * The auth module (#53) is not merged on main yet, so this file only
 * verifies tokens against the documented contract: a JWT whose payload
 * carries the user id (`user_id`) and the role (`role`), e.g. ADMIN,
 * SELLER or BIDDER. Role values are compared case-insensitively.
 *
 * When #53 lands it should either reuse this middleware or replace
 * `authenticate`/`requireRole` with its own equivalents.
 */
export function authenticate(req, _res, next) {
  const header = req.get('Authorization') ?? '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    next(new AppError(401, 'Authentication required'));
    return;
  }

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    next(new AppError(401, 'Invalid or expired token'));
    return;
  }

  const userId = payload.user_id ?? payload.userId ?? payload.sub;
  const rawRole = payload.role ?? payload.user_role;

  if (userId === undefined || typeof rawRole !== 'string' || !rawRole) {
    next(new AppError(401, 'Invalid or expired token'));
    return;
  }

  req.user = {
    userId,
    user_id: userId,
    role: rawRole.trim().toUpperCase(),
  };
  next();
}

export function requireRole(...roles) {
  const allowed = roles.map((role) => String(role).trim().toUpperCase());

  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(401, 'Authentication required'));
      return;
    }
    if (!allowed.includes(req.user.role)) {
      next(new AppError(403, 'Insufficient permissions'));
      return;
    }
    next();
  };
}
