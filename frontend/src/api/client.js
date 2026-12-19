// Cookie-session API client.
//
// The backend uses opaque server-side sessions: the session cookie is
// HttpOnly (JavaScript must never read it) and unsafe requests are protected
// by a per-session CSRF synchronizer token kept only in memory here.
// Nothing authentication-related is persisted in web storage.
let csrfToken = null;

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const envBaseUrl = (import.meta.env?.VITE_API_URL ?? "")
  .trim()
  .replace(/\/$/, "");
export const API_BASE_URL = envBaseUrl;

export function setCsrfToken(token) {
  csrfToken = typeof token === "string" && token ? token : null;
}

export function getCsrfToken() {
  return csrfToken;
}

export class ApiError extends Error {
  constructor(status, message, body = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    this.code = body?.code;
    // Backend validation errors arrive as `details: [{ path, message }]`.
    this.errors = body?.errors ?? body?.details ?? undefined;
    this.details = body?.details ?? body?.errors ?? undefined;
  }
}

/** Turn an ApiError (or any error) into a user-facing message. */
export function getErrorMessage(
  error,
  fallback = "Request failed. Please try again.",
) {
  if (error && typeof error === "object") {
    if (error.status === 429) {
      return "Too many attempts. Please wait a moment before trying again.";
    }
    const details = error.details ?? error.errors ?? error.body?.details;
    if (Array.isArray(details) && details.length > 0) {
      const text = details
        .map((d) => (d && typeof d.message === "string" ? d.message : ""))
        .filter(Boolean)
        .join("; ");
      if (text) return text;
    }
    if (typeof error.message === "string" && error.message)
      return error.message;
    if (typeof error.body?.error === "string" && error.body.error)
      return error.body.error;
  }
  return fallback;
}

export const formatApiErrorMessage = getErrorMessage;

export function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      searchParams.set(key, String(value).trim());
    }
  }
  const serialized = searchParams.toString();
  return serialized ? `?${serialized}` : '';
}

export function normalizePagination(
  raw,
  fallbackPage = 1,
  fallbackLimit = 20,
  fallbackCount = 0,
) {
  if (!raw || typeof raw !== 'object') {
    return {
      page: fallbackPage,
      limit: fallbackLimit,
      totalItems: fallbackCount,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: fallbackPage > 1,
    };
  }
  const page = Number(raw.page ?? fallbackPage);
  const limit = Number(raw.limit ?? fallbackLimit);
  const totalItems = Number(raw.totalItems ?? raw.total ?? fallbackCount);
  const totalPages = Math.max(
    1,
    Number(raw.totalPages ?? Math.ceil(totalItems / Math.max(1, limit))),
  );
  return {
    page,
    limit,
    totalItems,
    totalPages,
    hasNextPage: raw.hasNextPage ?? page < totalPages,
    hasPrevPage: raw.hasPrevPage ?? page > 1,
  };
}

function dispatchUnauthorized() {
  setCsrfToken(null);
  try {
    const target = typeof window !== "undefined" ? window : globalThis;
    const event =
      typeof CustomEvent !== "undefined"
        ? new CustomEvent("auth:unauthorized")
        : new Event("auth:unauthorized");
    target.dispatchEvent(event);
  } catch {
    // Event dispatch must never mask the original 401 handling.
  }
}

//a wrapper around the browser's built-in fetch() API
export async function apiRequest(
  path,
  {
    method = "GET",
    body,
    headers: customHeaders,
    // Credential/bootstrap endpoints pass this so a 401 there (wrong
    // password, or no session yet) does not dispatch the global
    // auth:unauthorized event that clears an authenticated session.
    // It is destructured here and never forwarded to fetch.
    skipUnauthorizedEvent = false,
    ...options
  } = {},
) {
  const normalizedMethod = method.toUpperCase();
  const headers = new Headers(customHeaders);

  const isFormData =
    typeof FormData !== "undefined" && body instanceof FormData;

  if (body !== undefined && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (UNSAFE_METHODS.has(normalizedMethod) && csrfToken) {
    headers.set("X-CSRF-Token", csrfToken);
  }

  const url =
    API_BASE_URL && /^\/api\//.test(path) ? `${API_BASE_URL}${path}` : path;

  const response = await fetch(url, {
    ...options,
    method: normalizedMethod,
    headers,
    credentials: "include",
    body:
      body === undefined
        ? undefined
        : isFormData || typeof body === "string"
          ? body
          : JSON.stringify(body),
  });

  if (response.status === 401 && !skipUnauthorizedEvent) {
    dispatchUnauthorized();
  }

  if (response.status === 204) {
    return undefined;
  }

  const responseBody = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      response.status,
      responseBody?.error ??
        responseBody?.message ??
        `Request failed (${response.status})`,
      responseBody,
    );
  }

  return responseBody;
}

// --- Auth endpoints (cookie sessions, see AuthContext) ---

export function loginRequest(email, password) {
  return apiRequest("/api/auth/login", {
    method: "POST",
    body: { email, password },
    skipUnauthorizedEvent: true,
  });
}

export function registerRequest(payload) {
  return apiRequest("/api/auth/register", { method: "POST", body: payload });
}

export function getMeRequest() {
  return apiRequest("/api/auth/me", { skipUnauthorizedEvent: true });
}

export function logoutRequest() {
  return apiRequest("/api/auth/logout", { method: "POST" });
}
