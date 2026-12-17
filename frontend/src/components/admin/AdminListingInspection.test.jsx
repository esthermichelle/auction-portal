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
  act,
} from '@testing-library/react';
import * as api from '../../api/adminInspection.js';
import AdminListingInspection from './AdminListingInspection.jsx';

vi.mock('../../api/adminInspection.js', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchListingBidHistory: vi.fn(),
  fetchListingPass: vi.fn(),
  verifyPassCode: vi.fn(),
}));
const bid = {
  bidId: '123',
  bidAmount: '10500.00',
  bidTimestamp: '2026-12-17T09:00:00Z',
  bidderId: '9999',
};
const history = {
  listingId: '9',
  sessionId: '6',
  listingStatus: 'LIVE',
  sessionStatus: 'LIVE',
  startTime: '2000-01-01T00:00:00Z',
  endTime: '2099-01-01T00:00:00Z',
  currentBidAmount: '10500.00',
  minimumNextBid: '11000.00',
  startingPrice: '10000.00',
  bids: [bid],
  pagination: {
    page: 1,
    totalItems: 21,
    totalPages: 2,
    hasNextPage: true,
    hasPrevPage: false,
  },
};
const pass = {
  releasePassCode: 'RP-A1B2C3D4E5F6',
  releasePassId: '3',
  listingId: '9',
  lotId: '5',
  releaseStatus: 'ISSUED',
  winnerBidderId: '8',
  winningPrice: '10500.00',
  issueDate: '2026-12-17T09:30:00Z',
};
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  api.fetchListingBidHistory.mockResolvedValue(history);
  api.fetchListingPass.mockResolvedValue({ releasePass: pass });
  api.verifyPassCode.mockResolvedValue({ releasePass: pass });
});
function open(kind, onClose = vi.fn()) {
  render(
    <AdminListingInspection kind={kind} listingId="9" onClose={onClose} />,
  );
}
it('displays current price, minimum and anonymous records', async () => {
  open('bids');
  await screen.findByText('EGP 11,000.00');
  const table = screen.getByRole('table');
  expect(within(table).getByText('EGP 10,500.00')).toBeTruthy();
  expect(screen.queryByText(/9999/)).toBeNull();
});
it('paginates on server and refreshes the first page', async () => {
  open('bids');
  fireEvent.click(await screen.findByText('Next'));
  await waitFor(() =>
    expect(api.fetchListingBidHistory).toHaveBeenLastCalledWith(
      '9',
      expect.objectContaining({ page: 2 }),
    ),
  );
  fireEvent.click(await screen.findByText('Refresh bids'));
  await waitFor(() =>
    expect(api.fetchListingBidHistory).toHaveBeenLastCalledWith(
      '9',
      expect.objectContaining({ page: 1 }),
    ),
  );
});
it('displays closed history without suggesting a next bid', async () => {
  api.fetchListingBidHistory.mockResolvedValue({
    ...history,
    sessionStatus: 'CLOSED',
  });
  open('bids');
  await screen.findByText('Bidding unavailable');
  expect(screen.queryByText('EGP 11,000.00')).toBeNull();
});
it('renders a no-bid response', async () => {
  api.fetchListingBidHistory.mockResolvedValue({
    ...history,
    bids: [],
    currentBidAmount: null,
    pagination: { totalItems: 0, totalPages: 0 },
  });
  open('bids');
  await screen.findByText('No bids yet');
  expect(screen.getByText('No bids on this page.')).toBeTruthy();
});
it('retries a failed history read', async () => {
  api.fetchListingBidHistory.mockRejectedValueOnce(new Error('Offline'));
  open('bids');
  fireEvent.click(await screen.findByText('Try again'));
  await screen.findByText('EGP 11,000.00');
});
it('loads issued pass and verifies its code', async () => {
  open('pass');
  await screen.findByText(pass.releasePassCode);
  fireEvent.click(screen.getByText('Use issued code'));
  fireEvent.click(screen.getByText('Verify code'));
  await screen.findByText(/Code matched listing #9/);
  expect(api.verifyPassCode).toHaveBeenCalledWith(
    pass.releasePassCode,
    expect.objectContaining({ signal: expect.anything() }),
  );
});
it('displays a missing release pass as an empty state', async () => {
  api.fetchListingPass.mockRejectedValue({ status: 404 });
  open('pass');
  await screen.findByText('No release pass found for this listing.');
});
it('rejects invalid code without a network call', async () => {
  open('pass');
  await screen.findByText(pass.releasePassCode);
  fireEvent.change(screen.getByLabelText('Release pass code'), {
    target: { value: 'xxx' },
  });
  fireEvent.click(screen.getByText('Verify code'));
  await screen.findByRole('alert');
  expect(api.verifyPassCode).not.toHaveBeenCalled();
});
it('flags a valid code belonging to another listing', async () => {
  api.verifyPassCode.mockResolvedValue({
    releasePass: { ...pass, listingId: '10' },
  });
  open('pass');
  await screen.findByText(pass.releasePassCode);
  fireEvent.click(screen.getByText('Use issued code'));
  fireEvent.click(screen.getByText('Verify code'));
  await screen.findByText(/different listing/);
  expect(screen.queryByText(/Code matched listing/)).toBeNull();
});
it('clears verification on code edit, including a slow response', async () => {
  let resolve;
  api.verifyPassCode.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  open('pass');
  await screen.findByText(pass.releasePassCode);
  fireEvent.click(screen.getByText('Use issued code'));
  fireEvent.click(screen.getByText('Verify code'));
  fireEvent.change(screen.getByLabelText('Release pass code'), {
    target: { value: 'RP-000000000000' },
  });
  await act(async () => resolve({ releasePass: pass }));
  expect(screen.queryByText(/Code matched listing/)).toBeNull();
});
it('aborts pending read when dialog closes', () => {
  const close = vi.fn();
  const { unmount } = render(
    <AdminListingInspection kind="bids" listingId="9" onClose={close} />,
  );
  const signal = api.fetchListingBidHistory.mock.calls[0][1].signal;
  fireEvent.click(screen.getByText('Close'));
  expect(close).toHaveBeenCalled();
  unmount();
  expect(signal.aborted).toBe(true);
});
