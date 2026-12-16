import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  decodeTokenPayload,
  extractToken,
  getStoredToken,
  loginRequest,
  registerRequest,
  storeToken,
} from '../api/client.js';

const USER_STORAGE_KEY = 'auth_user';

const AuthContext = createContext(null);

export function normalizeRole(role) {
  return typeof role === 'string' ? role.trim().toUpperCase() : '';
}

export function homePathForRole(role) {
  switch (normalizeRole(role)) {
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

function readStoredUser() {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function userFromResponse(responseBody, token) {
  if (responseBody && typeof responseBody === 'object' && responseBody.user) {
    return responseBody.user;
  }
  const payload = token ? decodeTokenPayload(token) : null;
  if (!payload) return null;
  return {
    user_id: payload.user_id ?? payload.userId ?? payload.sub,
    email: payload.email ?? undefined,
    role: payload.role ?? payload.user_role,
  };
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(() => {
    const stored = readStoredUser();
    if (stored) return stored;
    const storedToken = getStoredToken();
    return storedToken ? userFromResponse(null, storedToken) : null;
  });

  const persistSession = useCallback((nextToken, nextUser) => {
    storeToken(nextToken);
    if (nextUser) {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(nextUser));
    } else {
      localStorage.removeItem(USER_STORAGE_KEY);
    }
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const login = useCallback(
    async (email, password) => {
      const body = await loginRequest(email, password);
      const nextToken = extractToken(body);
      if (!nextToken) {
        throw new Error('Login response did not include a token');
      }
      const nextUser = userFromResponse(body, nextToken);
      persistSession(nextToken, nextUser);
      return nextUser;
    },
    [persistSession],
  );

  const register = useCallback(
    async (payload) => {
      const body = await registerRequest(payload);
      const nextToken = extractToken(body);
      if (nextToken) {
        persistSession(nextToken, userFromResponse(body, nextToken));
      }
      return body;
    },
    [persistSession],
  );

  const logout = useCallback(() => {
    persistSession(null, null);
  }, [persistSession]);

  const value = useMemo(
    () => ({
      token,
      user,
      isAuthenticated: Boolean(token && user),
      login,
      register,
      logout,
    }),
    [token, user, login, register, logout],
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
