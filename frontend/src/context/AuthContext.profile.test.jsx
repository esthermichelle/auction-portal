import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext.jsx';

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

function NavigationProbe() {
  const navigate = useNavigate();
  const auth = useAuth();
  return (
    <div>
      <span data-testid="profile-reason">
        {auth.extendedProfile?.data?.defaultReason ?? auth.extendedProfile?.data?.rejectionReason ?? 'none'}
      </span>
      <button type="button" onClick={() => navigate('/account')}>open account route</button>
      <button type="button" onClick={() => navigate('/other')}>other route</button>
      <button type="button" onClick={() => auth.login('second@example.com', 'A long password 123!')}>login second</button>
      <button type="button" onClick={() => auth.ensureProfile()}>ensure profile</button>
      <button type="button" onClick={() => auth.refreshProfile()}>refresh profile</button>
    </div>
  );
}

function AccountRouteProbe() {
  const auth = useAuth();
  useEffect(() => {
    void auth.ensureProfile();
  }, [auth.ensureProfile]);
  return <NavigationProbe />;
}

function renderProvider() {
  return render(
    <MemoryRouter initialEntries={['/other']}>
      <AuthProvider>
        <Routes>
          <Route path="/other" element={<NavigationProbe />} />
          <Route path="/account" element={<AccountRouteProbe />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('AuthContext extended profile cache', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches on the account route and reuses the profile across route changes', async () => {
    const user = { userId: '1', email: 'user@example.com', userRole: 'ADMIN', accountStatus: 'ACTIVE' };
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(200, { user, csrfToken: 'csrf' });
      if (url === '/api/users/me') return jsonResponse(200, { user: { ...user, department: 'Finance' } });
      return jsonResponse(404, { error: 'Not found' });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderProvider();

    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === '/api/auth/me')).toBe(true));
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/users/me')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'open account route' }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/users/me')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'other route' }));
    fireEvent.click(screen.getByRole('button', { name: 'open account route' }));
    await waitFor(() => expect(screen.getByTestId('profile-reason').textContent).toBe('none'));
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/users/me')).toHaveLength(1);
  });

  it('auto-hydrates only for DEFAULTED or rejected bidders', async () => {
    const user = { userId: '4', email: 'default@example.com', userRole: 'BIDDER', accountStatus: 'DEFAULTED', bidderType: 'INDIVIDUAL', verificationStatus: 'VERIFIED' };
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(200, { user, csrfToken: 'csrf' });
      if (url === '/api/users/me') return jsonResponse(200, { user: { ...user, defaultReason: 'Missed installment' } });
      return jsonResponse(404, { error: 'Not found' });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('profile-reason').textContent).toBe('Missed installment'));
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/users/me')).toHaveLength(1);
  });

  it('discards a delayed profile from a previous user after account switch', async () => {
    const firstUser = { userId: '1', email: 'first@example.com', userRole: 'BIDDER', accountStatus: 'DEFAULTED', bidderType: 'INDIVIDUAL', verificationStatus: 'VERIFIED' };
    const secondUser = { userId: '2', email: 'second@example.com', userRole: 'BIDDER', accountStatus: 'ACTIVE', bidderType: 'INDIVIDUAL', verificationStatus: 'PENDING' };
    let resolveProfile;
    const delayedProfile = new Promise((resolve) => { resolveProfile = resolve; });
    const fetchMock = vi.fn((url) => {
      if (url === '/api/auth/me') return Promise.resolve(jsonResponse(200, { user: firstUser, csrfToken: 'csrf-first' }));
      if (url === '/api/users/me') return delayedProfile;
      if (url === '/api/auth/login') return Promise.resolve(jsonResponse(200, { user: secondUser, csrfToken: 'csrf-second' }));
      return Promise.resolve(jsonResponse(404, { error: 'Not found' }));
    });
    vi.stubGlobal('fetch', fetchMock);
    renderProvider();
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === '/api/users/me')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'login second' }));
    await waitFor(() => expect(screen.getByTestId('profile-reason').textContent).toBe('none'));
    await act(async () => {
      resolveProfile(jsonResponse(200, { user: { ...firstUser, defaultReason: 'Stale first user reason' } }));
    });
    expect(screen.getByTestId('profile-reason').textContent).toBe('none');
  });

  it('refreshProfile replaces cached profile details', async () => {
    const user = { userId: '3', email: 'rejected@example.com', userRole: 'BIDDER', accountStatus: 'ACTIVE', bidderType: 'INDIVIDUAL', verificationStatus: 'REJECTED' };
    let requests = 0;
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(200, { user, csrfToken: 'csrf' });
      if (url === '/api/users/me') {
        requests += 1;
        return jsonResponse(200, { user: { ...user, ...(requests === 1 ? { rejectionReason: 'Old reason' } : {}) } });
      }
      return jsonResponse(404, { error: 'Not found' });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('profile-reason').textContent).toBe('Old reason'));
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/users/me')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'refresh profile' }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/users/me')).toHaveLength(2));
    await waitFor(() => expect(screen.getByTestId('profile-reason').textContent).toBe('none'));
  });
});
