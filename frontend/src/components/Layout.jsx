import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { ConfirmDialog } from './ConfirmDialog.jsx';

export function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  function handleLogout() {
    setConfirmingLogout(false);
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="app-title">Government Asset Auction Portal</span>
        <span className="app-user">
          {user?.email ? <span>{user.email} · </span> : null}
          <span>{user?.role ?? ''}</span>
          <button type="button" onClick={() => setConfirmingLogout(true)}>
            Log out
          </button>
        </span>
      </header>
      <main className="app-main">{children}</main>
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
