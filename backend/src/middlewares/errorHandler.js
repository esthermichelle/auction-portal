import { env } from '../config/env.js';

function translateBodyParserError(err) {
  if (err?.type === 'entity.too.large') {
    return { statusCode: 413, message: 'Request payload too large' };
  }

  if (err?.type === 'entity.parse.failed') {
    return { statusCode: 400, message: 'Malformed JSON request body' };
  }

  return null;
}

export function errorHandler(err, req, res, _next) {
  const bodyParserError = translateBodyParserError(err);
  if (bodyParserError) {
    res
      .status(bodyParserError.statusCode)
      .json({ error: bodyParserError.message });
    return;
  }

  const nodeEnv = req?.app?.locals?.config?.nodeEnv ?? env.nodeEnv;
  const isOperational = Boolean(err?.isOperational);
  const statusCode =
    isOperational &&
    Number.isInteger(err?.statusCode) &&
    err.statusCode >= 400 &&
    err.statusCode < 600
      ? err.statusCode
      : 500;

  if (!isOperational || statusCode >= 500) {
    console.error(err);
  }

  // Never leak internal error details for unexpected programming errors in production.
  const message =
    isOperational || nodeEnv !== 'production'
      ? err?.message || 'Internal server error'
      : 'Internal server error';

  const body = { error: message };

  if (isOperational && err.details !== undefined) {
    body.details = err.details;
  }

  res.status(statusCode).json(body);
}
