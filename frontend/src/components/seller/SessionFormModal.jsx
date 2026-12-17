import { useEffect, useState } from 'react';
import { createSellerSession, updateSellerSession, validateSessionForm } from '../../api/seller.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function SessionFormModal({ open, onClose, onSaved, session = null }) {
  const [form, setForm] = useState({ sessionType: 'SINGLE_VEHICLES', startTime: '', endTime: '', depositAmount: '' });
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { setForm({ sessionType: session?.sessionType || 'SINGLE_VEHICLES', startTime: localValue(session?.startTime), endTime: localValue(session?.endTime), depositAmount: session?.depositAmount ?? '' }); setError(''); }, [session, open]);
  const update = (key, value) => setForm((old) => ({ ...old, [key]: value }));
  const submit = async (e) => { e.preventDefault(); const errors = validateSessionForm(form); if (Object.keys(errors).length) { setError(Object.values(errors)[0]); return; } setBusy(true); setError(''); const payload = { ...form, startTime: new Date(form.startTime).toISOString(), endTime: new Date(form.endTime).toISOString() }; try { if (session) await updateSellerSession(session.sessionId, payload); else await createSellerSession(payload); onSaved?.(); onClose(); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  return <ModalFrame open={open} onClose={onClose} labelledBy="session-form-title"><form onSubmit={submit}><h2 id="session-form-title">{session ? 'Edit draft session' : 'Create draft session'}</h2>
    <label>Session type<select value={form.sessionType} onChange={(e) => update('sessionType', e.target.value)}><option value="SINGLE_VEHICLES">Single vehicles</option><option value="BULK_AND_SCRAP">Bulk and scrap</option></select></label>
    <label>Starts<input type="datetime-local" required value={form.startTime} onChange={(e) => update('startTime', e.target.value)} /></label><label>Ends<input type="datetime-local" required value={form.endTime} onChange={(e) => update('endTime', e.target.value)} /></label><label>Deposit amount<input required inputMode="decimal" value={form.depositAmount} onChange={(e) => update('depositAmount', e.target.value)} /></label>
    {error && <p role="alert" className="seller-error">{error}</p>}<div className="modal-actions"><button type="button" className="btn btn--outline" onClick={onClose}>Cancel</button><button className="btn btn--primary" disabled={busy}>{busy ? 'Saving…' : session ? 'Save session' : 'Create session'}</button></div>
  </form></ModalFrame>;
}
function localValue(raw) { if (!raw) return ''; const date = new Date(raw); if (Number.isNaN(date.getTime())) return ''; const pad = (v) => String(v).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`; }
