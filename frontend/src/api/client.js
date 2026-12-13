const TOKEN_STORAGE_KEY = 'auth_token';

const envBaseUrl = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/$/, '');
export const API_BASE_URL = envBaseUrl;

/** Decode a JWT payload without verifying it (routing/display only). */
export function decodeTokenPayload(token) {
  try {
    const segment = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = segment.padEnd(Math.ceil(segment.length / 4) * 4, '=');
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

export function getStoredToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function storeToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

function errorMessageFromBody(body, status) {
  if (body && typeof body === 'object') {
    if (typeof body.error === 'string' && body.error) {
      if (Array.isArray(body.details) && body.details.length > 0) {
        const detailText = body.details
          .map((d) => (d && typeof d.message === 'string' ? d.message : ''))
          .filter(Boolean)
          .join('; ');
        return detailText ? `${body.error}: ${detailText}` : body.error;
      }
      return body.error;
    }
    if (typeof body.message === 'string' && body.message) {
      return body.message;
    }
  }
  return `Request failed (${status})`;
}

export async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const effectiveToken = token ?? getStoredToken();
  if (effectiveToken) {
    headers.Authorization = `Bearer ${effectiveToken}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw new Error(errorMessageFromBody(data, response.status));
  }
  return data;
}

/**
 * Auth endpoints (#53 on the backend is not merged yet).
 * Contract assumed here: POST /api/auth/login { email, password } returns a
 * JWT (in `token`/`accessToken`, or a bare token) whose payload carries
 * { user_id, role }; POST /api/auth/register accepts the same identifying
 * fields plus `role`. The client is deliberately tolerant about the exact
 * response envelope until #53 locks it down.
 */
export async function loginRequest(email, password) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export async function registerRequest(payload) {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: payload,
  });
}

/** Pull a token out of whatever envelope the auth endpoint returns. */
export function extractToken(responseBody) {
  if (!responseBody) return null;
  if (typeof responseBody === 'string') return responseBody;
  return (
    responseBody.token ??
    responseBody.accessToken ??
    responseBody.access_token ??
    responseBody.data?.token ??
    responseBody.data?.accessToken ??
    null
  );
}
