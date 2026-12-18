import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ApiError,
  apiRequest,
  getErrorMessage,
  setCsrfToken,
} from '../api/client.js';
import { fetchMyProfile } from '../api/account.js';

export const AuthContext = createContext(null);

export function normalizeRole(role) {
  return typeof role === 'string' ? role.trim().toUpperCase() : '';
}

export function homePathForRole(role) {
  const value = role && typeof role === 'object' ? role.userRole : role;
  switch (normalizeRole(value)) {
    case 'ADMIN':
      return '/admin';
    case 'SELLER':
      return '/seller';
    case 'BIDDER':
      return '/bidder';
    default:
      return '/login';
  }
}

function parseExpiryDate(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const [, y, m, d] = dateOnly.map(Number);
    const time = Date.UTC(y, m - 1, d);
    const date = new Date(time);
    if (
      date.getUTCFullYear() !== y ||
      date.getUTCMonth() !== m - 1 ||
      date.getUTCDate() !== d
    ) {
      return null;
    }
    return time;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

export function isDealerTaxCardExpired(user) {
  if (!user || user.bidderType !== 'DEALER') return false;
  const expiry = parseExpiryDate(user.taxCardExpiryDate);
  if (expiry === null) return false;
  const now = new Date();
  // Expired only once the calendar day is past the expiry date (UTC), so a
  // card expiring today is not flagged this morning.
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return expiry < todayUtc;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [extendedProfile, setExtendedProfile] = useState({
    userId: null,
    data: null,
    loading: false,
    error: '',
  });
  const mountedRef = useRef(true);
  const userRef = useRef(user);
  userRef.current = user;
  const profileCacheRef = useRef(new Map());
  const profileRequestsRef = useRef(new Map());
  const profileRequestIdRef = useRef(0);
  const profileControllerRef = useRef(null);
  const profileControllerUserIdRef = useRef(null);
  const previousProfileUserIdRef = useRef(user?.userId ?? null);
  // Bumped whenever a newer session operation starts (login, register,
  // logout, unauthorized event, unmount). Async results captured under an
  // older version must not touch state — e.g. a slow /api/auth/me 401 must
  // never clear a session that a later login just established.
  const sessionVersionRef = useRef(0);

  const clearProfileCache = useCallback(() => {
    profileRequestIdRef.current += 1;
    profileControllerRef.current?.abort();
    profileControllerRef.current = null;
    profileControllerUserIdRef.current = null;
    profileCacheRef.current.clear();
    profileRequestsRef.current.clear();
    setExtendedProfile({ userId: null, data: null, loading: false, error: '' });
  }, []);

  const loadProfile = useCallback(async (targetUserId, force = false) => {
    if (!targetUserId || String(userRef.current?.userId) !== String(targetUserId)) {
      return null;
    }

    const cacheKey = String(targetUserId);
    const cached = profileCacheRef.current.get(cacheKey);
    if (cached && !force) {
      setExtendedProfile({ userId: targetUserId, data: cached, loading: false, error: '' });
      return cached;
    }
    const pending = profileRequestsRef.current.get(cacheKey);
    if (pending && !force) return pending;

    profileControllerRef.current?.abort();
    const controller = new AbortController();
    profileControllerRef.current = controller;
    profileControllerUserIdRef.current = targetUserId;
    const requestId = ++profileRequestIdRef.current;
    setExtendedProfile((previous) => ({
      userId: targetUserId,
      data: previous.userId === targetUserId ? previous.data : cached ?? null,
      loading: true,
      error: '',
    }));

    const request = (async () => {
      try {
        const profile = await fetchMyProfile({ signal: controller.signal });
        const isCurrent = mountedRef.current &&
          profileRequestIdRef.current === requestId &&
          String(userRef.current?.userId) === String(targetUserId) &&
          String(profile?.userId) === String(targetUserId);
        if (!isCurrent) return null;
        profileCacheRef.current.set(cacheKey, profile);
        setExtendedProfile({ userId: targetUserId, data: profile, loading: false, error: '' });
        return profile;
      } catch (caughtError) {
        const isCurrent = mountedRef.current &&
          profileRequestIdRef.current === requestId &&
          String(userRef.current?.userId) === String(targetUserId);
        if (!isCurrent || caughtError?.name === 'AbortError') return null;
        setExtendedProfile((previous) => ({
          userId: targetUserId,
          data: previous.userId === targetUserId ? previous.data : null,
          loading: false,
          error: getErrorMessage(caughtError, 'Could not load account profile.'),
        }));
        return null;
      } finally {
        if (profileRequestsRef.current.get(cacheKey) === request) {
          profileRequestsRef.current.delete(cacheKey);
        }
        if (profileControllerRef.current === controller) {
          profileControllerRef.current = null;
          profileControllerUserIdRef.current = null;
        }
      }
    })();

    profileRequestsRef.current.set(cacheKey, request);
    return request;
  }, []);

  const ensureProfile = useCallback(() =>
    loadProfile(userRef.current?.userId, false), [loadProfile]);
  const refreshProfile = useCallback(() =>
    loadProfile(userRef.current?.userId, true), [loadProfile]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionVersionRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const userId = user?.userId;
    if (String(previousProfileUserIdRef.current ?? '') !== String(userId ?? '')) {
      const activeRequestBelongsToCurrentUser =
        profileControllerUserIdRef.current != null &&
        String(profileControllerUserIdRef.current) === String(userId ?? '');
      if (previousProfileUserIdRef.current !== null && !activeRequestBelongsToCurrentUser) {
        profileRequestIdRef.current += 1;
        profileControllerRef.current?.abort();
        profileControllerRef.current = null;
        profileControllerUserIdRef.current = null;
        profileRequestsRef.current.clear();
      }
      previousProfileUserIdRef.current = userId ?? null;
    }
    if (!userId) {
      setExtendedProfile({ userId: null, data: null, loading: false, error: '' });
      return;
    }
    setExtendedProfile({
      userId,
      data: profileCacheRef.current.get(String(userId)) ?? null,
      loading: false,
      error: '',
    });
  }, [user?.userId]);

  useEffect(() => {
    if (
      user?.accountStatus === 'DEFAULTED' ||
      (user?.userRole === 'BIDDER' && user?.verificationStatus === 'REJECTED')
    ) {
      void ensureProfile();
    }
  }, [ensureProfile, user?.accountStatus, user?.userId, user?.userRole, user?.verificationStatus]);

  const clearSession = useCallback(() => {
    setCsrfToken(null);
    setUser(null);
    clearProfileCache();
  }, [clearProfileCache]);

  const applySession = useCallback((body) => {
    if (body && typeof body === 'object') {
      if (body.user) setUser(body.user);
      if (typeof body.csrfToken === 'string') setCsrfToken(body.csrfToken);
    }
  }, []);

  // Any 401 from a normal authenticated API request means the server
  // session is gone. Bump the version first so no in-flight bootstrap can
  // resurrect the cleared session afterwards.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handler = () => {
      sessionVersionRef.current += 1;
      clearSession();
    };
    window.addEventListener('auth:unauthorized', handler);
    return () => window.removeEventListener('auth:unauthorized', handler);
  }, [clearSession]);

  const refreshSession = useCallback(async () => {
    const version = sessionVersionRef.current;
    const isCurrent = () => mountedRef.current && version === sessionVersionRef.current;
    try {
      // skipUnauthorizedEvent: AuthContext owns the bootstrap decision and
      // only clears the user if this request is still current (see below).
      const body = await apiRequest('/api/auth/me', { skipUnauthorizedEvent: true });
      if (!isCurrent()) return body?.user ?? null;
      applySession(body);
      setSessionError('');
      setIsLoading(false);
      return body?.user ?? null;
    } catch (err) {
      if (!isCurrent()) return null;
      if (err?.name === 'AbortError') return null;
      setIsLoading(false);
      if (err instanceof ApiError && err.status === 401) {
        // Confirmed: no valid session (and no newer login superseded us).
        clearSession();
        setSessionError('');
      } else {
        // Server/network problem: do not claim the session expired.
        setSessionError(
          getErrorMessage(err, 'Could not restore your session. Please try again.'),
        );
      }
      return null;
    }
  }, [applySession, clearSession]);

  // Session bootstrap on application start (HttpOnly cookie is sent by the
  // browser; JavaScript never reads it).
  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (email, password) => {
      // Starting login invalidates any in-flight bootstrap/logout result.
      const version = ++sessionVersionRef.current;
      const isCurrent = () => mountedRef.current && version === sessionVersionRef.current;
      try {
        const body = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: { email: typeof email === 'string' ? email.trim() : email, password },
          // Wrong credentials are a form error, not a global logout event.
          skipUnauthorizedEvent: true,
        });
        if (!isCurrent()) return body?.user ?? null;
        applySession(body);
        setIsLoading(false);
        setSessionError('');
        return body?.user ?? null;
      } catch (err) {
        // Unblock route guards even when login fails (the bootstrap that
        // would have cleared loading was invalidated above).
        if (isCurrent()) setIsLoading(false);
        throw err;
      }
    },
    [applySession],
  );

  const register = useCallback(
    async (payload) => {
      const version = ++sessionVersionRef.current;
      const isCurrent = () => mountedRef.current && version === sessionVersionRef.current;
      try {
        const body = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: payload,
        });
        if (!isCurrent()) return body?.user ?? body ?? null;
        // Registration creates an authenticated session server-side.
        applySession(body);
        setIsLoading(false);
        setSessionError('');
        return body?.user ?? body ?? null;
      } catch (err) {
        if (isCurrent()) setIsLoading(false);
        throw err;
      }
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    // Invalidate outstanding bootstrap/login/register operations.
    sessionVersionRef.current += 1;
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Handle failure gracefully: the local session is cleared either way
      // (a 401 also clears it via the unauthorized listener).
    } finally {
      clearSession();
      if (mountedRef.current) setIsLoading(false);
    }
  }, [clearSession]);

  const clearLocalSession = useCallback(() => {
    sessionVersionRef.current += 1;
    clearSession();
    setSessionError('');
    if (mountedRef.current) setIsLoading(false);
  }, [clearSession]);

  const isDefaulted = user?.accountStatus === 'DEFAULTED';
  const dealerTaxExpired = isDealerTaxCardExpired(user);

  const value = useMemo(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      isDefaulted,
      isDealerTaxExpired: dealerTaxExpired,
      // Only DEFAULTED is globally read-only (backend requireActiveAccount).
      // An expired dealer tax card blocks verification-dependent actions
      // only (backend requireVerifiedBidder), so it is exposed separately
      // via isDealerTaxExpired and must not disable unrelated mutations.
      isReadOnly: isDefaulted,
      sessionError,
      extendedProfile,
      ensureProfile,
      refreshProfile,
      login,
      register,
      logout,
      clearLocalSession,
      refreshSession,
    }),
    [
      user,
      isLoading,
      isDefaulted,
      dealerTaxExpired,
      sessionError,
      extendedProfile,
      ensureProfile,
      refreshProfile,
      login,
      register,
      logout,
      clearLocalSession,
      refreshSession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return context;
}
