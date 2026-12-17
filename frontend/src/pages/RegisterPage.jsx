import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { EgyptFlagStripe, PortalBrand } from '../components/PortalBrand.jsx';
import { getErrorMessage } from '../api/client.js';
import { homePathForRole, useAuth } from '../context/AuthContext.jsx';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NATIONAL_ID_PATTERN = /^\d{14}$/;

const TYPE_SPECIFIC_FIELDS = {
  INDIVIDUAL: ['fname', 'minit', 'lname', 'nationalId'],
  DEALER: ['companyName', 'commercialRegisterNo', 'taxRegisterNo', 'taxCardExpiryDate'],
};

const BIDDER_TABS = [
  { value: 'INDIVIDUAL', label: 'Individual Bidder', tabId: 'register-tab-individual' },
  { value: 'DEALER', label: 'Dealer / Company', tabId: 'register-tab-dealer' },
];

// One tabpanel hosts both field sets, so every tab's aria-controls points at
// an element that is always in the DOM (no dangling references).
const BIDDER_PANEL_ID = 'register-bidder-panel';

const KNOWN_FIELDS = new Set([
  'email',
  'username',
  'password',
  'fname',
  'minit',
  'lname',
  'nationalId',
  'companyName',
  'commercialRegisterNo',
  'taxRegisterNo',
  'taxCardExpiryDate',
]);

const REGISTER_SLIP_ROWS = ['Session', 'Lot', 'Deposit', 'Release pass'];

function getTodayUtcDateString() {
  return new Date().toISOString().slice(0, 10);
}

function getTomorrowUtcDateString() {
  const now = new Date();
  const tomorrow = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  return tomorrow.toISOString().slice(0, 10);
}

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
  return value > getTodayUtcDateString();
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
  else if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    errors.email = 'Enter a valid email address.';
  }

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
    const fname = (form.fname ?? '').trim();
    if (!fname) errors.fname = 'First name is required.';
    else if (fname.length > 100) errors.fname = 'First name must be 100 characters or fewer.';

    const minit = (form.minit ?? '').trim();
    if (minit.length > 10) errors.minit = 'Middle initial must be 10 characters or fewer.';

    const lname = (form.lname ?? '').trim();
    if (!lname) errors.lname = 'Last name is required.';
    else if (lname.length > 100) errors.lname = 'Last name must be 100 characters or fewer.';

    const nationalId = (form.nationalId ?? '').trim();
    if (!NATIONAL_ID_PATTERN.test(nationalId)) {
      errors.nationalId = 'National ID must be exactly 14 digits.';
    }
  } else if (form.bidderType === 'DEALER') {
    const companyName = (form.companyName ?? '').trim();
    if (!companyName) errors.companyName = 'Company name is required.';
    else if (companyName.length > 200) {
      errors.companyName = 'Company name must be 200 characters or fewer.';
    }

    const commercialRegisterNo = (form.commercialRegisterNo ?? '').trim();
    if (!commercialRegisterNo) errors.commercialRegisterNo = 'Commercial register number is required.';
    else if (commercialRegisterNo.length > 50) {
      errors.commercialRegisterNo = 'Commercial register number must be 50 characters or fewer.';
    }

    const taxRegisterNo = (form.taxRegisterNo ?? '').trim();
    if (!taxRegisterNo) errors.taxRegisterNo = 'Tax register number is required.';
    else if (taxRegisterNo.length > 50) {
      errors.taxRegisterNo = 'Tax register number must be 50 characters or fewer.';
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
    // The email input lowercases as it is typed, so values coming from the
    // form are already normalized; the builder only trims. The backend
    // normalizes again (auth.schema.js emailField).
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

/**
 * Banner text for a failed registration. Field-level `details` are rendered
 * under their inputs instead, so only unmapped messages are appended here.
 */
function buildErrorMessage(err, unmappedMessages) {
  if (err?.status === 429) {
    return 'Too many registration attempts. Please wait a moment before trying again.';
  }

  let fallback = 'Registration failed. Please try again.';
  if (err?.status === 409) {
    fallback = 'Unable to complete registration with the provided details.';
  } else if (err?.status === 400) {
    fallback = 'Please check the details you entered.';
  }

  const base = getErrorMessage(err, fallback);
  return unmappedMessages.length > 0
    ? `${base}: ${unmappedMessages.join(' ')}`
    : base;
}

function isRtlElement(element) {
  if (typeof window === 'undefined' || !element) return false;
  try {
    return window.getComputedStyle(element).direction === 'rtl';
  } catch {
    return false;
  }
}

/** One labelled input with its hint and field-level error wired to the input. */
function Field({ id, label, error, hint, ...inputProps }) {
  const describedBy = [
    hint ? `${id}-hint` : null,
    error ? `${id}-error` : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="login-page__field">
      <label htmlFor={id}>{label}</label>

      <input
        id={id}
        {...inputProps}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy || undefined}
      />

      {hint ? (
        <p className="login-page__hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}

      {error ? (
        <p className="login-page__field-error" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const formRef = useRef(null);
  const tabRefs = useRef([]);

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
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [focusErrorTick, setFocusErrorTick] = useState(0);

  const minExpiryDate = getTomorrowUtcDateString();

  const activeTab =
    BIDDER_TABS.find((tab) => tab.value === bidderType) ?? BIDDER_TABS[0];

  // Move focus to the first invalid field after a failed submit.
  useEffect(() => {
    if (focusErrorTick === 0) return;
    formRef.current?.querySelector('[aria-invalid="true"]')?.focus();
  }, [focusErrorTick]);

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));

    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const nextErrors = { ...prev };
        delete nextErrors[name];
        return nextErrors;
      });
    }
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

  function handleTabKeyDown(event, index) {
    // Arrow direction follows the writing direction of the tablist.
    const rtl = isRtlElement(event.currentTarget);
    const forwardKey = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backwardKey = rtl ? 'ArrowRight' : 'ArrowLeft';

    let nextIndex = -1;
    if (event.key === forwardKey) {
      nextIndex = (index + 1) % BIDDER_TABS.length;
    } else if (event.key === backwardKey) {
      nextIndex = (index - 1 + BIDDER_TABS.length) % BIDDER_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = BIDDER_TABS.length - 1;
    }

    if (nextIndex === -1) return;

    event.preventDefault();
    switchType(BIDDER_TABS[nextIndex].value);
    tabRefs.current[nextIndex]?.focus();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    // Duplicate-submit guard: a second submit while one is in flight is a no-op.
    if (submitting) return;

    setError('');
    const candidate = { ...form, bidderType };
    const errors = validateRegistration(candidate);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError('Please fix the highlighted fields.');
      setFocusErrorTick((tick) => tick + 1);
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildRegistrationPayload(candidate);
      const result = await register(payload);
      const user =
        result && typeof result === 'object' && 'userRole' in result
          ? result
          : result?.user;

      if (user) {
        // Registration establishes an authenticated session server-side
        // (see AuthContext.register) — go straight to the role home.
        navigate(homePathForRole(user.userRole), { replace: true });
      } else {
        // No session in the response: fall back to the login confirmation.
        navigate('/login', {
          replace: true,
          state: { message: 'Account created. Please log in.' },
        });
      }
    } catch (err) {
      const details = Array.isArray(err?.details) ? err.details : [];
      const mapped = {};
      const unmappedMessages = [];

      for (const detail of details) {
        if (!detail || typeof detail !== 'object') {
          continue;
        }
        const path = Array.isArray(detail.path) ? detail.path[0] : detail.path;
        if (typeof path === 'string' && KNOWN_FIELDS.has(path)) {
          if (!mapped[path] && detail.message) mapped[path] = detail.message;
        } else if (detail.message) {
          unmappedMessages.push(detail.message);
        }
      }

      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        setFocusErrorTick((tick) => tick + 1);
      }

      setError(buildErrorMessage(err, unmappedMessages));
    } finally {
      setSubmitting(false);
    }
  }

  const isIndividual = bidderType === 'INDIVIDUAL';

  return (
    <div className="login-page login-page--register">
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

            {REGISTER_SLIP_ROWS.map((item) => (
              <div className="login-page__register-row" key={item}>
                <span className="login-page__register-marker" />
                <span>{item}</span>
                <span className="login-page__register-line" />
              </div>
            ))}
          </div>
        </div>
      </aside>

      <main className="login-page__form-side">
        <div className="login-page__form-wrap login-page__form-wrap--register">
          <form
            ref={formRef}
            className="login-page__form login-page__form--register"
            onSubmit={handleSubmit}
            noValidate
            aria-busy={submitting}
          >
            <h1>Register</h1>

            <p className="login-page__intro">
              Public registration is for bidders only. Other accounts are
              created by portal administrators.
            </p>

            <div
              className="login-page__tabs"
              role="tablist"
              aria-label="Bidder account type"
            >
              {BIDDER_TABS.map((tab, index) => {
                const selected = bidderType === tab.value;
                return (
                  <button
                    key={tab.value}
                    ref={(node) => {
                      tabRefs.current[index] = node;
                    }}
                    id={tab.tabId}
                    type="button"
                    role="tab"
                    className={`login-page__tab ${selected ? 'is-active' : ''}`}
                    aria-selected={selected}
                    aria-controls={BIDDER_PANEL_ID}
                    tabIndex={selected ? 0 : -1}
                    disabled={submitting}
                    onClick={() => switchType(tab.value)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <ErrorMessage message={error} />

            <div className="login-page__row">
              <Field
                id="register-email"
                label="Email"
                error={fieldErrors.email}
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                disabled={submitting}
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                onBlur={() =>
                  setForm((prev) => ({
                    ...prev,
                    email: prev.email.trim().toLowerCase(),
                  }))
                }
              />

              <Field
                id="register-username"
                label="Username"
                error={fieldErrors.username}
                type="text"
                autoComplete="username"
                minLength={3}
                maxLength={50}
                required
                disabled={submitting}
                value={form.username}
                onChange={(e) => updateField('username', e.target.value)}
              />
            </div>

            <div className="login-page__field">
              <label htmlFor="register-password">Password</label>

              <div className="login-page__password-wrap">
                <input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  maxLength={128}
                  required
                  disabled={submitting}
                  value={form.password}
                  onChange={(e) => updateField('password', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password
                      ? 'register-password-hint register-password-error'
                      : 'register-password-hint'
                  }
                />

                <button
                  type="button"
                  className="login-page__password-toggle"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((value) => !value)}
                  disabled={submitting}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>

              <p className="login-page__hint" id="register-password-hint">
                12–128 characters. Whitespace is preserved.
              </p>

              {fieldErrors.password ? (
                <p
                  className="login-page__field-error"
                  id="register-password-error"
                >
                  {fieldErrors.password}
                </p>
              ) : null}
            </div>

            <div
              id={BIDDER_PANEL_ID}
              className="login-page__tabpanel"
              role="tabpanel"
              aria-labelledby={activeTab.tabId}
            >
              {isIndividual ? (
                <>
                  <div className="login-page__row">
                    <Field
                      id="register-fname"
                      label="First name"
                      error={fieldErrors.fname}
                      type="text"
                      autoComplete="given-name"
                      maxLength={100}
                      required
                      disabled={submitting}
                      value={form.fname}
                      onChange={(e) => updateField('fname', e.target.value)}
                    />

                    <Field
                      id="register-lname"
                      label="Last name"
                      error={fieldErrors.lname}
                      type="text"
                      autoComplete="family-name"
                      maxLength={100}
                      required
                      disabled={submitting}
                      value={form.lname}
                      onChange={(e) => updateField('lname', e.target.value)}
                    />
                  </div>

                  <div className="login-page__row login-page__row--id">
                    <Field
                      id="register-minit"
                      label="Middle initial (optional)"
                      error={fieldErrors.minit}
                      type="text"
                      autoComplete="additional-name"
                      maxLength={10}
                      disabled={submitting}
                      value={form.minit}
                      onChange={(e) => updateField('minit', e.target.value)}
                    />

                    <Field
                      id="register-national-id"
                      label="National ID"
                      error={fieldErrors.nationalId}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      required
                      disabled={submitting}
                      value={form.nationalId}
                      onChange={(e) =>
                        updateField(
                          'nationalId',
                          e.target.value.replace(/\D/g, '').slice(0, 14),
                        )
                      }
                    />
                  </div>
                </>
              ) : (
                <>
                  <Field
                    id="register-company-name"
                    label="Company name"
                    error={fieldErrors.companyName}
                    type="text"
                    autoComplete="organization"
                    maxLength={200}
                    required
                    disabled={submitting}
                    value={form.companyName}
                    onChange={(e) => updateField('companyName', e.target.value)}
                  />

                  <div className="login-page__row">
                    <Field
                      id="register-commercial-reg"
                      label="Commercial register no."
                      error={fieldErrors.commercialRegisterNo}
                      type="text"
                      maxLength={50}
                      required
                      disabled={submitting}
                      value={form.commercialRegisterNo}
                      onChange={(e) =>
                        updateField('commercialRegisterNo', e.target.value)
                      }
                    />

                    <Field
                      id="register-tax-reg"
                      label="Tax register no."
                      error={fieldErrors.taxRegisterNo}
                      type="text"
                      maxLength={50}
                      required
                      disabled={submitting}
                      value={form.taxRegisterNo}
                      onChange={(e) => updateField('taxRegisterNo', e.target.value)}
                    />
                  </div>

                  <Field
                    id="register-tax-expiry"
                    label="Tax card expiry date"
                    hint="Must be a future date (UTC). Near midnight in Cairo, use tomorrow's UTC date if needed."
                    error={fieldErrors.taxCardExpiryDate}
                    type="date"
                    min={minExpiryDate}
                    required
                    disabled={submitting}
                    value={form.taxCardExpiryDate}
                    onChange={(e) => updateField('taxCardExpiryDate', e.target.value)}
                  />
                </>
              )}
            </div>

            <button
              type="submit"
              className="login-page__submit"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting ? 'Registering…' : 'Register'}
            </button>

            <p className="login-page__register-link">
              Already have an account? <Link to="/login">Log in</Link>
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
