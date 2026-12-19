import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canSettleInstallment,
  fetchMyDeposits,
  fetchMyParticipations,
  fetchMyWins,
  fetchPaymentDetail,
  getRegistrationEligibility,
  isDealerTaxCardExpired,
  normalizeBidderWin,
  payInstallment,
} from './bidder.js';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Phase 1 bidder contracts', () => {
  it('loads one paginated wins page with embedded installments and never requests payments list', async () => {
    vi.stubEnv('VITE_BIDDER_MOCK', 'false');
    const fetchMock = vi.fn(async (url) => {
      expect(String(url)).toContain('/api/users/me/wins?page=2&limit=5');
      return jsonResponse({
        data: [{
          listingId: '81',
          winningPrice: '1000.00',
          listingStatus: 'AWAITING_DOWN_PAYMENT',
          approvalStatus: 'APPROVED',
          installments: [{
            paymentId: '90',
            paymentType: 'DOWN_PAYMENT',
            paymentStatus: 'PENDING',
            amount: '300.00',
            dueDate: '2026-12-30T00:00:00.000Z',
            transactionReference: null,
          }, {
            paymentId: '91',
            paymentType: 'FINAL_BALANCE',
            paymentStatus: 'PENDING',
            amount: '700.00',
            dueDate: '2027-01-30T00:00:00.000Z',
            transactionReference: null,
          }],
        }],
        pagination: { page: 2, limit: 5, totalItems: 8, totalPages: 2, hasNextPage: false, hasPrevPage: true },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchMyWins({ page: 2, limit: 5 });
    expect(result.data[0].installments.map((row) => row.amount)).toEqual(['300.00', '700.00']);
    expect(result.data[0].installments[0].paymentId).toBe('90');
    expect(result.pagination.page).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('/payments?');
  });

  it('preserves the actual participation items envelope, nullable payment, and security lifecycle status', async () => {
    vi.stubEnv('VITE_BIDDER_MOCK', 'false');
    const fetchMock = vi.fn(async () => jsonResponse({
      items: [{
        registration: { bidderId: '3', sessionId: '7', refundStatus: 'ELIGIBLE' },
        payment: null,
        session: { sessionId: '7', depositAmount: '500.00' },
      }],
      pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const participations = await fetchMyParticipations();
    expect(participations.items[0]).toMatchObject({ sessionId: '7', payment: null, refundStatus: 'ELIGIBLE' });
    const deposits = await fetchMyDeposits();
    expect(deposits.data[0]).toMatchObject({ status: 'ELIGIBLE', amount: '500.00' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/users/me/participations');
  });

  it('loads payment receipt details only when requested and pays exactly one installment', async () => {
    vi.stubEnv('VITE_BIDDER_MOCK', 'false');
    const fetchMock = vi.fn(async (_url, options) => jsonResponse(options?.method === 'POST' ? { paymentStatus: 'PAID' } : { paymentId: '44' }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchPaymentDetail('44');
    await payInstallment('44');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/payments/44');
    expect(String(fetchMock.mock.calls[1][0])).toContain('/api/payments/44/pay');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
  });

  it('normalizes server win installments without merging or changing server amounts', () => {
    const win = normalizeBidderWin({
      listingId: '2',
      winningPrice: '1200.00',
      installments: [{ paymentId: '1', paymentType: 'DOWN_PAYMENT', amount: '360.00', paymentStatus: 'PENDING' }],
    });
    expect(win.installments).toHaveLength(1);
    expect(win.installments[0].amount).toBe('360.00');
  });

  it('enforces scheduled-only registration and allows an active Dealer with expired tax card to settle an existing installment', () => {
    const bidder = { userRole: 'BIDDER', accountStatus: 'ACTIVE', verificationStatus: 'VERIFIED', bidderType: 'DEALER', taxCardExpiryDate: '2020-01-01' };
    expect(isDealerTaxCardExpired(bidder)).toBe(true);
    expect(getRegistrationEligibility({ statusRaw: 'LIVE' }, bidder, null).allowed).toBe(false);
    expect(getRegistrationEligibility({ statusRaw: 'SCHEDULED', startTime: new Date(Date.now() + 60_000).toISOString(), endTime: new Date(Date.now() + 120_000).toISOString() }, bidder, null).allowed).toBe(false);
    expect(canSettleInstallment(bidder, { paymentStatus: 'PENDING' })).toBe(true);
    expect(canSettleInstallment({ ...bidder, accountStatus: 'DEFAULTED' }, { paymentStatus: 'PENDING' })).toBe(false);
  });
});
