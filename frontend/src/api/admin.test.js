import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from './client.js';
import {
  ApiNotImplementedError,
  approveSession,
  cancelSession,
  closeSession,
  extendSession,
  fetchAdminUsers,
  fetchAuditLogById,
  fetchAuditLogs,
  fetchManagedSessions,
  fetchUserById,
  normalizeAdminUser,
  resumeSession,
  returnSession,
  suspendSession,
  updateBidderVerification,
  updateUserAccountStatus,
} from './admin.js';
import { mockAdminApi, resetAdminMock } from './adminMock.js';

vi.mock('./client.js', () => ({ apiRequest: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('VITE_ADMIN_MOCK', 'false');
  resetAdminMock();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('admin API live endpoints', () => {
  it('normalizes managed sessions', async () => {
    apiRequest.mockResolvedValue({
      data: [{ sessionId: '15', sessionStatus: 'LIVE', depositAmount: '5000' }],
      pagination: { page: 1 },
    });
    const result = await fetchManagedSessions({ page: 1, limit: 50 });

    expect(apiRequest).toHaveBeenCalledWith(
      '/api/sessions/manage?page=1&limit=50',
      { signal: undefined },
    );
    expect(result.data[0]).toMatchObject({
      sessionId: '15',
      status: 'LIVE',
      depositAmount: 5000,
    });
  });

  it('preserves live session action payloads', async () => {
    apiRequest.mockResolvedValue({
      sessionId: '15',
      sessionStatus: 'SCHEDULED',
    });
    await approveSession('15');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/15/approve', {
      method: 'POST',
    });
    await returnSession('15', 'Fix');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/15/return', {
      method: 'POST',
      body: { reason: 'Fix' },
    });
    await suspendSession('15', 'Hold');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/15/suspend', {
      method: 'POST',
      body: { reason: 'Hold' },
    });
    await resumeSession('15', { reason: 'Resolved' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/15/resume', {
      method: 'POST',
      body: { reason: 'Resolved' },
    });
    await extendSession('15', {
      newEndTime: '2027-01-01T12:00:00.000Z',
      reason: 'Downtime',
    });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/15/extend', {
      method: 'PATCH',
      body: {
        newEndTime: '2027-01-01T12:00:00.000Z',
        reason: 'Downtime',
      },
    });
    await cancelSession('15', 'Withdrawn');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/sessions/15/cancel', {
      method: 'POST',
      body: { reason: 'Withdrawn' },
    });
  });

  it('marks live close as unimplemented', async () => {
    await expect(closeSession('15', 'Done')).rejects.toBeInstanceOf(
      ApiNotImplementedError,
    );
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('calls live user and audit endpoints', async () => {
    apiRequest.mockResolvedValue({
      user: { userId: '9', userRole: 'BIDDER', accountStatus: 'ACTIVE' },
    });
    expect((await fetchUserById('9')).userId).toBe('9');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/users/9', {
      signal: undefined,
    });
    await updateBidderVerification('9', {
      verificationStatus: 'REJECTED',
      reason: 'Missing ID',
    });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/users/9/verification', {
      method: 'PATCH',
      body: { verificationStatus: 'REJECTED', reason: 'Missing ID' },
    });
    await updateUserAccountStatus('9', {
      accountStatus: 'SUSPENDED',
      reason: 'Policy',
    });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/users/9/status', {
      method: 'PATCH',
      body: { accountStatus: 'SUSPENDED', reason: 'Policy' },
    });
    apiRequest.mockResolvedValue({ data: [], pagination: { page: 1 } });
    await fetchAuditLogs({ actionType: 'SUSPEND_SESSION', page: 1, limit: 20 });
    expect(apiRequest).toHaveBeenLastCalledWith(
      '/api/audit-logs?actionType=SUSPEND_SESSION&page=1&limit=20',
      { signal: undefined },
    );
    apiRequest.mockResolvedValue({ auditLog: { logId: '42' } });
    expect((await fetchAuditLogById('42')).logId).toBe('42');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/audit-logs/42', {
      signal: undefined,
    });
  });

  it('flattens nested user profile fields', () => {
    const normalized = normalizeAdminUser({
      user: {
        userId: 7,
        userRole: 'bidder',
        accountStatus: 'active',
        profile: { companyName: 'Delta Motors', verificationStatus: 'PENDING' },
      },
    });

    expect(normalized).toMatchObject({
      userId: '7',
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
      companyName: 'Delta Motors',
      verificationStatus: 'PENDING',
    });
  });

  it('converts a 404 from GET /api/users to ApiNotImplementedError', async () => {
    apiRequest.mockRejectedValue({ status: 404, message: 'Not found' });
    await expect(fetchAdminUsers()).rejects.toBeInstanceOf(ApiNotImplementedError);
  });
});

describe('admin API mock endpoints', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_ADMIN_MOCK', 'true');
  });

  it('records string reasons for session suspension and return', async () => {
    await suspendSession('101', 'Safety review');
    await returnSession('102', 'Correct listing details');
    const { data } = await mockAdminApi.fetchAuditLogs({ limit: 20 });

    expect(data[0]).toMatchObject({
      actionType: 'RETURN_SESSION_TO_DRAFT',
      reason: 'Correct listing details',
    });
    expect(data[1]).toMatchObject({
      actionType: 'SUSPEND_SESSION',
      reason: 'Safety review',
    });
    expect(typeof data[0].reason).toBe('string');
    expect(typeof data[1].reason).toBe('string');
  });

  it('filters mock audit logs by from and to timestamps', async () => {
    const allLogs = await mockAdminApi.fetchAuditLogs({ limit: 20 });
    const targetLog = allLogs.data.find((entry) => entry.logId === '9003');
    const result = await fetchAuditLogs({
      from: targetLog.createdAt,
      to: targetLog.createdAt,
    });

    expect(result.data).toHaveLength(1);
    expect(result.data[0].logId).toBe(targetLog.logId);
  });
});
