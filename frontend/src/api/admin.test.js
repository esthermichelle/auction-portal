import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiRequest } from './client.js';

import {
  fetchAdminSessions,
  fetchAdminSession,
  fetchAdminUser,
  approveSession,
  returnSession,
  joinSessionMonitoring,
  leaveSessionMonitoring,
  suspendSession,
  resumeSession,
  extendSession,
  cancelSession,
} from './admin.js';

vi.mock('./client.js', () => ({
  apiRequest: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('Admin API - Read operations', () => {
  it('fetches paginated managed sessions', async () => {
    const response = {
      data: [],
      pagination: {
        page: 2,
        limit: 10,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: true,
      },
    };

    apiRequest.mockResolvedValue(response);

    expect(
      await fetchAdminSessions({ page: 2, limit: 10 }),
    ).toEqual(response);

    expect(apiRequest).toHaveBeenCalledWith(
      '/api/sessions/manage?page=2&limit=10',
      { signal: undefined },
    );
  });

  it('fetches a specific session', async () => {
    await fetchAdminSession('15');

    expect(apiRequest).toHaveBeenCalledWith(
      '/api/sessions/manage/15',
      { signal: undefined },
    );
  });

  it('fetches a specific user', async () => {
    await fetchAdminUser('9');

    expect(apiRequest).toHaveBeenCalledWith(
      '/api/users/9',
      { signal: undefined },
    );
  });

  it('forwards the abort signal', async () => {
    const controller = new AbortController();

    await fetchAdminSessions({
      signal: controller.signal,
    });

    expect(apiRequest).toHaveBeenCalledWith(
      '/api/sessions/manage?page=1&limit=20',
      { signal: controller.signal },
    );
  });

  it('propagates backend errors', async () => {
    const error = new Error('Forbidden');

    apiRequest.mockRejectedValue(error);

    await expect(fetchAdminSessions()).rejects.toBe(error);
  });
});

describe('Admin API - Session management', () => {
  const sessionId = '15';
  const base = `/api/sessions/${sessionId}`;
  const newEndTime = '2027-01-01T12:00:00.000Z';

  it('approves a session', async () => {
    await approveSession(sessionId);

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/approve`,
      { method: 'POST' },
    );
  });

  it('returns a session to the seller with a reason', async () => {
    await returnSession(sessionId, 'Incorrect listing details');

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/return`,
      {
        method: 'POST',
        body: { reason: 'Incorrect listing details' },
      },
    );
  });

  it('joins session monitoring', async () => {
    await joinSessionMonitoring(sessionId);

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/monitors`,
      { method: 'POST' },
    );
  });

  it('leaves session monitoring', async () => {
    await leaveSessionMonitoring(sessionId);

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/monitors`,
      { method: 'DELETE' },
    );
  });

  it('suspends a session with a reason', async () => {
    await suspendSession(sessionId, 'Technical incident');

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/suspend`,
      {
        method: 'POST',
        body: { reason: 'Technical incident' },
      },
    );
  });

  it('resumes a session without additional changes', async () => {
    await resumeSession(sessionId);

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/resume`,
      {
        method: 'POST',
        body: {
          newEndTime: undefined,
          reason: undefined,
        },
      },
    );
  });

  it('resumes a session with a new end time', async () => {
    await resumeSession(sessionId, {
      newEndTime,
      reason: 'Technical incident resolved',
    });

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/resume`,
      {
        method: 'POST',
        body: {
          newEndTime,
          reason: 'Technical incident resolved',
        },
      },
    );
  });

  it('extends a session', async () => {
    await extendSession(sessionId, {
      newEndTime,
      reason: 'Compensate for downtime',
    });

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/extend`,
      {
        method: 'PATCH',
        body: {
          newEndTime,
          reason: 'Compensate for downtime',
        },
      },
    );
  });

  it('cancels a session with a reason', async () => {
    await cancelSession(sessionId, 'Administrative decision');

    expect(apiRequest).toHaveBeenCalledWith(
      `${base}/cancel`,
      {
        method: 'POST',
        body: { reason: 'Administrative decision' },
      },
    );
  });

  it('propagates session management errors', async () => {
    const error = new Error('Session cannot be cancelled');

    apiRequest.mockRejectedValue(error);

    await expect(
      cancelSession(sessionId, 'Administrative decision'),
    ).rejects.toBe(error);
  });
});