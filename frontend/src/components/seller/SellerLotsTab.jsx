import { useState } from 'react';
import {
  deleteSellerItem,
  deleteSellerLot,
  fetchStorageSites,
  isLotCompatibleWithSession,
  updateSellerLotYard,
} from '../../api/seller.js';
import { ConfirmDialog } from '../ConfirmDialog.jsx';
import { AttachLotModal } from './AttachLotModal.jsx';
import { ItemEditModal } from './ItemEditModal.jsx';
import { LotFormModal } from './LotFormModal.jsx';
import { SessionFormModal } from './SessionFormModal.jsx';

export function SellerLotsTab({ lots = [], sessions = [], search = '', onReload = () => {} }) {
  const [type, setType] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [itemTarget, setItemTarget] = useState(null);
  const [assignTarget, setAssignTarget] = useState(null);
  const [newSession, setNewSession] = useState(false);
  const [yardOptions, setYardOptions] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState('');

  const query = search.toLowerCase();
  const rows = lots.filter((lot) =>
    (type === 'ALL' || lot.lotType === type) &&
    (status === 'ALL' || lot.lotStatus === status) &&
    (!query || [lot.lotId, lot.storageSite?.yardName,
      ...lot.items.flatMap((item) => [item.description, item.chassisNumber, item.materialType])]
      .some((value) => String(value || '').toLowerCase().includes(query))),
  );

  const act = async (fn) => {
    setError('');
    try {
      await fn();
      await onReload();
    } catch (err) {
      setError(err.message);
    }
  };

  const createSessionThenAssign = async (savedSession) => {
    setNewSession(false);
    if (!savedSession) return;
    await onReload();
    setAssignTarget((target) => target ? { ...target, session: savedSession } : target);
  };

  return (
    <section aria-label="Lots and inventory" className="seller-tab-content">
      <div className="seller-filter-row">
        <label>Lot type
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option>ALL</option><option>SINGLE</option><option>BULK</option><option>SCRAP</option>
          </select>
        </label>
        <label>Lot status
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option>ALL</option><option>AVAILABLE</option><option>LISTED</option><option>SOLD</option>
          </select>
        </label>
        <button className="btn btn--primary" onClick={() => setFormOpen(true)}>Create lot</button>
      </div>
      {error && <p role="alert" className="seller-error">{error}</p>}
      <div className="seller-lot-grid">
        {rows.map((lot) => (
          <article className="seller-card" key={lot.lotId}>
            <header><h3>Lot #{lot.lotId}</h3><span className="seller-status">{lot.lotStatus}</span></header>
            <p>{lot.lotType} · {lot.storageSite?.yardName} · {lot.storageSite?.location}</p>
            <ul>
              {lot.items.map((item) => (
                <li key={item.itemId}>
                  <strong>{item.description}</strong>
                  {item.chassisNumber && ` · ${item.chassisNumber}`}
                  {item.materialType && ` · ${item.materialType}`}
                  {lot.lotStatus === 'AVAILABLE' && (
                    <span className="seller-inline-actions">
                      <button onClick={() => setItemTarget({ lot, item })}>Edit</button>
                      <button onClick={() => act(() => deleteSellerItem(item.itemId))}>Delete</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {lot.lotStatus === 'AVAILABLE' && (
              <div className="seller-card-actions">
                <label>Storage yard
                  <select
                    value={lot.storageSite?.yardId || ''}
                    onFocus={() => {
                      if (!yardOptions.length) {
                        fetchStorageSites().then(setYardOptions).catch((err) => setError(err.message));
                      }
                    }}
                    onChange={(event) => act(() => updateSellerLotYard(lot.lotId, event.target.value))}
                  >
                    {yardOptions.length
                      ? yardOptions.map((site) => <option key={site.yardId} value={site.yardId}>{site.yardName}</option>)
                      : <option value={lot.storageSite?.yardId}>{lot.storageSite?.yardName}</option>}
                  </select>
                </label>
                <button className="btn btn--outline btn--sm" onClick={() => setItemTarget({ lot, item: null })}>Add item</button>
                <button className="btn btn--gold btn--sm" onClick={() => setAssignTarget(lot)}>Assign / Re-list to Session</button>
                <button className="btn btn--outline btn--sm" onClick={() => setDeleteTarget(lot)}>Delete lot</button>
              </div>
            )}
          </article>
        ))}
      </div>
      {!rows.length && <p className="seller-empty">No lots match these filters.</p>}

      <LotFormModal open={formOpen} onClose={() => setFormOpen(false)} onSaved={onReload} />
      <ItemEditModal open={Boolean(itemTarget)} lot={itemTarget?.lot} item={itemTarget?.item}
        onClose={() => setItemTarget(null)} onSaved={onReload} />
      {assignTarget && (
        <div className="seller-assign-panel">
          <h3>Assign lot #{assignTarget.lotId}</h3>
          <label>Draft session
            <select value={assignTarget.session?.sessionId || ''} onChange={(event) => {
              const session = sessions.find((row) => row.sessionId === event.target.value);
              setAssignTarget({ ...assignTarget, session });
            }}>
              <option value="">Choose draft session</option>
              {sessions.filter((session) => session.sessionStatus === 'DRAFT' &&
                isLotCompatibleWithSession(assignTarget.lotType, session.sessionType))
                .map((session) => <option key={session.sessionId} value={session.sessionId}>
                  #{session.sessionId} · {session.sessionType}
                </option>)}
            </select>
          </label>
          <button className="btn btn--outline" onClick={() => setNewSession(true)}>Create new draft session</button>
          {assignTarget.session && <button className="btn btn--primary" onClick={() =>
            setAssignTarget({ ...assignTarget, modal: true })}>Set pricing and assign</button>}
          <button className="btn btn--outline" onClick={() => setAssignTarget(null)}>Close</button>
          {assignTarget.modal && <AttachLotModal open session={assignTarget.session}
            initialLotId={assignTarget.lotId} onClose={() => setAssignTarget(null)} onSaved={onReload} />}
        </div>
      )}
      <SessionFormModal open={newSession} onClose={() => setNewSession(false)} onSaved={createSessionThenAssign} />
      <ConfirmDialog open={Boolean(deleteTarget)} title="Delete lot" message="Delete this available lot?"
        confirmLabel="Delete lot" onCancel={() => setDeleteTarget(null)} onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          act(() => deleteSellerLot(target.lotId));
        }} />
    </section>
  );
}
