import { useEffect, useState } from 'react';
import {
  createSellerSession,
  fromDatetimeLocalValue,
  toDatetimeLocalValue,
  updateSellerSession,
  validateSessionForm,
} from '../../api/seller.js';
import { getErrorMessage } from '../../api/client.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function SessionFormModal({ open, onClose, onSaved, session = null }) {
  const [form, setForm] = useState({ sessionType: 'SINGLE_VEHICLES', startTime: '', endTime: '', depositAmount: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm({
      sessionType: session?.sessionType || 'SINGLE_VEHICLES',
      startTime: toDatetimeLocalValue(session?.startTime),
      endTime: toDatetimeLocalValue(session?.endTime),
      depositAmount: session?.depositAmount ?? '',
    });
    setError('');
  }, [session, open]);

  function update(key, value) {
    setForm((old) => ({ ...old, [key]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    const errors = validateSessionForm(form);
    if (Object.keys(errors).length) {
      setError(Object.values(errors)[0]);
      return;
    }
    setBusy(true);
    setError('');
    const payload = {
      ...form,
      startTime: fromDatetimeLocalValue(form.startTime),
      endTime: fromDatetimeLocalValue(form.endTime),
    };
    try {
      const savedSession = session
        ? await updateSellerSession(session.sessionId, payload)
        : await createSellerSession(payload);
      await onSaved?.(savedSession);
      onClose();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not save this session.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalFrame
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      labelledBy="session-form-title"
    >
      <form onSubmit={submit}>
        <h2 id="session-form-title">{session ? 'Edit draft session' : 'Create draft session'}</h2>
        <label>Session type
          <select value={form.sessionType} onChange={(event) => update('sessionType', event.target.value)}>
            <option value="SINGLE_VEHICLES">Single vehicles</option>
            <option value="BULK_AND_SCRAP">Bulk and scrap</option>
          </select>
        </label>
        <label>Starts
          <input type="datetime-local" required value={form.startTime} onChange={(event) => update('startTime', event.target.value)} />
        </label>
        <label>Ends
          <input type="datetime-local" required value={form.endTime} onChange={(event) => update('endTime', event.target.value)} />
        </label>
        <label>Deposit amount
          <input required inputMode="decimal" value={form.depositAmount} onChange={(event) => update('depositAmount', event.target.value)} />
        </label>
        {error ? <p role="alert" className="seller-error">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn--outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Saving…' : session ? 'Save session' : 'Create session'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
