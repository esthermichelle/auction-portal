import { AppError } from '../errors/AppError.js';

export function notFoundHandler(_req, _res, next) {
  return next(new AppError(404, 'Not found'));
}
