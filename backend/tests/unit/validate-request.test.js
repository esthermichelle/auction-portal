import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppError } from '../../src/errors/AppError.js';
import { validateRequest } from '../../src/middlewares/validateRequest.js';

function createExpress5LikeReq({ params = {}, query = {}, body = {} } = {}) {
  const req = { params, body };
  // Mimic Express 5's read-only req.query getter so any assignment throws TypeError.
  Object.defineProperty(req, 'query', {
    get() {
      return query;
    },
    enumerable: true,
  });
  return req;
}

const sampleSchema = {
  params: z.object({
    id: z.coerce.number().int().positive(),
  }),
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
  }),
  body: z.object({
    email: z.email(),
  }),
};

describe('validateRequest', () => {
  it('throws TypeError when called without a schemas object', () => {
    expect(() => validateRequest(null)).toThrow(TypeError);
  });

  it('parses params, query, and body onto req.validated without mutating read-only req.query', () => {
    const middleware = validateRequest(sampleSchema);
    const req = createExpress5LikeReq({
      params: { id: '42' },
      query: { page: '3' },
      body: { email: 'bidder@example.com' },
    });
    const next = vi.fn();

    middleware(req, {}, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.validated).toEqual({
      params: { id: 42 },
      query: { page: 3 },
      body: { email: 'bidder@example.com' },
    });
    expect(typeof req.query.page).toBe('string');
  });

  it('applies Zod defaults onto req.validated.query when query param is omitted', () => {
    const middleware = validateRequest(sampleSchema);
    const req = createExpress5LikeReq({
      params: { id: '7' },
      query: {},
      body: { email: 'bidder@example.com' },
    });
    const next = vi.fn();

    middleware(req, {}, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.validated.query).toEqual({ page: 1 });
  });

  it('forwards an operational 400 AppError with field details across params, query, and body', () => {
    const middleware = validateRequest(sampleSchema);
    const req = createExpress5LikeReq({
      params: { id: 'not-a-number' },
      query: { page: '0' },
      body: { email: 'invalid-email' },
    });
    const next = vi.fn();

    middleware(req, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe('Validation failed');
    expect(err.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ location: 'params', path: 'id' }),
        expect.objectContaining({ location: 'query', path: 'page' }),
        expect.objectContaining({ location: 'body', path: 'email' }),
      ]),
    );
    expect(req.validated).toBeUndefined();
  });
});
