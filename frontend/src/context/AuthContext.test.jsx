import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, setCsrfToken } from '../api/client.js';
import { AuthProvider, useAuth } from './AuthContext.jsx';

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

const ADMIN_USER = {
  userId: '1',
  email: 'admin@example.com',
  username: 'admin_user',
  userRole: 'ADMIN',
  accountStatus: 'ACTIVE',
};

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="loading">{String(auth.isLoading)}</span>
      <span data-testid="authenticated">{String(auth.isAuthenticated)}</span>
      <span data-testid="email">{auth.user?.email ?? 'none'}</span>
      <span data-testid="role">{auth.user?.userRole ?? 'none'}</span>
      <span data-testid="defaulted">{String(auth.isDefaulted)}</span>
      <span data-testid="tax-expired">{String(auth.isDealerTaxExpired)}</span>
      <span data-testid="readonly">{String(auth.isReadOnly)}</span>
      <button
        type="button"
        onClick={() =>
          auth.login('admin@example.com', 'Strong Password 2026!').catch(() => {})
        }
      >
        do-login
      </button>
      <button
        type="button"
        onClick={() =>
          auth
            .register({
              email: 'bidder@example.com',
              username: 'bidder_one',
              password: 'Strong Unique Passphrase 2026!',
              bidderType: 'INDIVIDUAL',
              fname: 'Ahmed',
              minit: null,
              lname: 'Hassan',
              nationalId: '28501011234567',
            })
            .catch(() => {})
        }
      >
        do-register
      </button>
      <button type="button" onClick={() => auth.logout()}>
        do-logout
      </button>
      <button
        type="button"
        onClick={() => apiRequest('/api/protected-thing').catch(() => {})}
      >
        do-protected
      </button>
    </div>
  );
}

function renderProbe() {
  return render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
}

describe('AuthContext (cookie sessions)', () => {
  beforeEach(() => {
    setCsrfToken(null);
    vi.restoreAllMocks();
  });
  afterEach(() => setCsrfToken(null));

  it('bootstraps from GET /api/auth/me and restores user + CSRF token', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') {
        return jsonResponse(200, { user: ADMIN_USER, csrfToken: 'csrf-bootstrap' });
      }
      return jsonResponse(204, null);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderProbe();

    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('admin@example.com'));
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/me');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include');

    // CSRF restored from /me must be attached to the next unsafe request.
    fireEvent.click(screen.getByText('do-logout'));
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('false'));
    const logoutCall = fetchMock.mock.calls.find((c) => c[0] === '/api/auth/logout');
    expect(logoutCall).toBeTruthy();
    expect(logoutCall[1].method).toBe('POST');
    expect(logoutCall[1].headers.get('X-CSRF-Token')).toBe('csrf-bootstrap');
  });

  it('treats a 401 bootstrap as unauthenticated, not loading forever', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: 'Authentication required' })),
    );

    renderProbe();

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
    expect(screen.getByTestId('authenticated').textContent).toBe('false');
    expect(screen.getByTestId('email').textContent).toBe('none');
  });

  it('applies user and CSRF token returned by login', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'Authentication required' });
      if (url === '/api/auth/login') {
        return jsonResponse(200, { user: ADMIN_USER, csrfToken: 'csrf-login' });
      }
      return jsonResponse(204, null);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    fireEvent.click(screen.getByText('do-login'));
    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('admin@example.com'));

    fireEvent.click(screen.getByText('do-logout'));
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('false'));
    const logoutCall = fetchMock.mock.calls.find((c) => c[0] === '/api/auth/logout');
    expect(logoutCall[1].headers.get('X-CSRF-Token')).toBe('csrf-login');
  });

  it('applies the session returned by registration (no separate login needed)', async () => {
    const bidder = {
      userId: '7',
      email: 'bidder@example.com',
      username: 'bidder_one',
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'PENDING',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/auth/me') return jsonResponse(401, { error: 'Authentication required' });
        if (url === '/api/auth/register') {
          return jsonResponse(201, { user: bidder, csrfToken: 'csrf-register' });
        }
        return jsonResponse(204, null);
      }),
    );

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    fireEvent.click(screen.getByText('do-register'));
    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('bidder@example.com'));
    expect(screen.getByTestId('role').textContent).toBe('BIDDER');
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
  });

  it('keeps DEFAULTED accounts authenticated (read-only), with dealer tax expiry derived', async () => {
    const defaultedDealer = {
      userId: '9',
      email: 'dealer@example.com',
      username: 'dealer_one',
      userRole: 'BIDDER',
      accountStatus: 'DEFAULTED',
      bidderType: 'DEALER',
      verificationStatus: 'VERIFIED',
      taxCardExpiryDate: '2000-01-01',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) =>
        url === '/api/auth/me'
          ? jsonResponse(200, { user: defaultedDealer, csrfToken: 'csrf-x' })
          : jsonResponse(204, null),
      ),
    );

    renderProbe();

    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('dealer@example.com'));
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('defaulted').textContent).toBe('true');
    expect(screen.getByTestId('tax-expired').textContent).toBe('true');
    expect(screen.getByTestId('readonly').textContent).toBe('true');
  });

  it('calls the real logout endpoint and clears state', async () => {
    const fetchMock = vi.fn(async (url) =>
      url === '/api/auth/me'
        ? jsonResponse(200, { user: ADMIN_USER, csrfToken: 'csrf-1' })
        : jsonResponse(204, null),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('true'));

    fireEvent.click(screen.getByText('do-logout'));
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('false'));
    expect(fetchMock.mock.calls.some((c) => c[0] === '/api/auth/logout' && c[1].method === 'POST')).toBe(true);
  });

  it('a stale bootstrap 401 cannot clear a session established by login', async () => {
    let resolveMe;
    const mePromise = new Promise((resolve) => {
      resolveMe = resolve;
    });
    const onUnauthorized = vi.fn();
    window.addEventListener('auth:unauthorized', onUnauthorized);

    const fetchMock = vi.fn((url) => {
      if (url === '/api/auth/me') return mePromise;
      if (url === '/api/auth/login') {
        return Promise.resolve(
          jsonResponse(200, { user: ADMIN_USER, csrfToken: 'csrf-login' }),
        );
      }
      if (url === '/api/auth/logout') return Promise.resolve(jsonResponse(204, null));
      return Promise.resolve(jsonResponse(404, { error: 'not found' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderProbe();
    // Bootstrap still in flight; login starts and wins the race.
    fireEvent.click(screen.getByText('do-login'));
    await waitFor(() =>
      expect(screen.getByTestId('email').textContent).toBe('admin@example.com'),
    );

    // The earlier /me now resolves with 401: it must be ignored entirely.
    await act(async () => {
      resolveMe(jsonResponse(401, { error: 'Authentication required' }));
    });
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('email').textContent).toBe('admin@example.com');
    expect(onUnauthorized).not.toHaveBeenCalled();

    // The login CSRF token survived: logout still sends it.
    fireEvent.click(screen.getByText('do-logout'));
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('false'));
    const logoutCall = fetchMock.mock.calls.find((c) => c[0] === '/api/auth/logout');
    expect(logoutCall[1].headers.get('X-CSRF-Token')).toBe('csrf-login');

    window.removeEventListener('auth:unauthorized', onUnauthorized);
  });

  it('a stale bootstrap 401 cannot clear a session established by registration', async () => {
    let resolveMe;
    const mePromise = new Promise((resolve) => {
      resolveMe = resolve;
    });
    const bidder = {
      userId: '7',
      email: 'bidder@example.com',
      username: 'bidder_one',
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'PENDING',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (url === '/api/auth/me') return mePromise;
        if (url === '/api/auth/register') {
          return Promise.resolve(
            jsonResponse(201, { user: bidder, csrfToken: 'csrf-register' }),
          );
        }
        return Promise.resolve(jsonResponse(404, { error: 'not found' }));
      }),
    );

    renderProbe();
    fireEvent.click(screen.getByText('do-register'));
    await waitFor(() =>
      expect(screen.getByTestId('email').textContent).toBe('bidder@example.com'),
    );

    await act(async () => {
      resolveMe(jsonResponse(401, { error: 'Authentication required' }));
    });
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('email').textContent).toBe('bidder@example.com');
  });

  it('wrong-credentials login does not dispatch the global unauthorized event', async () => {
    const onUnauthorized = vi.fn();
    window.addEventListener('auth:unauthorized', onUnauthorized);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) =>
        url === '/api/auth/login'
          ? jsonResponse(401, { error: 'Invalid email or password' })
          : jsonResponse(401, { error: 'Authentication required' }),
      ),
    );

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    fireEvent.click(screen.getByText('do-login'));
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
    expect(screen.getByTestId('authenticated').textContent).toBe('false');
    expect(onUnauthorized).not.toHaveBeenCalled();

    window.removeEventListener('auth:unauthorized', onUnauthorized);
  });

  it('a 401 from a normal authenticated request clears the session and dispatches the event', async () => {
    const onUnauthorized = vi.fn();
    window.addEventListener('auth:unauthorized', onUnauthorized);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) =>
        url === '/api/auth/me'
          ? jsonResponse(200, { user: ADMIN_USER, csrfToken: 'csrf-1' })
          : jsonResponse(401, { error: 'Authentication required' }),
      ),
    );

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('true'));

    fireEvent.click(screen.getByText('do-protected'));
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('false'));
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    window.removeEventListener('auth:unauthorized', onUnauthorized);
  });

  it('isReadOnly tracks DEFAULTED only; expired dealer tax is independent', async () => {
    const cases = [
      {
        name: 'ACTIVE individual',
        user: { accountStatus: 'ACTIVE', bidderType: 'INDIVIDUAL' },
        isReadOnly: 'false',
        isDealerTaxExpired: 'false',
      },
      {
        name: 'DEFAULTED bidder',
        user: { accountStatus: 'DEFAULTED', bidderType: 'INDIVIDUAL' },
        isReadOnly: 'true',
        isDealerTaxExpired: 'false',
      },
      {
        name: 'ACTIVE dealer with valid card',
        user: {
          accountStatus: 'ACTIVE',
          bidderType: 'DEALER',
          taxCardExpiryDate: '2999-12-31',
        },
        isReadOnly: 'false',
        isDealerTaxExpired: 'false',
      },
      {
        name: 'ACTIVE dealer with expired card',
        user: {
          accountStatus: 'ACTIVE',
          bidderType: 'DEALER',
          taxCardExpiryDate: '2000-01-01',
        },
        isReadOnly: 'false',
        isDealerTaxExpired: 'true',
      },
      {
        name: 'DEFAULTED dealer with expired card',
        user: {
          accountStatus: 'DEFAULTED',
          bidderType: 'DEALER',
          taxCardExpiryDate: '2000-01-01',
        },
        isReadOnly: 'true',
        isDealerTaxExpired: 'true',
      },
    ];

    for (const testCase of cases) {
      cleanup();
      setCsrfToken(null);
      const user = {
        userId: '5',
        email: 'case@example.com',
        username: 'case_user',
        userRole: 'BIDDER',
        verificationStatus: 'VERIFIED',
        ...testCase.user,
      };
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url) =>
          url === '/api/auth/me'
            ? jsonResponse(200, { user, csrfToken: 'csrf-case' })
            : jsonResponse(204, null),
        ),
      );
      renderProbe();
      await waitFor(() =>
        expect(screen.getByTestId('email').textContent).toBe('case@example.com'),
      );
      expect(screen.getByTestId('readonly').textContent, testCase.name).toBe(testCase.isReadOnly);
      expect(screen.getByTestId('tax-expired').textContent, testCase.name).toBe(
        testCase.isDealerTaxExpired,
      );
      expect(screen.getByTestId('authenticated').textContent, testCase.name).toBe('true');
    }
  });
});
