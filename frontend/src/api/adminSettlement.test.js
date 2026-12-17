import { beforeEach, expect, it, vi } from 'vitest';
import { apiRequest } from './client.js';
import {
  fetchSessionParticipations,
  refundDeposit,
  fetchPaymentDetails,
} from './adminSettlement.js';
vi.mock('./client.js', () => ({ apiRequest: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
it('encodes session id and sends filters and pagination', () => {
  const signal = new AbortController().signal;
  fetchSessionParticipations('1/2', {
    page: 2,
    limit: 5,
    refundStatus: 'ELIGIBLE',
    signal,
  });
  expect(apiRequest).toHaveBeenCalledWith(
    '/api/sessions/1%2F2/participations?page=2&limit=5&refundStatus=ELIGIBLE',
    { signal },
  );
});
it('sends empty body when reason is omitted', () => {
  refundDeposit('15', '10', '   ');
  expect(apiRequest).toHaveBeenCalledWith(
    '/api/sessions/15/participations/10/refund',
    { method: 'POST', body: {} },
  );
});
it('trims the optional reason', () => {
  refundDeposit('15', '10', ' Checked ');
  expect(apiRequest).toHaveBeenCalledWith(
    '/api/sessions/15/participations/10/refund',
    { method: 'POST', body: { reason: 'Checked' } },
  );
});
it('rejects overlong reason before API request', () => {
  expect(() => refundDeposit('15', '10', 'x'.repeat(501))).toThrow();
  expect(apiRequest).not.toHaveBeenCalled();
});
it('reads payment with abort signal', () => {
  const signal = new AbortController().signal;
  fetchPaymentDetails('123', { signal });
  expect(apiRequest).toHaveBeenCalledWith('/api/payments/123', { signal });
});
