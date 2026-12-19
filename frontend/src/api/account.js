import { apiRequest, setCsrfToken } from './client.js';

export function isFutureUtcCalendarDate(dateString, now = new Date()) {
  if (typeof dateString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    return false;
  }

  const [year, month, day] = dateString.split('-').map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return false;
  }

  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return candidate.getTime() > todayUtc;
}

export function validatePasswordChange(currentPassword, newPassword) {
  if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
    return 'Current password is required.';
  }
  if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128) {
    return 'New password must be between 12 and 128 characters.';
  }
  return '';
}

export async function fetchMyProfile({ signal } = {}) {
  const response = await apiRequest('/api/users/me', { signal });
  return response?.user ?? response ?? null;
}

export async function resubmitBidderVerification(payload) {
  let body;
  if (payload?.bidderType === 'INDIVIDUAL') {
    body = {
      bidderType: 'INDIVIDUAL',
      fname: payload.fname,
      minit: payload.minit == null || payload.minit === '' ? null : payload.minit,
      lname: payload.lname,
      nationalId: payload.nationalId,
    };
  } else if (payload?.bidderType === 'DEALER') {
    body = {
      bidderType: 'DEALER',
      companyName: payload.companyName,
      commercialRegisterNo: payload.commercialRegisterNo,
      taxRegisterNo: payload.taxRegisterNo,
      taxCardExpiryDate: payload.taxCardExpiryDate,
    };
  } else {
    throw new Error('A valid bidder subtype is required.');
  }

  return apiRequest('/api/users/me/verification', {
    method: 'PATCH',
    body,
  });
}

export async function changeMyPassword({ currentPassword, newPassword }) {
  const response = await apiRequest('/api/auth/change-password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
  if (typeof response?.csrfToken === 'string') setCsrfToken(response.csrfToken);
  return response;
}

export async function logoutAllSessions() {
  return apiRequest('/api/auth/logout-all', { method: 'POST' });
}
