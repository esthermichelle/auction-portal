import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../api/client.js';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { homePathForRole, useAuth } from '../context/AuthContext.jsx';

const TYPE_SPECIFIC_FIELDS = {
  INDIVIDUAL: ['fname', 'minit', 'lname', 'nationalId'],
  DEALER: ['companyName', 'commercialRegisterNo', 'taxRegisterNo', 'taxCardExpiryDate'],
};

function isFutureDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return false;
  }
  return value > new Date().toISOString().slice(0, 10);
}

/**
 * Validate the registration form against the backend contract
 * (backend/src/modules/auth/auth.schema.js). Passwords are never trimmed.
 * Returns a { field: message } object (empty when valid).
 */
export function validateRegistration(form) {
  const errors = {};
  const email = (form.email ?? '').trim();
  const username = (form.username ?? '').trim();

  if (!email) errors.email = 'Email is required.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email address.';

  if (!username) errors.username = 'Username is required.';
  else if (username.length < 3 || username.length > 50) {
    errors.username = 'Username must be 3–50 characters.';
  }

  // Deliberately no trimming: whitespace in a password is significant.
  const password = form.password ?? '';
  if (password.length < 12 || password.length > 128) {
    errors.password = 'Password must be 12–128 characters.';
  }

  if (form.bidderType === 'INDIVIDUAL') {
    if (!(form.fname ?? '').trim()) errors.fname = 'First name is required.';
    if (!(form.lname ?? '').trim()) errors.lname = 'Last name is required.';
    const nationalId = (form.nationalId ?? '').trim();
    if (!/^\d{14}$/.test(nationalId)) {
      errors.nationalId = 'National ID must be exactly 14 digits.';
    }
  } else if (form.bidderType === 'DEALER') {
    if (!(form.companyName ?? '').trim()) errors.companyName = 'Company name is required.';
    if (!(form.commercialRegisterNo ?? '').trim()) {
      errors.commercialRegisterNo = 'Commercial register number is required.';
    }
    if (!(form.taxRegisterNo ?? '').trim()) {
      errors.taxRegisterNo = 'Tax register number is required.';
    }
    if (!isFutureDateString((form.taxCardExpiryDate ?? '').trim())) {
      errors.taxCardExpiryDate = 'Tax card expiry date must be a valid future date (YYYY-MM-DD).';
    }
  }

  return errors;
}

/** Build the exact payload accepted by the backend discriminated union. */
export function buildRegistrationPayload(form) {
  const common = {
    email: (form.email ?? '').trim(),
    username: (form.username ?? '').trim(),
    // Password is sent verbatim — never trimmed.
    password: form.password ?? '',
  };

  if (form.bidderType === 'DEALER') {
    return {
      ...common,
      bidderType: 'DEALER',
      companyName: (form.companyName ?? '').trim(),
      commercialRegisterNo: (form.commercialRegisterNo ?? '').trim(),
      taxRegisterNo: (form.taxRegisterNo ?? '').trim(),
      taxCardExpiryDate: (form.taxCardExpiryDate ?? '').trim(),
    };
  }

  return {
    ...common,
    bidderType: 'INDIVIDUAL',
    fname: (form.fname ?? '').trim(),
    minit: (form.minit ?? '').trim() || null,
    lname: (form.lname ?? '').trim(),
    nationalId: (form.nationalId ?? '').trim(),
  };
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [bidderType, setBidderType] = useState('INDIVIDUAL');
  const [form, setForm] = useState({
    email: '',
    username: '',
    password: '',
    fname: '',
    minit: '',
    lname: '',
    nationalId: '',
    companyName: '',
    commercialRegisterNo: '',
    taxRegisterNo: '',
    taxCardExpiryDate: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
  }

  function switchType(nextType) {
    if (submitting || nextType === bidderType) return;
    setBidderType(nextType);
    // Preserve common fields; clear errors for the now-irrelevant fields.
    setFieldErrors((prev) => {
      const next = { ...prev };
      for (const field of TYPE_SPECIFIC_FIELDS[bidderType]) delete next[field];
      return next;
    });
    setError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const candidate = { ...form, bidderType };
    const errors = validateRegistration(candidate);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError('Please fix the highlighted fields.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const payload = buildRegistrationPayload(candidate);
      const result = await register(payload);
      const user = result && typeof result === 'object' && 'userRole' in result
        ? result
        : result?.user;
      if (user) {
        // Registration returns an authenticated session ({ user, csrfToken }).
        navigate(homePathForRole(user.userRole), { replace: true });
      } else {
        navigate('/login', {
          replace: true,
          state: { message: 'Account created. Please log in.' },
        });
      }
    } catch (err) {
      if (err?.status === 429) {
        setError('Too many registration attempts. Please wait a moment before trying again.');
      } else if (err?.status === 409) {
        setError(
          getErrorMessage(
            err,
            'Unable to complete registration with the provided details.',
          ),
        );
      } else if (err?.status === 400) {
        setError(getErrorMessage(err, 'Please check the details you entered.'));
      } else {
        setError(getErrorMessage(err, 'Registration failed. Please try again.'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function fieldError(name) {
    const message = fieldErrors[name];
    if (!message) return null;
    return (
      <span className="field-error" id={`${name}-error`} role="alert">
        {message}
      </span>
    );
  }

  function describedBy(name) {
    return fieldErrors[name] ? `${name}-error` : undefined;
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Register</h1>
        <p className="auth-hint">
          Public registration is for bidders only. Other accounts are created
          by portal administrators.
        </p>
        <ErrorMessage message={error} />

        <div className="bidder-type-switcher" role="group" aria-label="Bidder type">
          <button
            type="button"
            aria-pressed={bidderType === 'INDIVIDUAL'}
            className={bidderType === 'INDIVIDUAL' ? 'selected' : ''}
            onClick={() => switchType('INDIVIDUAL')}
            disabled={submitting}
          >
            Individual Bidder
          </button>
          <button
            type="button"
            aria-pressed={bidderType === 'DEALER'}
            className={bidderType === 'DEALER' ? 'selected' : ''}
            onClick={() => switchType('DEALER')}
            disabled={submitting}
          >
            Dealer / Company
          </button>
        </div>

        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            required
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={describedBy('email')}
            value={form.email}
            onChange={(e) => updateField('email', e.target.value)}
          />
          {fieldError('email')}
        </label>
        <label>
          Username
          <input
            type="text"
            autoComplete="username"
            required
            minLength={3}
            maxLength={50}
            aria-invalid={Boolean(fieldErrors.username)}
            aria-describedby={describedBy('username')}
            value={form.username}
            onChange={(e) => updateField('username', e.target.value)}
          />
          {fieldError('username')}
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={describedBy('password')}
            value={form.password}
            onChange={(e) => updateField('password', e.target.value)}
          />
          {fieldError('password')}
        </label>

        {bidderType === 'INDIVIDUAL' ? (
          <>
            <label>
              First name
              <input
                type="text"
                autoComplete="given-name"
                required
                aria-invalid={Boolean(fieldErrors.fname)}
                aria-describedby={describedBy('fname')}
                value={form.fname}
                onChange={(e) => updateField('fname', e.target.value)}
              />
              {fieldError('fname')}
            </label>
            <label>
              Middle initial (optional)
              <input
                type="text"
                aria-invalid={Boolean(fieldErrors.minit)}
                aria-describedby={describedBy('minit')}
                value={form.minit}
                onChange={(e) => updateField('minit', e.target.value)}
              />
              {fieldError('minit')}
            </label>
            <label>
              Last name
              <input
                type="text"
                autoComplete="family-name"
                required
                aria-invalid={Boolean(fieldErrors.lname)}
                aria-describedby={describedBy('lname')}
                value={form.lname}
                onChange={(e) => updateField('lname', e.target.value)}
              />
              {fieldError('lname')}
            </label>
            <label>
              National ID
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                required
                aria-invalid={Boolean(fieldErrors.nationalId)}
                aria-describedby={describedBy('nationalId')}
                value={form.nationalId}
                onChange={(e) => updateField('nationalId', e.target.value)}
              />
              {fieldError('nationalId')}
            </label>
          </>
        ) : (
          <>
            <label>
              Company name
              <input
                type="text"
                autoComplete="organization"
                required
                aria-invalid={Boolean(fieldErrors.companyName)}
                aria-describedby={describedBy('companyName')}
                value={form.companyName}
                onChange={(e) => updateField('companyName', e.target.value)}
              />
              {fieldError('companyName')}
            </label>
            <label>
              Commercial register number
              <input
                type="text"
                required
                aria-invalid={Boolean(fieldErrors.commercialRegisterNo)}
                aria-describedby={describedBy('commercialRegisterNo')}
                value={form.commercialRegisterNo}
                onChange={(e) => updateField('commercialRegisterNo', e.target.value)}
              />
              {fieldError('commercialRegisterNo')}
            </label>
            <label>
              Tax register number
              <input
                type="text"
                required
                aria-invalid={Boolean(fieldErrors.taxRegisterNo)}
                aria-describedby={describedBy('taxRegisterNo')}
                value={form.taxRegisterNo}
                onChange={(e) => updateField('taxRegisterNo', e.target.value)}
              />
              {fieldError('taxRegisterNo')}
            </label>
            <label>
              Tax card expiry date
              <input
                type="date"
                required
                aria-invalid={Boolean(fieldErrors.taxCardExpiryDate)}
                aria-describedby={describedBy('taxCardExpiryDate')}
                value={form.taxCardExpiryDate}
                onChange={(e) => updateField('taxCardExpiryDate', e.target.value)}
              />
              {fieldError('taxCardExpiryDate')}
            </label>
          </>
        )}

        <button type="submit" disabled={submitting} aria-busy={submitting}>
          {submitting ? 'Creating account…' : 'Register'}
        </button>
        <p>
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </div>
  );
}
