import { Navigate, useLocation } from 'react-router-dom';
import { homePathForRole, normalizeRole, useAuth } from '../context/AuthContext.jsx';

/**
 * Renders children only for authenticated users; when `role` is given the
 * user's role must match (case-insensitive), otherwise they are sent to
 * their own home page.
 */
export function ProtectedRoute({ role, children }) {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (role && normalizeRole(user?.role) !== normalizeRole(role)) {
    return <Navigate to={homePathForRole(user?.role)} replace />;
  }

  return children;
}
