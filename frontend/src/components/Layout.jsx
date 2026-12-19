import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { ConfirmDialog } from './ConfirmDialog.jsx';
import { StatusBanners } from './StatusBanners.jsx';
import { EgyptFlagStripe, PortalBrand } from './PortalBrand.jsx';

function navLinksForRole(role) {
  switch (role) {
    case 'ADMIN':
      return [
        { to: '/admin', label: 'Dashboard', end: true },
        { to: '/admin/users', label: 'Users', end: true },
        { to: '/admin/sessions', label: 'Sessions', end: true },
        { to: '/admin/reference-data', label: 'Reference Data', end: true },
        { to: '/admin/audit-logs', label: 'Audit Logs', end: true },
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

  const links = user
    ? [
        ...navLinksForRole(user.userRole),
        { to: '/account', label: 'Account', end: true },
      ]
    : [];

  return (
    <div className="app-shell">
      <EgyptFlagStripe />
      <header className="site-header">
        <PortalBrand compact />
        {user ? (
          <span className="app-user">
            {user.username && <strong>{user.username} · </strong>}
            {user.email ? <span>{user.email} · </span> : null}
            <span>{user.userRole ?? ''}</span>
            <button
              type="button"
              onClick={() => setConfirmingLogout(true)}
              disabled={loggingOut}
            >
              Log out
            </button>
          </span>
        ) : (
          <nav className="app-user" aria-label="Account">
            <NavLink to="/login">Log in</NavLink>
            <NavLink to="/register">Register</NavLink>
          </nav>
        )}
      </header>
      <nav className="app-nav" aria-label="Primary">
        <NavLink to="/auctions" className="app-nav-link">
          Browse Auctions
        </NavLink>
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className="app-nav-link"
          >
            {link.label}
          </NavLink>
        ))}
      </nav>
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
