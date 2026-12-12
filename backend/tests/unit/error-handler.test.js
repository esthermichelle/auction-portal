import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/errors/AppError.js';
import { createErrorHandler } from '../../src/middlewares/errorHandler.js';
import { notFoundHandler } from '../../src/middlewares/notFoundHandler.js';

function createMockRes() {
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('AppError, notFoundHandler, and errorHandler', () => {
  it('constructs AppError as an operational Error with statusCode and optional details', () => {
    const err = new AppError(403, 'Forbidden');

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(AppError);
    expect(err.name).toBe('AppError');
    expect(err.statusCode).toBe(403);
    expect(err.message).toBe('Forbidden');
    expect(err.isOperational).toBe(true);
    expect('details' in err).toBe(false);
  });

  it('notFoundHandler forwards an operational 404 AppError to next', () => {
    const next = vi.fn();

    notFoundHandler({}, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    const forwardedErr = next.mock.calls[0][0];
    expect(forwardedErr).toBeInstanceOf(AppError);
    expect(forwardedErr.statusCode).toBe(404);
    expect(forwardedErr.message).toBe('Not found');
  });

  it('returns operational 4xx errors without logging server errors', () => {
    const logger = { error: vi.fn() };
    const handler = createErrorHandler({ nodeEnv: 'production', logger });
    const res = createMockRes();

    handler(new AppError(409, 'Email already exists'), {}, res, vi.fn());

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'Email already exists' });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('includes details for operational errors when provided', () => {
    const logger = { error: vi.fn() };
    const handler = createErrorHandler({ nodeEnv: 'production', logger });
    const res = createMockRes();
    const details = [
      { location: 'body', path: 'email', message: 'Invalid email' },
    ];

    handler(new AppError(400, 'Validation failed', details), {}, res, vi.fn());

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'Validation failed',
      details,
    });
  });

  it('hides internal details on programming errors in production and logs them', () => {
    const logger = { error: vi.fn() };
    const handler = createErrorHandler({ nodeEnv: 'production', logger });
    const res = createMockRes();
    const err = new Error('Sensitive SQL connection detail');

    handler(err, {}, res, vi.fn());

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(logger.error).toHaveBeenCalledWith(err);
  });

  it('exposes programming error messages outside production for debugging', () => {
    const logger = { error: vi.fn() };
    const handler = createErrorHandler({ nodeEnv: 'development', logger });
    const res = createMockRes();
    const err = new Error('Sensitive SQL connection detail');

    handler(err, {}, res, vi.fn());

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Sensitive SQL connection detail' });
    expect(logger.error).toHaveBeenCalledWith(err);
  });
});
