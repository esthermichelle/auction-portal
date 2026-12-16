import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiRequest,
  getErrorMessage,
  setCsrfToken,
} from './client.js';

function jsonResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: vi.fn(async () => body),
  };
}

describe('api client', () => {
  beforeEach(() => {
    setCsrfToken(null);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    setCsrfToken(null);
  });

  it('includes credentials on every request', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/api/auth/me');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, options] = fetchMock.mock.calls[0];
    expect(options.credentials).toBe('include');
  });

  it('attaches the CSRF header to unsafe methods only', async () => {
    setCsrfToken('csrf-123');
    const fetchMock = vi.fn(async () => jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/api/auth/logout', { method: 'POST' });
    await apiRequest('/api/auth/me', { method: 'GET' });

    const postHeaders = fetchMock.mock.calls[0][1].headers;
    const getHeaders = fetchMock.mock.calls[1][1].headers;
    expect(postHeaders.get('X-CSRF-Token')).toBe('csrf-123');
    expect(getHeaders.get('X-CSRF-Token')).toBeNull();
  });

  it('works before a CSRF token exists (login/registration)', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { user: {}, csrfToken: 't' }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email: 'a@example.com', password: 'secret' },
    });

    const [, options] = fetchMock.mock.calls[0];
    expect(options.headers.get('X-CSRF-Token')).toBeNull();
    expect(JSON.parse(options.body)).toEqual({
      email: 'a@example.com',
      password: 'secret',
    });
  });

  it('clears the in-memory CSRF token and dispatches auth:unauthorized on 401', async () => {
    setCsrfToken('csrf-123');
    const onUnauthorized = vi.fn();
    window.addEventListener('auth:unauthorized', onUnauthorized);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: 'Authentication required' })),
    );

    await expect(apiRequest('/api/auth/me')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    // Token must be gone: the next unsafe request has no CSRF header.
    const fetchMock = vi.fn(async () => jsonResponse(200, {}));
    vi.stubGlobal('fetch', fetchMock);
    await apiRequest('/api/auth/logout', { method: 'POST' });
    expect(fetchMock.mock.calls[0][1].headers.get('X-CSRF-Token')).toBeNull();

    window.removeEventListener('auth:unauthorized', onUnauthorized);
  });

  it('does not parse JSON for 204 responses', async () => {
    const json = vi.fn(async () => {
      throw new Error('json() must not be called for 204');
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ status: 204, ok: true, json })),
    );

    await expect(apiRequest('/api/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
    expect(json).not.toHaveBeenCalled();
  });

  it('converts backend { error } bodies into ApiError with status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(403, { error: 'Account is not active. Please contact support.' })),
    );

    const err = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email: 'a@example.com', password: 'x' },
    }).catch((e) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
    expect(err.message).toBe('Account is not active. Please contact support.');
    expect(getErrorMessage(err)).toContain('not active');
  });

  it('surfaces backend validation details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(400, {
          error: 'Validation failed',
          details: [{ path: 'nationalId', message: 'National ID must be exactly 14 digits' }],
        }),
      ),
    );

    const err = await apiRequest('/api/auth/register', { method: 'POST', body: {} }).catch(
      (e) => e,
    );
    expect(err.status).toBe(400);
    expect(getErrorMessage(err)).toContain('14 digits');
  });

  it('never persists credentials in web storage', async () => {
    vi.spyOn(Storage.prototype, 'setItem');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { ok: true })));
    setCsrfToken('csrf-123');

    await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email: 'a@example.com', password: 'password-12345' },
    });

    expect(window.localStorage.setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
  });
});
