import { AppError } from '../errors/AppError.js';

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required'));
    }

    if (!allowedRoles.includes(req.user.userRole)) {
      return next(new AppError(403, 'Forbidden'));
    }

    next();
  };
}
