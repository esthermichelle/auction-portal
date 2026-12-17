import React, { useEffect, useId, useRef, useState } from 'react';
import { ModalFrame } from '../ModalFrame.jsx';
import {
  fetchUserDetails,
  updateAdminUserStatus,
  updateAdminVerification,
} from '../../api/adminDirectory.js';
import { getErrorMessage } from '../../api/client.js';
import { dateText, label } from './sessionDisplay.js';
import { ErrorBlock, Facts, Field, Status } from './adminGovernanceShared.jsx';

export const userName = (user) =>
  user.companyName ||
  [user.fname, user.lname].filter(Boolean).join(' ') ||
  user.username ||
  `User #${user.userId}`;

export function accountTransitions(user) {
  if (user.userRole === 'ADMIN') return [];
  if (user.accountStatus === 'ACTIVE') return ['SUSPENDED', 'BANNED'];
  if (['SUSPENDED', 'BANNED', 'DEFAULTED'].includes(user.accountStatus))
    return ['ACTIVE'];
  return [];
}
function verificationActions(user) {
  if (user.userRole !== 'BIDDER') return [];
  const expiredDealer =
    user.bidderType === 'DEALER' &&
    (!user.taxCardExpiryDate ||
      String(user.taxCardExpiryDate).slice(0, 10) <=
        new Date().toISOString().slice(0, 10));
  if (expiredDealer && user.verificationStatus === 'PENDING') return ['REJECT'];
  return user.verificationStatus === 'PENDING'
    ? ['APPROVE', 'REJECT']
    : user.verificationStatus === 'VERIFIED'
      ? ['REJECT']
      : [];
}
export default function AdminUserDetails({ userId, onClose, onChanged }) {
  const title = useId();
  const [record, setRecord] = useState(null);
  const [readError, setReadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  function reload(message = '') {
    setAction(null);
    setReason('');
    setRecord(null);
    setReadError('');
    setError('');
    setStale(false);
    setNotice(message);
    setRevision((n) => n + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    fetchUserDetails(userId, { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        const user = response?.user ?? response;
        if (String(user?.userId) !== String(userId))
          throw new Error('Unexpected user response.');
        setRecord({ ...user.profile, ...user });
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setReadError(getErrorMessage(err, 'Unable to load user.'));
      });
    return () => controller.abort();
  }, [userId, revision]);
  function select(kind, value) {
    setAction({ kind, value });
    setReason('');
    setError('');
    setNotice('');
  }
  async function submit(event) {
    event.preventDefault();
    if (lock.current || stale || !action) return;
    const clean = reason.trim();
    const needed = action.kind === 'status' || action.value === 'REJECT';
    if (needed && !clean) {
      setError('Enter a reason.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (action.kind === 'status')
        await updateAdminUserStatus(userId, {
          accountStatus: action.value,
          reason: clean,
        });
      else
        await updateAdminVerification(userId, {
          action: action.value,
          ...(clean ? { reason: clean } : {}),
        });
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to update this user.'));
      setStale(
        !err.status || err.status >= 500 || [404, 409].includes(err.status),
      );
      lock.current = false;
      setBusy(false);
      return;
    }
    lock.current = false;
    setBusy(false);
    onChanged();
    reload('User record updated.');
  }
  const user = record;
  return (
    <ModalFrame open labelledBy={title} onClose={onClose} dismissible={!busy}>
      <h2 id={title}>
        {user ? userName(user) : 'User details'} · #{userId}
      </h2>
      {notice && (
        <p className="ag-notice" role="status">
          {notice}
        </p>
      )}
      {readError ? (
        <ErrorBlock error={readError} retry={() => reload()} />
      ) : !user ? (
        <p role="status">Loading user…</p>
      ) : (
        <>
          <Facts
            fields={{
              Email: user.email,
              Username: user.username,
              Role: label(user.userRole),
              Account: <Status value={user.accountStatus} />,
              Created: dateText(user.createdAt),
              ...(user.userRole === 'BIDDER'
                ? {
                    'Bidder type': label(user.bidderType),
                    Verification: <Status value={user.verificationStatus} />,
                    'National ID': user.nationalId,
                    Company: user.companyName,
                    'Commercial register': user.commercialRegisterNo,
                    'Tax register': user.taxRegisterNo,
                    'Tax card expiry':
                      user.taxCardExpiryDate == null
                        ? null
                        : String(user.taxCardExpiryDate).slice(0, 10),
                    'Rejection reason': user.rejectionReason,
                    'Default reason': user.defaultReason,
                  }
                : {
                    Department: user.department,
                    'Employee code': user.employeeCode,
                  }),
            }}
          />
          {user.userRole === 'ADMIN' ? (
            <p className="admin-description">
              Admin accounts cannot be restricted using these controls.
            </p>
          ) : (
            <section className="ag-section">
              <h2>Account status</h2>
              <div className="ag-row-actions">
                {accountTransitions(user).map((value) => (
                  <button
                    type="button"
                    key={value}
                    className={
                      'admin-secondary-button' +
                      (value === 'ACTIVE' ? '' : ' ag-danger')
                    }
                    disabled={busy || stale}
                    onClick={() => select('status', value)}
                  >
                    {value === 'ACTIVE'
                      ? 'Restore active account'
                      : value === 'SUSPENDED'
                        ? 'Suspend account'
                        : 'Ban account'}
                  </button>
                ))}
              </div>
            </section>
          )}
          {user.userRole === 'BIDDER' && (
            <section className="ag-section">
              <h2>Bidder verification</h2>
              <div className="ag-row-actions">
                {verificationActions(user).map((value) => (
                  <button
                    type="button"
                    key={value}
                    className={
                      'admin-secondary-button' +
                      (value === 'REJECT' ? ' ag-danger' : '')
                    }
                    disabled={busy || stale}
                    onClick={() => select('verification', value)}
                  >
                    {value === 'APPROVE' ? 'Approve bidder' : 'Reject bidder'}
                  </button>
                ))}
                {!verificationActions(user).length && (
                  <p className="admin-description">
                    No verification decision available for the current status.
                  </p>
                )}
              </div>
            </section>
          )}
          {action && (
            <form
              className="ag-form ag-section"
              onSubmit={submit}
              aria-busy={busy}
            >
              <h2>
                {action.kind === 'status'
                  ? 'Confirm account change to ' + label(action.value)
                  : 'Confirm ' + action.value.toLowerCase() + ' verification'}
              </h2>
              {(action.kind === 'status' || action.value === 'REJECT') && (
                <Field name="Reason">
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                    rows={3}
                    maxLength={500}
                    disabled={busy || stale}
                  />
                </Field>
              )}
              {error && (
                <ErrorBlock
                  error={
                    error +
                    (stale ? ' Reload details before another attempt.' : '')
                  }
                />
              )}
              <div className="ag-form-actions">
                <button
                  type="button"
                  className="admin-secondary-button"
                  disabled={busy}
                  onClick={
                    stale
                      ? () => {
                          onChanged();
                          reload();
                        }
                      : () => setAction(null)
                  }
                >
                  {stale ? 'Reload details' : 'Cancel change'}
                </button>
                {!stale && (
                  <button type="submit" className="ag-primary" disabled={busy}>
                    {busy ? 'Saving…' : 'Confirm change'}
                  </button>
                )}
              </div>
            </form>
          )}
        </>
      )}
      <div className="ag-form-actions">
        <button
          type="button"
          className="admin-secondary-button"
          disabled={busy}
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </ModalFrame>
  );
}
