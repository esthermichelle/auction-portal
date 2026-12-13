import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';

// protects unauthenticated state-changing endpoints (login, register) against CSRF

export function verifyOriginAndContentType(req, _res, next) {
  const contentType = (req.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  // Requiring application/json blocks classic HTML form-based CSRF submissions.
  if (contentType !== 'application/json') {
    return next(new AppError(415, 'Content-Type must be application/json'));
  }

  // defense-in-depth on top of CORS preflight: browsers send Origin on POST,
  // while non-browser clients (curl, Supertest) omit it (undefined) and pass through.
  const allowedOrigins =
    req.app?.locals?.config?.corsOrigins ?? env.corsOrigins;
  const origin = req.get('origin')?.trim();

  if (origin !== undefined && !allowedOrigins.includes(origin)) {
    return next(new AppError(403, 'Untrusted origin'));
  }

  next();
}
