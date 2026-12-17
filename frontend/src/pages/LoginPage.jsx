import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../api/client.js';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { EgyptFlagStripe, PortalBrand } from '../components/PortalBrand.jsx';
import { homePathForRole, useAuth } from '../context/AuthContext.jsx';

function isInSection(path, prefix) {
  return (
    path === prefix ||
    path.startsWith(`${prefix}/`) ||
    path.startsWith(`${prefix}?`) ||
    path.startsWith(`${prefix}#`)
  );
}

export function homeForFrom(from, userRole) {
  const home = homePathForRole(userRole);
  if (typeof from !== 'string') return home;
  if (!from.startsWith('/') || from.startsWith('//') || from.includes('\\')) {
    return home;
  }
  if (
    isInSection(from, '/login') ||
    isInSection(from, '/register') ||
    isInSection(from, '/unauthorized')
  ) {
    return home;
  }
  // Do not bounce a freshly logged-in user into another role's area.
  if (isInSection(from, '/admin') && userRole !== 'ADMIN') return home;
  if (isInSection(from, '/seller') && userRole !== 'SELLER') return home;
  if (isInSection(from, '/bidder') && userRole !== 'BIDDER') return home;
  return from;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
    <div className="login-page">
      <aside className="login-page__brand">
        <EgyptFlagStripe />
        <div className="login-page__brand-inner">
          <PortalBrand />
          <p className="login-page__statement">
            Public assets, sold by open auction
          </p>
          <p className="login-page__support">
            Register for sale sessions, place bids, and follow deposits,
            payments and release passes in one workspace
          </p>
          <div className="login-page__register-slip" aria-hidden="true">
            <div className="login-page__register-slip-head">
              <span>Auction register</span>
            </div>
            <div className="login-page__register-row">
              <span className="login-page__register-marker" />
              <span>Session</span>
              <span className="login-page__register-line" />
            </div>
            <div className="login-page__register-row">
              <span className="login-page__register-marker" />
              <span>Lot</span>
              <span className="login-page__register-line" />
            </div>
            <div className="login-page__register-row">
              <span className="login-page__register-marker" />
              <span>Deposit</span>
              <span className="login-page__register-line" />
            </div>
            <div className="login-page__register-row">
              <span className="login-page__register-marker" />
              <span>Release pass</span>
              <span className="login-page__register-line" />
            </div>
          </div>
        </div>
      </aside>

      <main className="login-page__form-side">
        <div className="login-page__form-wrap">
          <form className="login-page__form" onSubmit={handleSubmit}>
            <h1>Log in</h1>
            <p className="login-page__intro">
              Sign in to continue to your workspace
            </p>

            <ErrorMessage message={error} />

            {notice ? (
              <p className="notice-message" role="status">
                {notice}
              </p>
            ) : null}

            <div className="login-page__field">
              <label htmlFor="login-email">Email</label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                disabled={submitting}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="login-page__field">
              <label htmlFor="login-password">Password</label>
              <div className="login-page__password-wrap">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  disabled={submitting}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="login-page__password-toggle"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  disabled={submitting}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="login-page__submit"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting ? 'Logging in…' : 'Log in'}
            </button>

            <p className="login-page__register-link">
              No account yet? <Link to="/register">Register</Link>
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
