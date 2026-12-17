import { apiRequest } from './client.js';

const base = (sessionId) =>
  `/api/sessions/${encodeURIComponent(sessionId)}/participations`;

export function fetchSessionParticipations(
  sessionId,
  { page = 1, limit = 20, refundStatus = '', signal } = {},
) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (refundStatus) query.set('refundStatus', refundStatus);
  return apiRequest(`${base(sessionId)}?${query}`, { signal });
}

export function refundDeposit(sessionId, bidderId, reason = '') {
  const clean = reason.trim();
  if (clean.length > 500)
    throw new Error('Refund reason cannot exceed 500 characters.');
  return apiRequest(
    `${base(sessionId)}/${encodeURIComponent(bidderId)}/refund`,
    {
      method: 'POST',
      body: clean ? { reason: clean } : {},
    },
  );
}

export function fetchPaymentDetails(paymentId, { signal } = {}) {
  return apiRequest(`/api/payments/${encodeURIComponent(paymentId)}`, {
    signal,
  });
}
