import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/errors/AppError.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { notFoundHandler } from '../../src/middlewares/notFoundHandler.js';

function createMockReq(nodeEnv = 'production') {
  return { app: { locals: { config: { nodeEnv } } } };
}

function createMockRes() {
  return {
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
}

describe('AppError, notFoundHandler, and errorHandler', () => {
  let errorSpy;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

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
    const res = createMockRes();

    errorHandler(
      new AppError(409, 'Email already exists'),
      createMockReq('production'),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'Email already exists' });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('includes details for operational errors when provided', () => {
    const res = createMockRes();
    const details = [
      { location: 'body', path: 'email', message: 'Invalid email' },
    ];

    errorHandler(
      new AppError(400, 'Validation failed', details),
      createMockReq('production'),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'Validation failed',
      details,
    });
  });

  it('hides internal details on programming errors in production and logs them', () => {
    const res = createMockRes();
    const err = new Error('Sensitive SQL connection detail');

    errorHandler(err, createMockReq('production'), res, vi.fn());

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(errorSpy).toHaveBeenCalledWith(err);
  });

  it('exposes programming error messages outside production for debugging', () => {
    const res = createMockRes();
    const err = new Error('Sensitive SQL connection detail');

    errorHandler(err, createMockReq('development'), res, vi.fn());

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Sensitive SQL connection detail' });
    expect(errorSpy).toHaveBeenCalledWith(err);
  });

  it('returns 413 for oversized JSON payloads without logging a server error', () => {
    const res = createMockRes();
    const err = Object.assign(new Error('request entity too large'), {
      status: 413,
      type: 'entity.too.large',
    });

    errorHandler(err, createMockReq('production'), res, vi.fn());

    expect(res.statusCode).toBe(413);
    expect(res.body).toEqual({ error: 'Request payload too large' });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('returns 400 for malformed JSON request bodies without logging a server error', () => {
    const res = createMockRes();
    const err = Object.assign(new SyntaxError('Unexpected token'), {
      status: 400,
      type: 'entity.parse.failed',
    });

    errorHandler(err, createMockReq('production'), res, vi.fn());

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Malformed JSON request body' });
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
