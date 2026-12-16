import { Navigate, useLocation } from 'react-router-dom';
import { normalizeRole, useAuth } from '../context/AuthContext.jsx';
import { LoadingState } from './LoadingState.jsx';

/**
 * Renders children only for authenticated users. When `role` (string) or
 * `allowedRoles` (array) is given, the user's `userRole` must be allowed,
 * otherwise they are sent to /unauthorized. DEFAULTED accounts are
 * authenticated (read-only) and are not treated as logged out.
 */
export function ProtectedRoute({ role, allowedRoles, children }) {
  const { isAuthenticated, isLoading, user } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingState label="Restoring your session…" />;
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  const allowed = [
    ...(Array.isArray(allowedRoles) ? allowedRoles : []),
    ...(role ? [role] : []),
  ].map(normalizeRole);

  if (allowed.length > 0 && !allowed.includes(normalizeRole(user?.userRole))) {
    return <Navigate to="/unauthorized" replace state={{ from: location.pathname }} />;
  }

  return children;
}
