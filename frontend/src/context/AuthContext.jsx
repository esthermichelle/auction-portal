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
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearSession = useCallback(() => {
    setCsrfToken(null);
    setUser(null);
  }, []);

  const applySession = useCallback((body) => {
    if (body && typeof body === 'object') {
      if (body.user) setUser(body.user);
      if (typeof body.csrfToken === 'string') setCsrfToken(body.csrfToken);
    }
  }, []);

  // Any 401 from the API client means the server session is gone.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handler = () => {
      clearSession();
    };
    window.addEventListener('auth:unauthorized', handler);
    return () => window.removeEventListener('auth:unauthorized', handler);
  }, [clearSession]);

  const refreshSession = useCallback(async () => {
    try {
      const body = await apiRequest('/api/auth/me');
      if (mountedRef.current) {
        applySession(body);
        setSessionError('');
        setIsLoading(false);
      }
      return body?.user ?? null;
    } catch (err) {
      if (mountedRef.current) {
        setIsLoading(false);
        if (err instanceof ApiError && err.status === 401) {
          // Confirmed: no valid session.
          clearSession();
          setSessionError('');
        } else {
          // Server/network problem: do not claim the session expired.
          setSessionError(
            getErrorMessage(err, 'Could not restore your session. Please try again.'),
          );
        }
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
      const body = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email: typeof email === 'string' ? email.trim() : email, password },
      });
      applySession(body);
      if (mountedRef.current) {
        setIsLoading(false);
        setSessionError('');
      }
      return body?.user ?? null;
    },
    [applySession],
  );

  const register = useCallback(
    async (payload) => {
      const body = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: payload,
      });
      // Registration creates an authenticated session server-side.
      applySession(body);
      if (mountedRef.current) {
        setIsLoading(false);
        setSessionError('');
      }
      return body?.user ?? body ?? null;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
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

  const isDefaulted = user?.accountStatus === 'DEFAULTED';
  const dealerTaxExpired = isDealerTaxCardExpired(user);

  const value = useMemo(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      isDefaulted,
      isDealerTaxExpired: dealerTaxExpired,
      isReadOnly: Boolean(isDefaulted || dealerTaxExpired),
      sessionError,
      login,
      register,
      logout,
      refreshSession,
    }),
    [
      user,
      isLoading,
      isDefaulted,
      dealerTaxExpired,
      sessionError,
      login,
      register,
      logout,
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
