import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { LoadingState } from '../components/LoadingState.jsx';
import { getStoredToken } from '../api/client.js';
import { homePathForRole, useAuth } from '../context/AuthContext.jsx';

export function RegisterPage() {
  const { register, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('bidder');
  const [bidderType, setBidderType] = useState('INDIVIDUAL');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        email: email.trim(),
        username: username.trim(),
        password,
        role,
      };
      if (role === 'bidder') {
        payload.bidder_type = bidderType;
      }
      await register(payload);
      if (getStoredToken()) {
        navigate(homePathForRole(user?.role ?? role), { replace: true });
      } else {
        navigate('/login', {
          replace: true,
          state: { message: 'Account created. Please log in.' },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Register</h1>
        <ErrorMessage message={error} />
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
          Username
          <input
            type="text"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label>
          Role
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="bidder">Bidder</option>
            <option value="seller">Seller</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        {role === 'bidder' ? (
          <label>
            Bidder type
            <select value={bidderType} onChange={(e) => setBidderType(e.target.value)}>
              <option value="INDIVIDUAL">Individual</option>
              <option value="DEALER">Dealer</option>
            </select>
          </label>
        ) : null}
        {submitting ? (
          <LoadingState label="Creating account…" />
        ) : (
          <button type="submit">Register</button>
        )}
        <p>
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </div>
  );
}
