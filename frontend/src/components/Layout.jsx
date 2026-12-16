import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { homePathForRole, useAuth } from '../context/AuthContext.jsx';
import { ConfirmDialog } from './ConfirmDialog.jsx';
import { StatusBanners } from './StatusBanners.jsx';

function navLinksForRole(role) {
  switch (role) {
    case 'ADMIN':
      return [
        { to: '/admin', label: 'Dashboard', end: true },
        { to: '/admin/audit-logs', label: 'Audit Logs' },
      ];
    case 'SELLER':
      return [{ to: '/seller', label: 'Dashboard', end: true }];
    case 'BIDDER':
      return [{ to: '/bidder', label: 'Dashboard', end: true }];
    default:
      return [];
  }
}

export function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setConfirmingLogout(false);
    setLoggingOut(true);
    try {
      await logout();
    } catch {
      // AuthContext clears local state even when the request fails.
    } finally {
      setLoggingOut(false);
      navigate('/login', { replace: true });
    }
  }

  const links = navLinksForRole(user?.userRole);

  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="app-title">Government Asset Auction Portal</span>
        <span className="app-user">
          {user?.email ? <span>{user.email} · </span> : null}
          <span>{user?.userRole ?? ''}</span>
          <button
            type="button"
            onClick={() => setConfirmingLogout(true)}
            disabled={loggingOut}
          >
            Log out
          </button>
        </span>
      </header>
      {links.length > 0 ? (
        <nav className="app-nav" aria-label="Primary">
          {links.map((link) => (
            <NavLink key={link.to} to={link.to} end={link.end} className="app-nav-link">
              {link.label}
            </NavLink>
          ))}
          <NavLink to={homePathForRole(user?.userRole)} className="app-nav-home">
            Home
          </NavLink>
        </nav>
      ) : null}
      <main className="app-main">
        <StatusBanners />
        {children}
      </main>
      <ConfirmDialog
        open={confirmingLogout}
        title="Log out?"
        message="You will need to log in again to continue."
        confirmLabel="Log out"
        onConfirm={handleLogout}
        onCancel={() => setConfirmingLogout(false)}
      />
    </div>
  );
}
