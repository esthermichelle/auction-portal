// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import * as api from '../api/adminDirectory.js';
import AdminUsersPage from './AdminUsersPage.jsx';
vi.mock('../api/adminDirectory.js', () => ({
  fetchAdminUsers: vi.fn(),
  fetchUserDetails: vi.fn(),
  createStaffUser: vi.fn(),
  updateAdminUserStatus: vi.fn(),
  updateAdminVerification: vi.fn(),
}));
const user = {
  userId: '9',
  username: 'testbidder',
  fname: 'Test',
  lname: 'Bidder',
  email: 'bidder@example.test',
  userRole: 'BIDDER',
  accountStatus: 'ACTIVE',
  bidderType: 'INDIVIDUAL',
  verificationStatus: 'PENDING',
};
const pagination = {
  page: 1,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPrevPage: false,
};
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  api.fetchAdminUsers.mockResolvedValue({ data: [user], pagination });
  api.fetchUserDetails.mockResolvedValue(user);
});
function open(url = '/admin/users') {
  render(
    <MemoryRouter initialEntries={[url]}>
      <AdminUsersPage />
    </MemoryRouter>,
  );
}
async function details(extra = {}) {
  api.fetchUserDetails.mockResolvedValue({ ...user, ...extra });
  open();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Review user #9' }),
  );
  await screen.findByRole('heading', { name: 'Test Bidder · #9' });
  return within(screen.getByRole('dialog'));
}
it('loads actual directory filters from search submission', async () => {
  open();
  await screen.findByText('bidder@example.test');
  fireEvent.change(screen.getByLabelText('Search users'), {
    target: { value: 'test' },
  });
  fireEvent.click(screen.getByText('Apply filters'));
  await waitFor(() =>
    expect(api.fetchAdminUsers).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'test', page: 1 }),
    ),
  );
});
it('loads the pending queue from the hub link', async () => {
  open('/admin/users?queue=pending');
  await screen.findByText('bidder@example.test');
  expect(api.fetchAdminUsers).toHaveBeenCalledWith(
    expect.objectContaining({
      userRole: 'BIDDER',
      verificationStatus: 'PENDING',
    }),
  );
});
it('requires a reason for account change and refreshes after success', async () => {
  api.updateAdminUserStatus.mockResolvedValue({});
  const d = await details();
  fireEvent.click(d.getByText('Suspend account'));
  fireEvent.change(d.getByLabelText('Reason'), { target: { value: '  ' } });
  fireEvent.click(d.getByText('Confirm change'));
  expect(api.updateAdminUserStatus).not.toHaveBeenCalled();
  fireEvent.change(d.getByLabelText('Reason'), {
    target: { value: '  Review user  ' },
  });
  fireEvent.click(d.getByText('Confirm change'));
  await screen.findByText('User record updated.');
  expect(api.updateAdminUserStatus).toHaveBeenCalledWith('9', {
    accountStatus: 'SUSPENDED',
    reason: 'Review user',
  });
});
it('blocks account status actions for admins', async () => {
  const d = await details({ userRole: 'ADMIN' });
  expect(d.queryByText('Suspend account')).toBeNull();
  expect(d.queryByText('Ban account')).toBeNull();
});
it('requires a rejection reason', async () => {
  api.updateAdminVerification.mockResolvedValue({});
  const d = await details();
  fireEvent.click(d.getByText('Reject bidder'));
  fireEvent.change(d.getByLabelText('Reason'), {
    target: { value: 'Missing document' },
  });
  fireEvent.click(d.getByText('Confirm change'));
  await screen.findByText('User record updated.');
  expect(api.updateAdminVerification).toHaveBeenCalledWith('9', {
    action: 'REJECT',
    reason: 'Missing document',
  });
});
it('allows a pending approval', async () => {
  api.updateAdminVerification.mockResolvedValue({});
  const d = await details();
  fireEvent.click(d.getByText('Approve bidder'));
  fireEvent.click(d.getByText('Confirm change'));
  await screen.findByText('User record updated.');
  expect(api.updateAdminVerification).toHaveBeenCalledWith('9', {
    action: 'APPROVE',
  });
});
it('prevents repeated account changes while a request is pending', async () => {
  api.updateAdminUserStatus.mockReturnValue(new Promise(() => {}));
  const d = await details();
  fireEvent.click(d.getByText('Suspend account'));
  fireEvent.change(d.getByLabelText('Reason'), { target: { value: 'Review' } });
  const button = d.getByText('Confirm change');
  fireEvent.click(button);
  fireEvent.click(button);
  expect(api.updateAdminUserStatus).toHaveBeenCalledTimes(1);
});
it('creates a seller with required fields and an untrimmed password', async () => {
  api.createStaffUser.mockResolvedValue({});
  open();
  await screen.findByText('bidder@example.test');
  fireEvent.click(screen.getByText('Create seller'));
  const d = within(screen.getByRole('dialog'));
  const fields = {
    'First name': 'Test',
    'Last name': 'Seller',
    'National ID': '28501011234567',
    Department: 'Sales',
    'Employee code': 'EMP-002',
    Email: 'seller2@example.test',
    Username: 'seller2',
    'Initial password': ' Strong demo Passphrase 2026! ',
  };
  for (const [name, value] of Object.entries(fields))
    fireEvent.change(d.getByLabelText(name), { target: { value } });
  fireEvent.click(d.getByText('Create account'));
  await screen.findByText('Seller account created.');
  expect(api.createStaffUser).toHaveBeenCalledWith(
    'SELLER',
    expect.objectContaining({
      employeeCode: 'EMP-002',
      password: fields['Initial password'],
    }),
  );
});
