import { useEffect, useState } from 'react';
import {
  createGovernmentBody,
  createStorageSite,
  deleteGovernmentBody,
  deleteStorageSite,
  fetchGovernmentBodies,
  fetchStorageSites,
  updateGovernmentBody,
  updateStorageSite,
} from '../api/admin.js';
import { getErrorMessage } from '../api/client.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { PaginationControls } from '../components/bidder/PaginationControls.jsx';

const EMPTY_FORM = { name: '', location: '', contactInformation: '' };

export function AdminReferenceDataPage() {
  const [section, setSection] = useState('sites');
  const [page, setPage] = useState(1);
  const [records, setRecords] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const isSites = section === 'sites';

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    const fetchPage = isSites ? fetchStorageSites : fetchGovernmentBodies;
    fetchPage({ page, limit: 20, signal: controller.signal })
      .then((result) => {
        if (!active) return;
        setRecords(result.data);
        setPagination(result.pagination);
      })
      .catch((caughtError) => {
        if (active && caughtError?.name !== 'AbortError') {
          setError(getErrorMessage(caughtError, 'Could not load reference data.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [isSites, page]);

  function resetForm() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError('');
  }

  function switchSection(nextSection) {
    if (nextSection === section) return;
    setRecords([]);
    setPagination(null);
    setDeleteTarget(null);
    setSection(nextSection);
    setPage(1);
    resetForm();
  }

  function editRecord(record) {
    setEditing(record);
    setError('');
    setForm(isSites
      ? { name: record.yardName ?? '', location: record.location ?? '', contactInformation: '' }
      : { name: record.bodyName ?? '', location: '', contactInformation: record.contactInformation ?? '' });
  }

  async function reloadPage() {
    const result = isSites
      ? await fetchStorageSites({ page, limit: 20 })
      : await fetchGovernmentBodies({ page, limit: 20 });
    setRecords(result.data);
    setPagination(result.pagination);
  }

  async function submitForm(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (isSites) {
        const payload = { yardName: form.name, location: form.location };
        if (editing) await updateStorageSite(editing.yardId, payload);
        else await createStorageSite(payload);
      } else {
        const payload = { bodyName: form.name, contactInformation: form.contactInformation };
        if (editing) await updateGovernmentBody(editing.bodyId, payload);
        else await createGovernmentBody(payload);
      }
      resetForm();
      await reloadPage();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not save reference data.'));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    setError('');
    try {
      if (isSites) await deleteStorageSite(deleteTarget.yardId);
      else await deleteGovernmentBody(deleteTarget.bodyId);
      setDeleteTarget(null);
      await reloadPage();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not delete this record.'));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="portal-page admin-reference" aria-labelledby="reference-heading">
      <header className="page-header">
        <div><p className="eyebrow">Admin workspace</p><h1 id="reference-heading">Reference Data</h1></div>
      </header>
      <div className="admin-workspace-nav" role="tablist" aria-label="Reference data types">
        <button type="button" role="tab" disabled={saving || deleting} aria-selected={isSites} onClick={() => switchSection('sites')}>Storage Sites</button>
        <button type="button" role="tab" disabled={saving || deleting} aria-selected={!isSites} onClick={() => switchSection('bodies')}>Government Bodies</button>
      </div>
      <section className="admin-reference-panel">
        <div className="admin-reference-heading">
          <h2>{isSites ? 'Storage Sites' : 'Government Bodies'}</h2>
          <button type="button" className="btn btn--primary" onClick={resetForm}>New record</button>
        </div>
        {error ? <p className="alert alert--error" role="alert">{error}</p> : null}
        <form className="admin-reference-form" onSubmit={submitForm}>
          <label className="admin-field">
            {isSites ? 'Yard name' : 'Government body name'}
            <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required maxLength={150} />
          </label>
          {isSites ? (
            <label className="admin-field">Location<input value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} required maxLength={300} /></label>
          ) : (
            <label className="admin-field">Contact information (optional; blank clears on edit)<textarea value={form.contactInformation} onChange={(event) => setForm({ ...form, contactInformation: event.target.value })} maxLength={500} /></label>
          )}
          <div className="admin-actions-cell">
            <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create record'}</button>
            {editing ? <button type="button" className="btn btn--outline" disabled={saving} onClick={resetForm}>Cancel edit</button> : null}
          </div>
        </form>
        {loading ? <p role="status">Loading records…</p> : null}
        <div className="table-wrap">
          <table>
            <thead><tr><th>{isSites ? 'Yard name' : 'Government body'}</th><th>{isSites ? 'Location' : 'Contact information'}</th><th>Actions</th></tr></thead>
            <tbody key={section}>
              {records.map((record, index) => (
                <tr key={`${section}-${isSites ? record.yardId ?? record.id ?? index : record.bodyId ?? record.id ?? index}`}>
                  <td>{isSites ? record.yardName : record.bodyName}</td>
                  <td>{isSites ? record.location : record.contactInformation ?? '—'}</td>
                  <td><div className="admin-actions-cell"><button type="button" className="btn btn--outline btn--sm" onClick={() => editRecord(record)}>Edit</button><button type="button" className="btn btn--danger btn--sm" onClick={() => { setError(''); setDeleteTarget(record); }}>Delete</button></div></td>
                </tr>
              ))}
              {!loading && records.length === 0 ? <tr key="empty"><td colSpan="3">No records on this page.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={pagination} onPageChange={setPage} label={isSites ? 'Storage sites' : 'Government bodies'} />
      </section>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete reference record?"
        message={`Delete ${isSites ? deleteTarget?.yardName : deleteTarget?.bodyName}? If it is referenced, the server will reject deletion.`}
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
        onConfirm={confirmDelete}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
      />
    </section>
  );
}
