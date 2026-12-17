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
import * as api from '../../api/adminSettlement.js';
import AdminDeposits from './AdminDeposits.jsx';

vi.mock('../../api/adminSettlement.js', () => ({
  fetchSessionParticipations: vi.fn(),
  refundDeposit: vi.fn(),
  fetchPaymentDetails: vi.fn(),
}));
afterEach(cleanup);
const row = {
  sessionId: '15',
  bidderId: '10',
  registerDate: '2026-12-12T08:00:00Z',
  refundStatus: 'ELIGIBLE',
  bidder: {
    fname: 'Sara',
    lname: 'Test',
    email: 'sara@example.test',
    bidderType: 'INDIVIDUAL',
  },
  payment: { paymentId: '25', amount: '500.00', paymentStatus: 'PAID' },
};
function result(data, options = {}) {
  return {
    data,
    pagination: {
      totalItems: data.length,
      totalPages: 1,
      hasPrevPage: false,
      hasNextPage: false,
      ...options,
    },
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  api.fetchSessionParticipations.mockResolvedValue(result([row]));
});
async function open() {
  render(<AdminDeposits sessionId="15" />);
  return screen.findByRole('button', { name: 'Refund deposit for bidder #10' });
}
async function confirm() {
  fireEvent.click(await open());
  return within(screen.getByRole('dialog'));
}
it('loads and filters using server query', async () => {
  await open();
  fireEvent.change(screen.getByLabelText('Refund status'), {
    target: { value: 'REFUNDED' },
  });
  await waitFor(() =>
    expect(api.fetchSessionParticipations).toHaveBeenLastCalledWith(
      '15',
      expect.objectContaining({ refundStatus: 'REFUNDED', page: 1 }),
    ),
  );
});
it.each(['HELD', 'FORFEITED', 'REFUNDED'])(
  'does not allow refund of %s',
  async (refundStatus) => {
    api.fetchSessionParticipations.mockResolvedValue(
      result([{ ...row, refundStatus }]),
    );
    render(<AdminDeposits sessionId="15" />);
    await screen.findByText('Sara Test');
    expect(
      screen.queryByRole('button', { name: /Refund deposit for/ }),
    ).toBeNull();
  },
);
it('does not refund without paid deposit', async () => {
  api.fetchSessionParticipations.mockResolvedValue(
    result([{ ...row, payment: null }]),
  );
  render(<AdminDeposits sessionId="15" />);
  await screen.findByText('Review payment');
  expect(
    screen.queryByRole('button', { name: /Refund deposit for/ }),
  ).toBeNull();
});
it('confirms with optional trimmed reason and refreshes', async () => {
  api.refundDeposit.mockResolvedValue({});
  const modal = await confirm();
  api.fetchSessionParticipations.mockResolvedValue(
    result([{ ...row, refundStatus: 'REFUNDED' }]),
  );
  fireEvent.change(modal.getByLabelText('Reason (optional)'), {
    target: { value: '  Checked  ' },
  });
  fireEvent.click(modal.getByText('Confirm refund'));
  await screen.findByText('Deposit refunded for Sara Test.');
  expect(api.refundDeposit).toHaveBeenCalledWith('15', '10', '  Checked  ');
  await screen.findByText('Refunded', { selector: 'span' });
  expect(
    screen.queryByRole('button', { name: /Refund deposit for/ }),
  ).toBeNull();
});
it('does not double submit', async () => {
  api.refundDeposit.mockReturnValue(new Promise(() => {}));
  const modal = await confirm();
  const button = modal.getByText('Confirm refund');
  fireEvent.click(button);
  fireEvent.click(button);
  expect(api.refundDeposit).toHaveBeenCalledTimes(1);
});
it('requires reload on conflict', async () => {
  api.refundDeposit.mockRejectedValue({
    status: 409,
    message: 'Already refunded',
  });
  const modal = await confirm();
  fireEvent.click(modal.getByText('Confirm refund'));
  await screen.findByRole('alert');
  expect(modal.queryByText('Confirm refund')).toBeNull();
  fireEvent.click(modal.getByText('Reload deposits'));
  await waitFor(() =>
    expect(api.fetchSessionParticipations).toHaveBeenCalledTimes(2),
  );
});
it('recovers after list fetch failure', async () => {
  api.fetchSessionParticipations.mockRejectedValueOnce(
    new Error('Network unavailable'),
  );
  render(<AdminDeposits sessionId="15" />);
  fireEvent.click(await screen.findByText('Try again'));
  await screen.findByText('Sara Test');
});
it('opens live payment details', async () => {
  api.fetchPaymentDetails.mockResolvedValue({
    ...row.payment,
    paymentType: 'DEPOSIT',
    transactionReference: 'SIM-123',
  });
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Inspect payment #25' }));
  await screen.findByText('SIM-123');
  expect(api.fetchPaymentDetails).toHaveBeenCalledWith(
    '25',
    expect.objectContaining({ signal: expect.anything() }),
  );
});
it('uses pagination and corrects out-of-range pages', async () => {
  api.fetchSessionParticipations.mockResolvedValueOnce(
    result([row], { totalPages: 2, totalItems: 21, hasNextPage: true }),
  );
  await open();
  fireEvent.click(screen.getByText('Next'));
  await waitFor(() =>
    expect(api.fetchSessionParticipations).toHaveBeenCalledTimes(3),
  );
  expect(api.fetchSessionParticipations).toHaveBeenLastCalledWith(
    '15',
    expect.objectContaining({ page: 1 }),
  );
});
