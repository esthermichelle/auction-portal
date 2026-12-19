import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../context/AuthContext.jsx';
import { AccountPage } from './AccountPage.jsx';

vi.mock('../api/account.js', () => ({
  changeMyPassword: vi.fn(),
  isFutureUtcCalendarDate: vi.fn((value) => value === '2099-12-31'),
  logoutAllSessions: vi.fn(),
  resubmitBidderVerification: vi.fn(),
  validatePasswordChange: vi.fn((current, next) => current && next.length >= 12 ? '' : 'Invalid password.'),
}));

import { logoutAllSessions, resubmitBidderVerification } from '../api/account.js';

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}</span>;
}

function renderAccount(user, profile = user) {
  const authValue = {
    user,
    extendedProfile: { userId: user.userId, data: profile, loading: false, error: '' },
    ensureProfile: vi.fn().mockResolvedValue(profile),
    refreshProfile: vi.fn().mockResolvedValue(profile),
    refreshSession: vi.fn().mockResolvedValue(user),
    clearLocalSession: vi.fn(),
  };
  render(
    <MemoryRouter initialEntries={['/account']}>
      <AuthContext.Provider value={authValue}>
        <Routes>
          <Route path="/account" element={<AccountPage />} />
          <Route path="/login" element={<LocationProbe />} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return authValue;
}

function userFor(userRole, extras = {}) {
  return {
    userId: '14',
    email: `${userRole.toLowerCase()}@example.com`,
    username: `${userRole.toLowerCase()}_1`,
    userRole,
    accountStatus: 'ACTIVE',
    ...extras,
  };
}

describe('AccountPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['ADMIN', 'SELLER'])('renders account settings for %s', (role) => {
    renderAccount(userFor(role, { fname: 'Sam', lname: 'User' }));
    expect(screen.getByRole('heading', { name: 'Account' })).toBeTruthy();
    expect(screen.getByText(`${role.toLowerCase()}@example.com`)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Bidder verification' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Change password' })).toBeTruthy();
  });

  it('keeps Individual subtype fixed and submits the Individual contract', async () => {
    const user = userFor('BIDDER', {
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'REJECTED',
      fname: 'Amina',
      minit: 'M',
      lname: 'Hassan',
      nationalId: '12345678901234',
    });
    renderAccount(user);

    expect(screen.getByText(/fixed for this account/)).toBeTruthy();
    expect(screen.queryByLabelText(/Bidder type/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Submit verification details' }));
    await waitFor(() => expect(resubmitBidderVerification).toHaveBeenCalledWith({
      bidderType: 'INDIVIDUAL', fname: 'Amina', minit: 'M', lname: 'Hassan', nationalId: '12345678901234',
    }));
  });

  it('allows an expired VERIFIED Dealer to resubmit dealer fields', async () => {
    const user = userFor('BIDDER', {
      bidderType: 'DEALER', verificationStatus: 'VERIFIED', taxCardExpiryDate: '2000-01-01',
      companyName: 'Company', commercialRegisterNo: 'CR-1', taxRegisterNo: 'TR-1',
    });
    renderAccount(user);

    expect(screen.getByRole('button', { name: 'Submit verification details' }).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Tax card expiry date'), { target: { value: '2099-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit verification details' }));
    await waitFor(() => expect(resubmitBidderVerification).toHaveBeenCalledWith({
      bidderType: 'DEALER', companyName: 'Company', commercialRegisterNo: 'CR-1',
      taxRegisterNo: 'TR-1', taxCardExpiryDate: '2099-12-31',
    }));
  });

  it('shows DEFAULTED reason, blocks password changes, and confirms logout-all', async () => {
    const user = userFor('BIDDER', { accountStatus: 'DEFAULTED', bidderType: 'INDIVIDUAL', verificationStatus: 'REJECTED' });
    const profile = { ...user, defaultReason: 'Missed installment', rejectionReason: 'Document unreadable' };
    const auth = renderAccount(user, profile);

    expect(screen.getByText(/Missed installment/)).toBeTruthy();
    expect(screen.getByText(/Document unreadable/)).toBeTruthy();
    expect(screen.getByText(/Password changes are disabled/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Log out all sessions' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Log out all sessions' }));
    await waitFor(() => expect(logoutAllSessions).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(auth.clearLocalSession).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('location').textContent).toBe('/login');
  });
});
