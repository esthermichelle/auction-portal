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
  fetchStorageSites,
  fetchStorageSiteById,
  createStorageSite,
  updateStorageSite,
  deleteStorageSite,
  fetchGovernmentBodies,
  fetchGovernmentBodyById,
  createGovernmentBody,
  updateGovernmentBody,
  deleteGovernmentBody,
  fetchAdminUsersPage,
  createAdminUser,
  createSellerUser,
  ALLOWED_ACCOUNT_STATUS_TRANSITIONS,
  getAllowedStatusTargets,
  getAllowedVerificationActions,
} from './admin.js';
import { mockAdminApi, resetAdminMock } from './adminMock.js';

vi.mock('./client.js', async (importOriginal) => ({
  ...(await importOriginal()),
  apiRequest: vi.fn(),
}));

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

describe('Phase 4A adapter helpers', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_ADMIN_MOCK', 'false');
    apiRequest.mockResolvedValue({ data: [], pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 1 } });
  });

  it('supports storage site CRUD contracts', async () => {
    await fetchStorageSites({ page: 2, limit: 10 });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/storage-sites?page=2&limit=10', { signal: undefined });
    await fetchStorageSiteById('4');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/storage-sites/4', { signal: undefined });
    await createStorageSite({ yardName: 'Yard', location: 'Cairo' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/storage-sites', { method: 'POST', body: { yardName: 'Yard', location: 'Cairo' } });
    await updateStorageSite('4', { location: 'Giza' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/storage-sites/4', { method: 'PATCH', body: { location: 'Giza' } });
    await deleteStorageSite('4');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/storage-sites/4', { method: 'DELETE' });
  });

  it('supports government body CRUD and explicit null clearing', async () => {
    await fetchGovernmentBodies({ page: 1, limit: 20 });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/government-bodies?page=1&limit=20', { signal: undefined });
    await fetchGovernmentBodyById('5');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/government-bodies/5', { signal: undefined });
    await createGovernmentBody({ bodyName: 'Authority', contactInformation: '' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/government-bodies', { method: 'POST', body: { bodyName: 'Authority', contactInformation: null } });
    await updateGovernmentBody('5', { bodyName: 'Authority', contactInformation: '' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/government-bodies/5', { method: 'PATCH', body: { bodyName: 'Authority', contactInformation: null } });
    await deleteGovernmentBody('5');
    expect(apiRequest).toHaveBeenLastCalledWith('/api/government-bodies/5', { method: 'DELETE' });
  });

  it('returns paginated users and passes staff passwords without trimming', async () => {
    apiRequest.mockResolvedValue({ data: [{ userId: '9', userRole: 'ADMIN' }], pagination: { page: 3, limit: 5, totalItems: 12, totalPages: 3 } });
    const result = await fetchAdminUsersPage({ page: 3, limit: 5, userRole: 'ADMIN', search: ' ops ' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/users?page=3&limit=5&userRole=ADMIN&search=ops', { signal: undefined });
    expect(result.pagination.totalItems).toBe(12);
    const adminPayload = { email: 'a@b.co', username: 'admin1', password: ' 12345678901 ', fname: 'A', minit: null, lname: 'B', nationalId: '12345678901234', department: 'Ops', reason: null };
    await createAdminUser(adminPayload);
    expect(apiRequest).toHaveBeenLastCalledWith('/api/users/admins', { method: 'POST', body: adminPayload });
    const sellerPayload = { ...adminPayload, employeeCode: 'E1' };
    await createSellerUser(sellerPayload);
    expect(apiRequest).toHaveBeenLastCalledWith('/api/users/sellers', { method: 'POST', body: sellerPayload });
  });

  it('enforces account transitions, ADMIN protection, and exact verification enums', async () => {
    expect(ALLOWED_ACCOUNT_STATUS_TRANSITIONS).toEqual({ ACTIVE: ['SUSPENDED', 'BANNED'], SUSPENDED: ['ACTIVE', 'BANNED'], BANNED: ['ACTIVE'], DEFAULTED: ['ACTIVE'] });
    expect(getAllowedStatusTargets({ userRole: 'ADMIN', accountStatus: 'ACTIVE' })).toEqual([]);
    expect(getAllowedStatusTargets({ userRole: 'BIDDER', accountStatus: 'ACTIVE' })).toEqual(['SUSPENDED', 'BANNED']);
    expect(getAllowedVerificationActions({ userRole: 'BIDDER', verificationStatus: 'PENDING' }).canApprove).toBe(true);
    await updateBidderVerification('9', { verificationStatus: 'APPROVE' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/users/9/verification', { method: 'PATCH', body: { verificationStatus: 'VERIFIED' } });
    await updateBidderVerification('9', { verificationStatus: 'REJECTED', reason: 'Review failed' });
    expect(apiRequest).toHaveBeenLastCalledWith('/api/users/9/verification', { method: 'PATCH', body: { verificationStatus: 'REJECTED', reason: 'Review failed' } });
    await expect(updateBidderVerification('9', { verificationStatus: 'REJECTED', reason: ' ' })).rejects.toThrow(/reason/i);
  });
});
