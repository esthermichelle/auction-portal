// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import * as sessions from '../api/admin.js';
import * as users from '../api/adminDirectory.js';
import AdminDashboardPage from './AdminDashboardPage.jsx';

vi.mock('../api/admin.js', () => ({
  fetchAdminSessions: vi.fn(),
  fetchAdminSession: vi.fn(),
  approveSession: vi.fn(),
  returnSession: vi.fn(),
  joinSessionMonitoring: vi.fn(),
  leaveSessionMonitoring: vi.fn(),
  suspendSession: vi.fn(),
  resumeSession: vi.fn(),
  extendSession: vi.fn(),
  cancelSession: vi.fn(),
}));
vi.mock('../api/adminDirectory.js', () => ({
  fetchAdminUsers: vi.fn(),
  fetchUserDetails: vi.fn(),
  createStaffUser: vi.fn(),
  updateAdminUserStatus: vi.fn(),
  updateAdminVerification: vi.fn(),
}));
const session = {
  sessionId: '15',
  sessionType: 'SINGLE_VEHICLES',
  sessionStatus: 'SCHEDULED',
  startTime: '2099-01-01T00:00:00Z',
  endTime: '2099-01-02T00:00:00Z',
  listings: [],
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
  sessions.fetchAdminSessions.mockResolvedValue({
    data: [session],
    pagination,
  });
  sessions.fetchAdminSession.mockResolvedValue(session);
  users.fetchAdminUsers.mockResolvedValue({
    data: [],
    pagination: { ...pagination, totalItems: 0, totalPages: 0 },
  });
});
function open(path) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/*" element={<AdminDashboardPage />} />
        <Route path="/admin/audit-logs" element={<h1>Audit logs</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}
it('loads the admin hub and pending verification queue', async () => {
  open('/admin');
  await screen.findByText('Pending bidder verifications');
  await waitFor(() =>
    expect(users.fetchAdminUsers).toHaveBeenCalledWith(
      expect.objectContaining({ verificationStatus: 'PENDING', limit: 1 }),
    ),
  );
  fireEvent.click(screen.getAllByText('Review records')[0]);
  await screen.findByText('No users match the selected filters.');
  expect(users.fetchAdminUsers).toHaveBeenLastCalledWith(
    expect.objectContaining({
      verificationStatus: 'PENDING',
      userRole: 'BIDDER',
    }),
  );
});
it('supports a direct link to session details', async () => {
  open('/admin/sessions/15');
  await screen.findByText('Session #15');
  await screen.findByText('Listings (0)');
  expect(sessions.fetchAdminSession).toHaveBeenCalledWith(
    '15',
    expect.objectContaining({ signal: expect.anything() }),
  );
  fireEvent.click(screen.getByText(/Back to sessions/));
  await screen.findByText('View details');
});
it('opens a specific session from the directory', async () => {
  open('/admin/sessions');
  fireEvent.click(await screen.findByText('View details'));
  await screen.findByText('Session #15');
  await screen.findByText('Listings (0)');
});
it('preserves the existing audit route', async () => {
  open('/admin');
  const audit = screen
    .getByRole('navigation', { name: 'Administration navigation' })
    .querySelector('a[href="/admin/audit-logs"]');
  fireEvent.click(audit);
  await screen.findByRole('heading', { name: 'Audit logs' });
});
