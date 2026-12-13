import { AppError } from '../errors/AppError.js';
import { timingSafeStringEqual } from '../modules/auth/session.utils.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function verifyCsrf(req, _res, next) {
  if (SAFE_METHODS.has(req.method?.toUpperCase())) {
    return next();
  }

  const headerToken = req.get('X-CSRF-Token');
  const sessionToken = req.session?.csrfToken;

  if (!timingSafeStringEqual(headerToken, sessionToken)) {
    return next(new AppError(403, 'Invalid or missing CSRF token'));
  }

  next();
}
