import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../api/client.js';
import { AuthProvider } from '../context/AuthContext.jsx';
import { Layout } from './Layout.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';
import { StatusBanners } from './StatusBanners.jsx';

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

function renderRoutes() {
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<div>Login marker</div>} />
          <Route path="/unauthorized" element={<div>Unauthorized marker</div>} />
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <Layout>
                  <div>Admin secret</div>
                </Layout>
              </ProtectedRoute>
            }
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

function renderAccountRoute() {
  return render(
    <MemoryRouter initialEntries={['/account']}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<div>Account login marker</div>} />
          <Route
            path="/account"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'SELLER', 'BIDDER']}>
                <Layout><div>Protected account content</div></Layout>
              </ProtectedRoute>
            }
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute and role guards', () => {
  beforeEach(() => setCsrfToken(null));
  afterEach(() => setCsrfToken(null));

  it('requires an authenticated role to view /account', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401, { error: 'Authentication required' })));
    renderAccountRoute();
    await waitFor(() => expect(screen.getByText('Account login marker')).toBeTruthy());
    expect(screen.queryByText('Protected account content')).toBeNull();
  });

  it('redirects unauthenticated visitors to /login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: 'Authentication required' })),
    );
    renderRoutes();
    await waitFor(() => expect(screen.getByText('Login marker')).toBeTruthy());
    expect(screen.queryByText('Admin secret')).toBeNull();
  });

  it('does not let a BIDDER into the admin area', async () => {
    const bidder = {
      userId: '7',
      email: 'bidder@example.com',
      username: 'bidder_one',
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { user: bidder, csrfToken: 'csrf-b' })),
    );
    renderRoutes();
    await waitFor(() => expect(screen.getByText('Unauthorized marker')).toBeTruthy());
    expect(screen.queryByText('Admin secret')).toBeNull();
  });

  it('lets an ADMIN in and shows admin navigation only', async () => {
    const admin = {
      userId: '1',
      email: 'admin@example.com',
      username: 'admin_user',
      userRole: 'ADMIN',
      accountStatus: 'ACTIVE',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { user: admin, csrfToken: 'csrf-a' })),
    );
    renderRoutes();
    await waitFor(() => expect(screen.getByText('Admin secret')).toBeTruthy());
    expect(screen.getByRole('link', { name: /audit logs/i })).toBeTruthy();
  });

  it('logout confirmation is cancellable and confirming calls the backend then goes to /login', async () => {
    const admin = {
      userId: '1',
      email: 'admin@example.com',
      username: 'admin_user',
      userRole: 'ADMIN',
      accountStatus: 'ACTIVE',
    };
    const fetchMock = vi.fn(async (url) =>
      url === '/api/auth/me'
        ? jsonResponse(200, { user: admin, csrfToken: 'csrf-a' })
        : jsonResponse(204, null),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderRoutes();
    await waitFor(() => expect(screen.getByText('Admin secret')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /^log out$/i }));
    await waitFor(() => expect(screen.getByText(/need to log in again/i)).toBeTruthy());
    // Focus is moved inside the dialog.
    await waitFor(() =>
      expect(document.activeElement?.textContent).toMatch(/cancel/i),
    );

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByText(/need to log in again/i)).toBeNull());
    expect(screen.getByText('Admin secret')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^log out$/i }));
    await waitFor(() => expect(screen.getByText(/need to log in again/i)).toBeTruthy());
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /^log out$/i }),
    );

    await waitFor(() => expect(screen.getByText('Login marker')).toBeTruthy());
    expect(fetchMock.mock.calls.some((c) => c[0] === '/api/auth/logout')).toBe(true);
  });

  it('renders DEFAULTED and expired-tax banners without logging the user out', async () => {
    const dealer = {
      userId: '9',
      email: 'dealer@example.com',
      username: 'dealer_one',
      userRole: 'BIDDER',
      accountStatus: 'DEFAULTED',
      bidderType: 'DEALER',
      taxCardExpiryDate: '2000-01-01',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { user: dealer, csrfToken: 'csrf-d' })),
    );
    render(
      <MemoryRouter>
        <AuthProvider>
          <StatusBanners />
          <div>Bidder content</div>
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/read-only mode/i)).toBeTruthy());
    expect(screen.getByText(/tax card has expired/i)).toBeTruthy();
    expect(screen.getByText('Bidder content')).toBeTruthy();
  });
});
