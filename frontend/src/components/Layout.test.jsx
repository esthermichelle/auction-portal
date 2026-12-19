import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../api/client.js';
import { AuthProvider } from '../context/AuthContext.jsx';
import { Layout } from './Layout.jsx';

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

function userFor(role) {
  if (!role) return null;
  return {
    userId: '1',
    email: `${role.toLowerCase()}@example.com`,
    username: `${role.toLowerCase()}_user`,
    userRole: role,
    accountStatus: 'ACTIVE',
  };
}

async function renderLayout(role, initialPath) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) =>
      url === '/api/auth/me'
        ? jsonResponse(200, { user: userFor(role), csrfToken: 'csrf-x' })
        : jsonResponse(204, null),
    ),
  );
  render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <Layout>
          <div>Page content</div>
        </Layout>
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByText('Page content')).toBeTruthy());
  await waitFor(() => expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0));
}

function navLinkNames() {
  return screen.getAllByRole('link').map((link) => link.textContent.trim());
}

describe('Layout navigation', () => {
  beforeEach(() => setCsrfToken(null));
  afterEach(() => setCsrfToken(null));

  it('admin sees Browse Auctions, Dashboard, Users, Sessions, Reference Data, Audit Logs, and Account', async () => {
    await renderLayout('ADMIN', '/admin');
    expect(navLinkNames()).toEqual(['Browse Auctions', 'Dashboard', 'Users', 'Sessions', 'Reference Data', 'Audit Logs', 'Account']);
    expect(screen.queryByRole('link', { name: /^home$/i })).toBeNull();
  });

  it('admin Dashboard is active on /admin and Audit Logs is not', async () => {
    await renderLayout('ADMIN', '/admin');
    expect(screen.getByRole('link', { name: /dashboard/i }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      screen.getByRole('link', { name: /audit logs/i }).getAttribute('aria-current'),
    ).toBeNull();
  });

  it('admin Audit Logs is active only on /admin/audit-logs', async () => {
    await renderLayout('ADMIN', '/admin/audit-logs');
    expect(screen.getByRole('link', { name: /audit logs/i }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('link', { name: /dashboard/i }).getAttribute('aria-current')).toBeNull();
  });

  it('seller sees Browse Auctions, Dashboard, and Account', async () => {
    await renderLayout('SELLER', '/seller');
    expect(navLinkNames()).toEqual(['Browse Auctions', 'Dashboard', 'Account']);
    expect(screen.getByRole('link', { name: /dashboard/i }).getAttribute('href')).toBe('/seller');
  });

  it('bidder sees Browse Auctions, Dashboard, and Account', async () => {
    await renderLayout('BIDDER', '/bidder');
    expect(navLinkNames()).toEqual(['Browse Auctions', 'Dashboard', 'Account']);
    expect(screen.getByRole('link', { name: /dashboard/i }).getAttribute('href')).toBe('/bidder');
  });

  it('shows no Account link to guests while keeping public auction navigation', async () => {
    await renderLayout(null, '/auctions');
    expect(screen.getByRole('link', { name: 'Browse Auctions' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Account', exact: true })).toBeNull();
    expect(screen.getByRole('link', { name: 'Log in' })).toBeTruthy();
  });
});
