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
import * as api from '../../api/admin.js';
import AdminSessionsTab from './AdminSessionsTab.jsx';
vi.mock('../../api/admin.js', () => ({
  fetchAdminSessions: vi.fn(),
  fetchAdminSession: vi.fn(),
  approveSession: vi.fn(),
  returnSession: vi.fn(),
  suspendSession: vi.fn(),
  resumeSession: vi.fn(),
  extendSession: vi.fn(),
  cancelSession: vi.fn(),
  joinSessionMonitoring: vi.fn(),
  leaveSessionMonitoring: vi.fn(),
}));
afterEach(cleanup);
const session = {
  sessionId: '15',
  sessionType: 'SINGLE_VEHICLES',
  sessionStatus: 'PENDING_APPROVAL',
  startTime: '2090-01-01T00:00:00Z',
  endTime: '2090-01-02T00:00:00Z',
  listings: [{ listingId: '8', lotId: '7', listingStatus: 'SCHEDULED' }],
};
beforeEach(() => {
  vi.resetAllMocks();
  api.fetchAdminSessions.mockResolvedValue({
    data: [session],
    pagination: { page: 1, totalItems: 21, totalPages: 2, hasNextPage: true },
  });
});
async function open(status, extra = {}) {
  api.fetchAdminSession.mockResolvedValue({
    ...session,
    sessionStatus: status,
    ...extra,
  });
  render(<AdminSessionsTab />);
  fireEvent.click(await screen.findByText('View details'));
  await screen.findByText('Listings (1)');
}
function choose(name) {
  fireEvent.click(screen.getByText(name));
  return within(screen.getByRole('dialog'));
}
it('preserves page on return', async () => {
  api.fetchAdminSession.mockResolvedValue(session);
  render(<AdminSessionsTab />);
  fireEvent.click(await screen.findByText('Next'));
  fireEvent.click(await screen.findByText('View details'));
  fireEvent.click(await screen.findByText(/Back to sessions/));
  await screen.findByText('View details');
  expect(api.fetchAdminSessions).toHaveBeenLastCalledWith(
    expect.objectContaining({ page: 2 }),
  );
});
it('does not submit a blank reason', async () => {
  await open('PENDING_APPROVAL');
  const dialog = choose('Return to seller');
  const reason = dialog.getByLabelText('Reason');
  fireEvent.change(reason, { target: { value: '  ' } });
  fireEvent.click(dialog.getByText('Return to seller'));
  expect(api.returnSession).not.toHaveBeenCalled();
  fireEvent.change(reason, { target: { value: '  Fix dates  ' } });
  fireEvent.click(dialog.getByText('Return to seller'));
  await screen.findByText('Session returned to the seller.');
  expect(api.returnSession).toHaveBeenCalledWith('15', 'Fix dates');
});
it('prevents duplicate confirmation', async () => {
  api.approveSession.mockReturnValue(new Promise(() => {}));
  await open('PENDING_APPROVAL');
  const btn = choose('Approve session').getByText('Approve session');
  fireEvent.click(btn);
  fireEvent.click(btn);
  expect(api.approveSession).toHaveBeenCalledTimes(1);
});
it.each(['DRAFT', 'CLOSED', 'CANCELLED'])(
  'keeps %s read only',
  async (status) => {
    await open(status);
    expect(screen.queryByText('Cancel session')).toBeNull();
    expect(screen.queryByText('Approve session')).toBeNull();
    expect(screen.queryByText('Join monitoring')).toBeNull();
  },
);
it('requires a new end after expiry', async () => {
  await open('SUSPENDED', { endTime: '2020-01-01T00:00:00Z' });
  const dialog = choose('Resume bidding');
  const input = dialog.getByLabelText(/New end time/);
  expect(input.required).toBe(true);
  fireEvent.change(input, { target: { value: '2091-02-01T11:00' } });
  fireEvent.click(dialog.getByText('Resume bidding'));
  await screen.findByText('Bidding resumed.');
  expect(api.resumeSession).toHaveBeenCalledWith('15', {
    newEndTime: new Date('2091-02-01T11:00').toISOString(),
    reason: undefined,
  });
});
it('offers reload after a conflict', async () => {
  api.joinSessionMonitoring.mockRejectedValue({
    status: 409,
    message: 'Status changed',
  });
  await open('LIVE');
  fireEvent.click(choose('Join monitoring').getByText('Join monitoring'));
  fireEvent.click(await screen.findByText('Reload session'));
  await waitFor(() => expect(api.fetchAdminSession).toHaveBeenCalledTimes(2));
});
it('closing cancellation with Escape does not mutate', async () => {
  await open('SCHEDULED');
  choose('Cancel session');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(api.cancelSession).not.toHaveBeenCalled();
});
