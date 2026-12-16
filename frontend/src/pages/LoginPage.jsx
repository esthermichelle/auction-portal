import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../api/client.js';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { homePathForRole, useAuth } from '../context/AuthContext.jsx';

function homeForFrom(from, userRole) {
  const home = homePathForRole(userRole);
  if (!from || typeof from !== 'string') return home;
  if (from === '/login' || from === '/register') return home;
  // Do not bounce a freshly logged-in user into another role's area.
  if (from.startsWith('/admin') && userRole !== 'ADMIN') return home;
  if (from.startsWith('/seller') && userRole !== 'SELLER') return home;
  if (from.startsWith('/bidder') && userRole !== 'BIDDER') return home;
  return from;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const notice = location.state?.message ?? '';

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      // Never trim the password; the backend preserves it verbatim.
      const user = await login(email.trim(), password);
      navigate(homeForFrom(location.state?.from, user?.userRole), { replace: true });
    } catch (err) {
      if (err?.status === 429) {
        setError('Too many login attempts. Please wait a moment before trying again.');
      } else if (err?.status === 401) {
        setError(getErrorMessage(err, 'Invalid email or password.'));
      } else if (err?.status === 403) {
        setError(getErrorMessage(err, 'Account is not active. Please contact support.'));
      } else {
        setError(getErrorMessage(err, 'Login failed. Please try again.'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit} noValidate={false}>
        <h1>Log in</h1>
        <ErrorMessage message={error} />
        {notice ? (
          <p className="notice-message" role="status">
            {notice}
          </p>
        ) : null}
        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button type="submit" disabled={submitting} aria-busy={submitting}>
          {submitting ? 'Logging in…' : 'Log in'}
        </button>
        <p>
          No account yet? <Link to="/register">Register</Link>
        </p>
      </form>
    </div>
  );
}
