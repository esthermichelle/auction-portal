import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./client.js', () => ({
  apiRequest: vi.fn(),
  buildQueryString: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim()) query.set(key, String(value).trim());
    });
    const value = query.toString();
    return value ? `?${value}` : '';
  },
  normalizePagination: (raw, page = 1, limit = 20, count = 0) => raw ?? ({ page, limit, totalItems: count, totalPages: 1, hasNextPage: false, hasPrevPage: page > 1 }),
}));

vi.mock('./admin.js', () => ({
  normalizeManagedSession: (session) => ({
    sessionId: String(session.sessionId ?? session.session_id),
    status: session.sessionStatus ?? session.session_status,
    startTime: session.startTime ?? session.start_time,
    endTime: session.endTime ?? session.end_time,
    listingCount: session.listings?.length ?? 0,
  }),
}));

import { apiRequest } from './client.js';
import {
  approveAdminSession,
  cancelAdminSession,
  extendAdminSession,
  fetchAdminListingReleasePass,
  fetchAdminManagedSessionById,
  fetchAdminManagedSessions,
  fetchAdminPaymentReceipt,
  fetchAdminSessionParticipations,
  getAdminSessionControlState,
  joinSessionMonitor,
  leaveSessionMonitor,
  refundSessionDeposit,
  resumeAdminSession,
  returnAdminSession,
  suspendAdminSession,
  validateExtendEndTime,
  verifyAdminReleasePassCode,
} from './adminSessions.js';

const pageMeta = { page: 2, limit: 5, totalItems: 12, totalPages: 3, hasNextPage: true, hasPrevPage: true };

beforeEach(() => {
  vi.clearAllMocks();
  apiRequest.mockResolvedValue({ sessionId: '4', sessionStatus: 'LIVE', listings: [] });
});

describe('admin session API contracts', () => {
  it('fetches paginated management sessions with only validated query fields', async () => {
    apiRequest.mockResolvedValueOnce({ data: [{ sessionId: '4', sessionStatus: 'LIVE', listings: [] }], pagination: pageMeta });
    const result = await fetchAdminManagedSessions({ page: 2, limit: 5, status: 'LIVE' });
    expect(apiRequest).toHaveBeenCalledWith('/api/sessions/manage?page=2&limit=5', {});
    expect(result.data[0].status).toBe('LIVE');
    expect(result.pagination).toEqual(pageMeta);
  });

  it('covers the remaining session management endpoints and exact request bodies', async () => {
    await fetchAdminManagedSessionById('4/5');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/manage/4%2F5', {});
    await approveAdminSession('4');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/approve', { method: 'POST' });
    await returnAdminSession('4', 'Needs changes');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/return', { method: 'POST', body: { reason: 'Needs changes' } });
    await joinSessionMonitor('4');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/monitors', { method: 'POST' });
    await leaveSessionMonitor('4');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/monitors', { method: 'DELETE' });
    await suspendAdminSession('4', 'Incident');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/suspend', { method: 'POST', body: { reason: 'Incident' } });
    await resumeAdminSession('4', { newEndTime: '', reason: '' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/resume', { method: 'POST' });
    await resumeAdminSession('4', { newEndTime: '2028-01-01T12:00:00Z', reason: 'Resume' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/resume', { method: 'POST', body: { newEndTime: '2028-01-01T12:00:00Z', reason: 'Resume' } });
    await expect(resumeAdminSession('4', { newEndTime: 'not-a-date' })).rejects.toThrow('valid new end');
    await extendAdminSession('4', { newEndTime: '2028-01-01T12:00:00Z', reason: 'Extension' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/extend', { method: 'PATCH', body: { newEndTime: '2028-01-01T12:00:00Z', reason: 'Extension' } });
    await cancelAdminSession('4', 'Cancelled');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/cancel', { method: 'POST', body: { reason: 'Cancelled' } });
    await expect(returnAdminSession('4', ' ')).rejects.toThrow('Return reason is required');
    await expect(suspendAdminSession('4', '')).rejects.toThrow('Suspension reason is required');
    await expect(extendAdminSession('4', { newEndTime: '', reason: '' })).rejects.toThrow('new end time');
  });

  it('preserves nullable participation payments and covers refunds and receipt/pass endpoints', async () => {
    apiRequest.mockResolvedValueOnce({ data: [{ bidderId: '8', payment: null }, { bidderId: '9' }], pagination: pageMeta });
    const result = await fetchAdminSessionParticipations('4', { page: 2, limit: 5, refundStatus: 'ELIGIBLE' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/participations?page=2&limit=5&refundStatus=ELIGIBLE', {});
    expect(result.data.map((row) => row.payment)).toEqual([null, null]);
    await refundSessionDeposit('4', '8', '  duplicate deposit  ');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/participations/8/refund', { method: 'POST', body: { reason: 'duplicate deposit' } });
    await refundSessionDeposit('4', '8', ' ');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/4/participations/8/refund', { method: 'POST' });
    await fetchAdminPaymentReceipt('payment/1');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/payments/payment%2F1', {});
    apiRequest.mockResolvedValueOnce({ releasePass: { code: 'PASS-1' } });
    expect(await fetchAdminListingReleasePass('listing/2')).toEqual({ code: 'PASS-1' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/listings/listing%2F2/release-pass', {});
    apiRequest.mockResolvedValueOnce({ releasePass: { code: 'A/B' } });
    expect(await verifyAdminReleasePassCode('A/B')).toEqual({ code: 'A/B' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/release-passes/verify/A%2FB', {});
  });
});

describe('session controls and end-time validation', () => {
  const now = Date.parse('2030-01-01T00:00:00Z');
  const allowed = {
    PENDING_APPROVAL: ['canApprove', 'canReturn'],
    SCHEDULED: ['canMonitor', 'canCancel'],
    LIVE: ['canMonitor', 'canSuspend', 'canExtend', 'canCancel'],
    SUSPENDED: ['canMonitor', 'canResume', 'canExtend', 'canCancel'],
    CLOSED: [],
    CANCELLED: [],
    DRAFT: [],
  };

  it('exposes only the controls allowed for each lifecycle status', () => {
    Object.entries(allowed).forEach(([sessionStatus, keys]) => {
      const state = getAdminSessionControlState({ sessionStatus, endTime: '2030-01-02T00:00:00Z' }, now);
      ['canApprove', 'canReturn', 'canMonitor', 'canSuspend', 'canResume', 'canExtend', 'canCancel']
        .forEach((key) => expect(state[key]).toBe(keys.includes(key)));
    });
    expect(getAdminSessionControlState({ sessionStatus: 'SUSPENDED', endTime: '2030-01-02T00:00:00Z' }, now).resumeRequiresNewEndTime).toBe(false);
    expect(getAdminSessionControlState({ sessionStatus: 'SUSPENDED', endTime: '2030-01-01T00:00:00Z' }, now).resumeRequiresNewEndTime).toBe(true);
  });

  it('requires a valid future end time later than the current end time', () => {
    expect(validateExtendEndTime('bad', '2030-01-02T00:00:00Z', now)).toMatch(/valid/);
    expect(validateExtendEndTime('2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z', now)).toMatch(/future/);
    expect(validateExtendEndTime('2030-01-02T00:00:00Z', '2030-01-02T00:00:00Z', now)).toMatch(/later/);
    expect(validateExtendEndTime('2030-01-03T00:00:00Z', '2030-01-02T00:00:00Z', now)).toBe('');
  });
});
