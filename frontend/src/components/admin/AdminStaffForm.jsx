import React, { useId, useRef, useState } from 'react';
import { ModalFrame } from '../ModalFrame.jsx';
import { createStaffUser } from '../../api/adminDirectory.js';
import { getErrorMessage } from '../../api/client.js';
import { ErrorBlock, Field } from './adminGovernanceShared.jsx';

const initial = {
  email: '',
  username: '',
  password: '',
  fname: '',
  minit: '',
  lname: '',
  nationalId: '',
  department: '',
  employeeCode: '',
};
export default function AdminStaffForm({ role, onClose, onSaved }) {
  const heading = useId();
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  function field(key, name, props = {}) {
    return (
      <Field name={name}>
        <input
          {...props}
          value={values[key]}
          disabled={busy || stale}
          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
        />
      </Field>
    );
  }
  async function save(event) {
    event.preventDefault();
    if (lock.current || stale) return;
    const { employeeCode, ...other } = values;
    const payload = Object.fromEntries(
      Object.entries(other).map(([key, value]) => [
        key,
        key === 'password' ? value : value.trim(),
      ]),
    );
    payload.minit = payload.minit || null;
    if (role === 'SELLER') payload.employeeCode = employeeCode.trim();
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await createStaffUser(role, payload);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to create staff account.'));
      setStale(!err.status || err.status >= 500);
      lock.current = false;
      setBusy(false);
      return;
    }
    setValues(initial);
    onSaved(
      role === 'ADMIN' ? 'Admin account created.' : 'Seller account created.',
    );
  }
  return (
    <ModalFrame open labelledBy={heading} onClose={onClose} dismissible={!busy}>
      <h2 id={heading}>
        Create {role === 'ADMIN' ? 'admin' : 'seller'} account
      </h2>
      <form className="ag-form" onSubmit={save} aria-busy={busy}>
        <div className="ag-form-grid">
          {field('fname', 'First name', { required: true })}
          {field('lname', 'Last name', { required: true })}
          {field('minit', 'Middle initial (optional)', { maxLength: 1 })}
          {field('nationalId', 'National ID', {
            required: true,
            inputMode: 'numeric',
            pattern: '[0-9]{14}',
            maxLength: 14,
          })}
          {field('department', 'Department', {
            required: true,
            maxLength: 150,
          })}
          {role === 'SELLER' &&
            field('employeeCode', 'Employee code', { required: true })}
          {field('email', 'Email', {
            type: 'email',
            required: true,
            autoComplete: 'off',
          })}
          {field('username', 'Username', {
            required: true,
            autoComplete: 'off',
          })}
        </div>
        {field('password', 'Initial password', {
          type: 'password',
          minLength: 12,
          maxLength: 128,
          required: true,
          autoComplete: 'new-password',
        })}
        <p className="admin-description">
          Use a unique password of at least 12 characters. Share it securely
          with the account holder.
        </p>
        {error && (
          <ErrorBlock
            error={
              error +
              (stale
                ? ' Check the user directory before attempting to create this account again.'
                : '')
            }
          />
        )}
        <div className="ag-form-actions">
          <button
            type="button"
            className="admin-secondary-button"
            disabled={busy}
            onClick={stale ? () => onSaved('') : onClose}
          >
            {stale ? 'Reload users' : 'Cancel'}
          </button>
          {!stale && (
            <button type="submit" className="ag-primary" disabled={busy}>
              {busy ? 'Creating…' : 'Create account'}
            </button>
          )}
        </div>
      </form>
    </ModalFrame>
  );
}
