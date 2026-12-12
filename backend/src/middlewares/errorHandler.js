import { env } from '../config/env.js';

export function createErrorHandler({
  nodeEnv = env.nodeEnv,
  logger = console,
} = {}) {
  return (err, _req, res, _next) => {
    const isOperational = Boolean(err?.isOperational);
    const statusCode =
      isOperational &&
      Number.isInteger(err?.statusCode) &&
      err.statusCode >= 400 &&
      err.statusCode < 600
        ? err.statusCode
        : 500;

    if (!isOperational || statusCode >= 500) {
      logger.error(err);
    }

    const message =
      isOperational || nodeEnv !== 'production'
        ? err?.message || 'Internal server error'
        : 'Internal server error';

    const body = { error: message };

    if (isOperational && err.details !== undefined) {
      body.details = err.details;
    }

    res.status(statusCode).json(body);
  };
}

export const errorHandler = createErrorHandler();
