import { AppError } from '../errors/AppError.js';

// Blocks self-service mutations for non-ACTIVE accounts ( read-only
// DEFAULTED accounts) while leaving read-only endpoints and logout usable.
export function requireActiveAccount(req, _res, next) {
  if (!req.user) {
    return next(new AppError(401, 'Authentication required'));
  }

  if (req.user.accountStatus !== 'ACTIVE') {
    return next(
      new AppError(403, 'Account is not active. Please contact support.'),
    );
  }

  return next();
}
