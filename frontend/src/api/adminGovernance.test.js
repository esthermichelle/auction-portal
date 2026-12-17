import { beforeEach, expect, it, vi } from 'vitest';
import { apiRequest } from './client.js';
import * as u from './adminDirectory.js';
import { ADMIN_USER_CONTRACT } from './adminUserWireFields.js';
import * as r from './adminReference.js';
vi.mock('./client.js', () => ({ apiRequest: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
it('encodes directory filters and pagination', () => {
  const signal = new AbortController().signal;
  u.fetchAdminUsers({
    page: 2,
    limit: 10,
    search: ' Ali Hassan ',
    userRole: 'BIDDER',
    verificationStatus: 'PENDING',
    signal,
  });
  expect(apiRequest).toHaveBeenCalledWith(
    '/api/users?page=2&limit=10&userRole=BIDDER&verificationStatus=PENDING&search=Ali+Hassan',
    { signal },
  );
});
it('fetches a user by id', () => {
  u.fetchUserDetails('4');
  expect(apiRequest).toHaveBeenCalledWith('/api/users/4', {
    signal: undefined,
  });
});
it.each(['ADMIN', 'SELLER'])(
  'creates %s staff using correct endpoint',
  (role) => {
    const body = { email: 'test@example.test' };
    u.createStaffUser(role, body);
    expect(apiRequest).toHaveBeenCalledWith(
      '/api/users/' + (role === 'ADMIN' ? 'admins' : 'sellers'),
      { method: 'POST', body },
    );
  },
);
it('rejects a non-staff role', () => {
  expect(() => u.createStaffUser('BIDDER', {})).toThrow();
  expect(apiRequest).not.toHaveBeenCalled();
});
it('forwards user status mutation', () => {
  const body = { accountStatus: 'SUSPENDED', reason: 'Review' };
  u.updateAdminUserStatus('9', body);
  expect(apiRequest).toHaveBeenCalledWith('/api/users/9/status', {
    method: 'PATCH',
    body: { [ADMIN_USER_CONTRACT.statusField]: 'SUSPENDED', reason: 'Review' },
  });
});
it('forwards verification action', () => {
  const body = { action: 'REJECT', reason: 'Incomplete documents' };
  u.updateAdminVerification('9', body);
  expect(apiRequest).toHaveBeenCalledWith('/api/users/9/verification', {
    method: 'PATCH',
    body: {
      [ADMIN_USER_CONTRACT.verificationField]: ADMIN_USER_CONTRACT.rejectValue,
      reason: 'Incomplete documents',
    },
  });
});
it.each([
  ['sites', 'storage-sites'],
  ['bodies', 'government-bodies'],
])('wires all reference endpoints for %s', (kind, path) => {
  const base = '/api/' + path;
  const body = { test: 'value' };
  r.fetchReferenceRecords(kind, { page: 2 });
  expect(apiRequest).toHaveBeenLastCalledWith(base + '?page=2&limit=20', {
    signal: undefined,
  });
  r.fetchReferenceRecord(kind, '9');
  expect(apiRequest).toHaveBeenLastCalledWith(base + '/9', {
    signal: undefined,
  });
  r.createReferenceRecord(kind, body);
  expect(apiRequest).toHaveBeenLastCalledWith(base, { method: 'POST', body });
  r.updateReferenceRecord(kind, '9', body);
  expect(apiRequest).toHaveBeenLastCalledWith(base + '/9', {
    method: 'PATCH',
    body,
  });
  r.deleteReferenceRecord(kind, '9');
  expect(apiRequest).toHaveBeenLastCalledWith(base + '/9', {
    method: 'DELETE',
  });
});
