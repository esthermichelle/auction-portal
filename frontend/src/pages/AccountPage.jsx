import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  changeMyPassword,
  isFutureUtcCalendarDate,
  logoutAllSessions,
  resubmitBidderVerification,
  validatePasswordChange,
} from '../api/account.js';
import { getErrorMessage } from '../api/client.js';
import { useAuth, isDealerTaxCardExpired } from '../context/AuthContext.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';

const EMPTY_FORM = {
  fname: '',
  minit: '',
  lname: '',
  nationalId: '',
  companyName: '',
  commercialRegisterNo: '',
  taxRegisterNo: '',
  taxCardExpiryDate: '',
};

function displayName(profile) {
  return [profile?.fname, profile?.minit, profile?.lname].filter(Boolean).join(' ');
}

export function AccountPage() {
  const {
    user,
    extendedProfile,
    ensureProfile,
    refreshProfile,
    refreshSession,
    clearLocalSession,
  } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY_FORM);
  const [verificationError, setVerificationError] = useState('');
  const [verificationSubmitting, setVerificationSubmitting] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const [confirmingLogoutAll, setConfirmingLogoutAll] = useState(false);
  const [logoutAllSubmitting, setLogoutAllSubmitting] = useState(false);
  const [logoutAllError, setLogoutAllError] = useState('');

  const extended = extendedProfile?.userId === user?.userId ? extendedProfile : null;
  const profile = {
    ...(extended?.data ?? {}),
    ...user,
    userRole: user?.userRole,
  };

  useEffect(() => {
    void ensureProfile();
  }, [ensureProfile, user?.userId]);

  useEffect(() => {
    setForm({
      fname: profile.fname ?? '',
      minit: profile.minit ?? '',
      lname: profile.lname ?? '',
      nationalId: profile.nationalId ?? '',
      companyName: profile.companyName ?? '',
      commercialRegisterNo: profile.commercialRegisterNo ?? '',
      taxRegisterNo: profile.taxRegisterNo ?? '',
      taxCardExpiryDate: profile.taxCardExpiryDate ?? '',
    });
  }, [extended?.data, user?.userId]);

  const expiredVerifiedDealer = profile.verificationStatus === 'VERIFIED' &&
    profile.bidderType === 'DEALER' &&
    isDealerTaxCardExpired(profile);
  const canResubmit = profile.userRole === 'BIDDER' &&
    profile.accountStatus === 'ACTIVE' &&
    (profile.verificationStatus !== 'VERIFIED' || expiredVerifiedDealer);

  const verificationStatusMessage = useMemo(() => {
    if (profile.userRole !== 'BIDDER') return '';
    if (profile.accountStatus !== 'ACTIVE') {
      return 'Verification details can be submitted only while the account is ACTIVE.';
    }
    if (profile.verificationStatus === 'VERIFIED' && !expiredVerifiedDealer) {
      return 'Your verification is already VERIFIED. Verified documents cannot be edited.';
    }
    if (expiredVerifiedDealer) {
      return 'Your Dealer tax card has expired. Submit updated details for review.';
    }
    return 'Submit your updated documents for review. Your bidder subtype is fixed.';
  }, [expiredVerifiedDealer, profile.accountStatus, profile.userRole, profile.verificationStatus]);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
    setVerificationError('');
    setVerificationNotice('');
  }

  async function handleVerificationSubmit(event) {
    event.preventDefault();
    setVerificationError('');
    setVerificationNotice('');
    if (!canResubmit) return;

    const payload = profile.bidderType === 'INDIVIDUAL'
      ? {
          bidderType: 'INDIVIDUAL',
          fname: form.fname,
          minit: form.minit,
          lname: form.lname,
          nationalId: form.nationalId,
        }
      : {
          bidderType: 'DEALER',
          companyName: form.companyName,
          commercialRegisterNo: form.commercialRegisterNo,
          taxRegisterNo: form.taxRegisterNo,
          taxCardExpiryDate: form.taxCardExpiryDate,
        };

    if (
      profile.bidderType === 'DEALER' &&
      !isFutureUtcCalendarDate(form.taxCardExpiryDate)
    ) {
      setVerificationError('Tax card expiry date must be a real future UTC date in YYYY-MM-DD format.');
      return;
    }

    setVerificationSubmitting(true);
    try {
      await resubmitBidderVerification(payload);
      await refreshProfile();
      await refreshSession();
      setVerificationNotice('Verification details submitted. Your status is now pending review.');
    } catch (caughtError) {
      setVerificationError(getErrorMessage(caughtError, 'Could not submit verification details.'));
    } finally {
      setVerificationSubmitting(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setPasswordError('');
    setPasswordNotice('');
    if (profile.accountStatus === 'DEFAULTED') return;
    const validation = validatePasswordChange(currentPassword, newPassword);
    if (validation) {
      setPasswordError(validation);
      return;
    }

    setPasswordSubmitting(true);
    try {
      const result = await changeMyPassword({ currentPassword, newPassword });
      await refreshSession();
      setCurrentPassword('');
      setNewPassword('');
      setPasswordNotice(result?.message ?? 'Password updated.');
    } catch (caughtError) {
      setPasswordError(getErrorMessage(caughtError, 'Could not change your password.'));
    } finally {
      setPasswordSubmitting(false);
    }
  }

  async function handleLogoutAll() {
    setConfirmingLogoutAll(false);
    setLogoutAllSubmitting(true);
    setLogoutAllError('');
    try {
      await logoutAllSessions();
      clearLocalSession();
      navigate('/login', { replace: true });
    } catch (caughtError) {
      setLogoutAllError(getErrorMessage(caughtError, 'Could not log out other sessions.'));
      setLogoutAllSubmitting(false);
    }
  }

  return (
    <section className="portal-page account-page" aria-labelledby="account-title">
      <header className="page-header">
        <div>
          <p className="eyebrow">Account settings</p>
          <h1 id="account-title">Account</h1>
        </div>
      </header>

      <section className="empty-card" aria-labelledby="profile-heading">
        <h2 id="profile-heading">Profile</h2>
        {extended?.loading && !extended.data ? <p role="status">Loading account profile…</p> : null}
        {extended?.error ? <p className="alert alert--error" role="alert">{extended.error}</p> : null}
        <dl className="detail-grid">
          <div><dt>Email</dt><dd>{profile.email ?? '—'}</dd></div>
          <div><dt>Username</dt><dd>{profile.username ?? '—'}</dd></div>
          <div><dt>Role</dt><dd>{profile.userRole ?? '—'}</dd></div>
          <div><dt>Account status</dt><dd>{profile.accountStatus ?? '—'}</dd></div>
          {profile.userRole === 'BIDDER' ? (
            <>
              <div><dt>Bidder type</dt><dd>{profile.bidderType ?? '—'}</dd></div>
              <div><dt>Verification status</dt><dd>{profile.verificationStatus ?? '—'}</dd></div>
              {profile.bidderType === 'INDIVIDUAL' ? <div><dt>Name</dt><dd>{displayName(profile) || '—'}</dd></div> : null}
              {profile.bidderType === 'DEALER' ? <div><dt>Company</dt><dd>{profile.companyName ?? '—'}</dd></div> : null}
            </>
          ) : (
            <div><dt>Name</dt><dd>{displayName(profile) || profile.companyName || '—'}</dd></div>
          )}
        </dl>
        {profile.accountStatus === 'DEFAULTED' ? (
          <p className="status-banner warning" role="status">
            {profile.defaultReason
              ? `Your account is in read-only mode. Reason: ${profile.defaultReason}`
              : extended?.loading
                ? 'Your account is in read-only mode. Loading the default reason…'
                : extended?.error
                  ? `Your account is in read-only mode. ${extended.error}`
                  : 'Your account is in read-only mode.'}
          </p>
        ) : null}
        {profile.userRole === 'BIDDER' && profile.verificationStatus === 'REJECTED' ? (
          <p className="status-banner warning" role="status">
            {profile.rejectionReason
              ? `Verification rejection reason: ${profile.rejectionReason}`
              : extended?.loading
                ? 'Loading the verification rejection reason…'
                : extended?.error
                  ? extended.error
                  : 'Your verification was rejected.'}
          </p>
        ) : null}
      </section>

      {profile.userRole === 'BIDDER' ? (
        <section className="empty-card" aria-labelledby="verification-heading">
          <h2 id="verification-heading">Bidder verification</h2>
          <p>{verificationStatusMessage}</p>
          <p>Bidder subtype: <strong>{profile.bidderType}</strong> (fixed for this account)</p>
          {canResubmit ? (
            <form onSubmit={handleVerificationSubmit}>
              {profile.bidderType === 'INDIVIDUAL' ? (
                <div className="form-grid">
                  <label>First name<input name="fname" value={form.fname} onChange={updateField} required maxLength="100" /></label>
                  <label>Middle initial<input name="minit" value={form.minit} onChange={updateField} maxLength="10" /></label>
                  <label>Last name<input name="lname" value={form.lname} onChange={updateField} required maxLength="100" /></label>
                  <label>National ID<input name="nationalId" value={form.nationalId} onChange={updateField} required pattern="[0-9]{14}" maxLength="14" /></label>
                </div>
              ) : (
                <div className="form-grid">
                  <label>Company name<input name="companyName" value={form.companyName} onChange={updateField} required maxLength="200" /></label>
                  <label>Commercial register number<input name="commercialRegisterNo" value={form.commercialRegisterNo} onChange={updateField} required maxLength="50" /></label>
                  <label>Tax register number<input name="taxRegisterNo" value={form.taxRegisterNo} onChange={updateField} required maxLength="50" /></label>
                  <label>Tax card expiry date<input name="taxCardExpiryDate" type="date" value={form.taxCardExpiryDate} onChange={updateField} required /></label>
                </div>
              )}
              {verificationError ? <p className="alert alert--error" role="alert">{verificationError}</p> : null}
              {verificationNotice ? <p className="alert alert--success" role="status">{verificationNotice}</p> : null}
              <button type="submit" className="btn btn--primary" disabled={verificationSubmitting}>
                {verificationSubmitting ? 'Submitting…' : 'Submit verification details'}
              </button>
            </form>
          ) : null}
        </section>
      ) : null}

      <section className="empty-card" aria-labelledby="password-heading">
        <h2 id="password-heading">Change password</h2>
        {profile.accountStatus === 'DEFAULTED' ? (
          <p>Password changes are disabled while this account is DEFAULTED. Resolve the account status first.</p>
        ) : (
          <form onSubmit={handlePasswordSubmit}>
            <label>Current password<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required maxLength="128" /></label>
            <label>New password<input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required minLength="12" maxLength="128" /></label>
            <p className="table-sub">Use 12 to 128 characters. Leading and trailing spaces are preserved.</p>
            {passwordError ? <p className="alert alert--error" role="alert">{passwordError}</p> : null}
            {passwordNotice ? <p className="alert alert--success" role="status">{passwordNotice}</p> : null}
            <button type="submit" className="btn btn--primary" disabled={passwordSubmitting}>
              {passwordSubmitting ? 'Changing password…' : 'Change password'}
            </button>
          </form>
        )}
      </section>

      <section className="empty-card" aria-labelledby="sessions-heading">
        <h2 id="sessions-heading">Security</h2>
        <p>Log out every active session on your account. You will need to sign in again.</p>
        {logoutAllError ? <p className="alert alert--error" role="alert">{logoutAllError}</p> : null}
        <button
          type="button"
          className="btn btn--outline"
          disabled={logoutAllSubmitting}
          onClick={() => setConfirmingLogoutAll(true)}
        >
          {logoutAllSubmitting ? 'Logging out…' : 'Log out all sessions'}
        </button>
      </section>

      <ConfirmDialog
        open={confirmingLogoutAll}
        title="Log out all sessions?"
        message="This will end every active session, including this one. You will need to log in again."
        confirmLabel="Log out all sessions"
        onConfirm={handleLogoutAll}
        onCancel={() => setConfirmingLogoutAll(false)}
      />
    </section>
  );
}
