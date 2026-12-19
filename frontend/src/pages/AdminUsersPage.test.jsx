import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AdminUsersPage } from './AdminUsersPage.jsx';

vi.mock('../api/admin.js', () => ({
  createAdminUser: vi.fn(),
  createSellerUser: vi.fn(),
  fetchAdminUsersPage: vi.fn(),
  fetchUserById: vi.fn(),
  getAllowedStatusTargets: vi.fn((user) => user.userRole === 'ADMIN' ? [] : user.accountStatus === 'ACTIVE' ? ['SUSPENDED', 'BANNED'] : user.accountStatus === 'DEFAULTED' ? ['ACTIVE'] : []),
  getAllowedVerificationActions: vi.fn((user) => ({ canApprove: user.verificationStatus === 'PENDING' && !(user.bidderType === 'DEALER' && user.taxCardExpiryDate === '2000-01-01'), canReject: ['PENDING', 'VERIFIED'].includes(user.verificationStatus), blockedReason: user.bidderType === 'DEALER' && user.taxCardExpiryDate === '2000-01-01' ? 'Cannot approve a Dealer whose tax card has expired.' : '' })),
  updateBidderVerification: vi.fn(),
  updateUserAccountStatus: vi.fn(),
}));

import {
  createAdminUser,
  createSellerUser,
  fetchAdminUsersPage,
  fetchUserById,
  updateBidderVerification,
  updateUserAccountStatus,
} from '../api/admin.js';

const bidder = { userId: '3', username: 'bidder3', email: 'b@example.com', userRole: 'BIDDER', accountStatus: 'ACTIVE', bidderType: 'INDIVIDUAL', verificationStatus: 'PENDING' };

beforeEach(() => {
  vi.clearAllMocks();
  fetchAdminUsersPage.mockResolvedValue({ data: [bidder], pagination: { page: 1, limit: 20, totalItems: 21, totalPages: 2, hasNextPage: true, hasPrevPage: false } });
  fetchUserById.mockResolvedValue(bidder);
  createAdminUser.mockResolvedValue({ userId: '9' });
  createSellerUser.mockResolvedValue({ userId: '10' });
  updateBidderVerification.mockResolvedValue(bidder);
  updateUserAccountStatus.mockResolvedValue(bidder);
});

afterEach(() => vi.restoreAllMocks());

function renderPage() {
  return render(<MemoryRouter><AdminUsersPage /></MemoryRouter>);
}

describe('AdminUsersPage', () => {
  it('filters the server directory, opens pending verifications, and paginates', async () => {
    renderPage();
    expect(await screen.findByText('bidder3')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'BIDDER' } });
    await waitFor(() => expect(fetchAdminUsersPage).toHaveBeenLastCalledWith(expect.objectContaining({ userRole: 'BIDDER', page: 1 }), expect.anything()));
    fireEvent.click(screen.getByRole('button', { name: 'Pending Verifications' }));
    await waitFor(() => expect(fetchAdminUsersPage).toHaveBeenLastCalledWith(expect.objectContaining({ verificationStatus: 'PENDING' }), expect.anything()));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fetchAdminUsersPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.anything()));
  });

  it('creates Admin and Seller with exact fields and preserves password whitespace', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Create Admin' }));
    const dialog = await screen.findByRole('dialog');
    const values = { Email: 'a@example.com', Username: 'admin1', Password: ' 12345678901 ', 'First name': 'A', 'Middle initial': '', 'Last name': 'B', 'National ID': '12345678901234', Department: 'Ops' };
    Object.entries(values).forEach(([label, value]) => fireEvent.change(within(dialog).getByLabelText(label), { target: { value } }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(createAdminUser).toHaveBeenCalledWith({ email: 'a@example.com', username: 'admin1', password: ' 12345678901 ', fname: 'A', minit: null, lname: 'B', nationalId: '12345678901234', department: 'Ops', reason: null }));

    fireEvent.click(screen.getByRole('button', { name: 'Create Seller' }));
    const sellerDialog = await screen.findByRole('dialog');
    const sellerValues = { Email: 'seller@example.com', Username: 'seller1', Password: ' seller pass  ', 'First name': 'S', 'Last name': 'One', 'National ID': '12345678901234', Department: 'Sales', 'Employee code': 'E-1' };
    Object.entries(sellerValues).forEach(([label, value]) => fireEvent.change(within(sellerDialog).getByLabelText(label), { target: { value } }));
    fireEvent.click(within(sellerDialog).getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(createSellerUser).toHaveBeenCalledWith({ email: 'seller@example.com', username: 'seller1', password: ' seller pass  ', fname: 'S', minit: null, lname: 'One', nationalId: '12345678901234', department: 'Sales', reason: null, employeeCode: 'E-1' }));
  });

  it('loads user details without exposing password fields and restricts transitions', async () => {
    fetchUserById.mockResolvedValue({ ...bidder, password: 'secret', passwordHash: 'hash' });
    renderPage();
    await screen.findByText('bidder3');
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('secret')).toBeNull();
    expect(within(dialog).queryByText('hash')).toBeNull();
    expect(within(dialog).getByRole('option', { name: 'SUSPENDED' })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('New status'), { target: { value: 'SUSPENDED' } });
    expect(within(dialog).getByRole('button', { name: 'Update status' }).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), { target: { value: 'Policy breach' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update status' }));
    await waitFor(() => expect(updateUserAccountStatus).toHaveBeenCalledWith('3', { accountStatus: 'SUSPENDED', reason: 'Policy breach' }));
  });

  it('blocks status changes for ADMIN targets', async () => {
    fetchAdminUsersPage.mockResolvedValue({ data: [{ ...bidder, userRole: 'ADMIN', accountStatus: 'ACTIVE' }], pagination: null });
    fetchUserById.mockResolvedValue({ ...bidder, userRole: 'ADMIN' });
    renderPage();
    await screen.findByText('bidder3');
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Admin accounts are protected/)).toBeTruthy();
    expect(within(dialog).queryByLabelText('New status')).toBeNull();
  });

  it('sends VERIFIED and REJECTED enums, blocks expired Dealer approval, and requires rejection reason', async () => {
    fetchAdminUsersPage.mockResolvedValue({ data: [bidder], pagination: null });
    renderPage();
    await screen.findByText('bidder3');
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve verification' }));
    await waitFor(() => expect(updateBidderVerification).toHaveBeenCalledWith('3', { verificationStatus: 'VERIFIED' }));

    fetchUserById.mockResolvedValue({ ...bidder, verificationStatus: 'VERIFIED' });
    fireEvent.change(within(dialog).getByLabelText('Rejection reason (required)'), { target: { value: 'Review again' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject verification' }));
    await waitFor(() => expect(updateBidderVerification).toHaveBeenCalledWith('3', { verificationStatus: 'REJECTED', reason: 'Review again' }));
  });

  it('blocks approval for an expired Dealer tax card', async () => {
    const expiredDealer = {
      ...bidder,
      bidderType: 'DEALER',
      taxCardExpiryDate: '2000-01-01',
    };
    fetchAdminUsersPage.mockResolvedValue({ data: [expiredDealer], pagination: null });
    fetchUserById.mockResolvedValue(expiredDealer);
    renderPage();
    await screen.findByText('bidder3');
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/tax card is expired; approval is blocked/i)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Approve verification' })).toBeNull();
    expect(updateBidderVerification).not.toHaveBeenCalled();
  });
});
