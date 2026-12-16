import { Link } from 'react-router-dom';
import { homePathForRole, useAuth } from '../context/AuthContext.jsx';

export function UnauthorizedPage() {
  const { user, isAuthenticated } = useAuth();
  const home = homePathForRole(user?.userRole);

  return (
    <div className="auth-page">
      <section className="auth-card">
        <h1>Access denied</h1>
        <p>
          You do not have permission to view this page. The portal only shows
          the sections for your account role.
        </p>
        {isAuthenticated ? (
          <p>
            <Link to={home}>Go to your home page</Link>
          </p>
        ) : (
          <p>
            <Link to="/login">Log in</Link>
          </p>
        )}
      </section>
    </div>
  );
}
