import { lotName, sessionTypeName } from './SessionSummary.jsx';
import { useEffect, useState } from 'react';
import {
  deleteSellerItem,
  deleteSellerLot,
  fetchStorageSites,
  formatDateTime,
  isLotCompatibleWithSession,
  updateSellerLotYard,
} from '../../api/seller.js';
import { getErrorMessage } from '../../api/client.js';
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
  const [itemDeleteTarget, setItemDeleteTarget] = useState(null);
  const [itemDeleteBusy, setItemDeleteBusy] = useState(false);
  const [assignTarget, setAssignTarget] = useState(null);
  const [newSession, setNewSession] = useState(false);
  const [yardOptions, setYardOptions] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchStorageSites({ signal: controller.signal })
      .then((sites) => { if (active) setYardOptions(sites); })
      .catch((caughtError) => {
        if (active && caughtError?.name !== 'AbortError') {
          setError(getErrorMessage(caughtError, 'Could not load storage sites.'));
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const query = search.toLowerCase();
  const rows = lots.filter((lot) => (
    (type === 'ALL' || lot.lotType === type) &&
    (status === 'ALL' || lot.lotStatus === status) &&
    (!query || [lot.lotId, lot.storageSite?.yardName,
      ...lot.items.flatMap((item) => [item.description, item.chassisNumber, item.materialType])]
      .some((value) => String(value || '').toLowerCase().includes(query)))
  ));

  async function act(operation) {
    setError('');
    try {
      await operation();
      await onReload();
      return true;
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not complete the requested lot action.'));
      return false;
    }
  }

  async function createSessionThenAssign(savedSession) {
    setNewSession(false);
    if (!savedSession || !assignTarget) return;
    if (!isLotCompatibleWithSession(assignTarget.lotType, savedSession.sessionType)) {
      setError(`Lot type ${assignTarget.lotType} is not compatible with session type ${savedSession.sessionType}. The lot was not attached.`);
      return;
    }
    await onReload();
    setError('');
    setAssignTarget((target) => target ? { ...target, session: savedSession } : target);
  }

  async function confirmItemDelete() {
    if (!itemDeleteTarget || itemDeleteBusy) return;
    setItemDeleteBusy(true);
    const deleted = await act(() => deleteSellerItem(itemDeleteTarget.item.itemId));
    if (deleted) setItemDeleteTarget(null);
    setItemDeleteBusy(false);
  }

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
        <button type="button" className="btn btn--primary" onClick={() => setFormOpen(true)}>Create lot</button>
      </div>

      {error ? <p role="alert" className="seller-error">{error}</p> : null}
      <div className="seller-lot-grid">
        {rows.map((lot) => (
          <article className="seller-card" key={lot.lotId}>
            <header><h3>Lot #{lot.lotId}</h3><span className="seller-status">{lot.lotStatus}</span></header>
            <p>{lot.lotType} — {lot.storageSite?.yardName} — {lot.storageSite?.location}</p>
            <ul>
              {lot.items.map((item) => (
                <li key={item.itemId}>
                  <strong>{item.description}</strong>
                  {item.chassisNumber ? ` — ${item.chassisNumber}` : ''}
                  {item.materialType ? ` — ${item.materialType}` : ''}
                  {lot.lotStatus === 'AVAILABLE' ? (
                    <span className="seller-inline-actions">
                      <button type="button" onClick={() => setItemTarget({ lot, item })}>Edit</button>
                      {lot.lotType !== 'SINGLE' && (
                        <button type="button" onClick={() => setItemDeleteTarget({ lot, item })}>Delete</button>
                      )}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {lot.lotStatus === 'AVAILABLE' ? (
              <div className="seller-card-actions">
                <label>Storage yard
                  <select
                    value={lot.storageSite?.yardId || ''}
                    onChange={(event) => act(() => updateSellerLotYard(lot.lotId, event.target.value))}
                  >
                    {yardOptions.length
                      ? yardOptions.map((site) => <option key={site.yardId} value={site.yardId}>{site.yardName}</option>)
                      : <option value={lot.storageSite?.yardId}>{lot.storageSite?.yardName}</option>}
                  </select>
                </label>
                {lot.lotType !== 'SINGLE' && (
                  <button type="button" className="btn btn--outline btn--sm" onClick={() => setItemTarget({ lot, item: null })}>Add item</button>
                )}
                <button type="button" className="btn btn--gold btn--sm" onClick={() => setAssignTarget(lot)}>Assign / Re-list to Session</button>
                <button type="button" className="btn btn--outline btn--sm" onClick={() => setDeleteTarget(lot)}>Delete lot</button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
      {!rows.length ? <p className="seller-empty">No lots match these filters.</p> : null}

      <LotFormModal open={formOpen} onClose={() => setFormOpen(false)} onSaved={onReload} />
      <ItemEditModal open={Boolean(itemTarget)} lot={itemTarget?.lot} item={itemTarget?.item}
        onClose={() => setItemTarget(null)} onSaved={onReload} />
      {assignTarget ? (
        <div className="seller-assign-panel">
          <h3>Assign lot #{assignTarget.lotId} · {lotName(assignTarget)}</h3>
          <label>Draft session
            <select value={assignTarget.session?.sessionId || ''} onChange={(event) => {
              const session = sessions.find((row) => row.sessionId === event.target.value);
              setAssignTarget({ ...assignTarget, session });
            }}>
              <option value="">Choose draft session</option>
              {sessions.filter((session) => session.sessionStatus === 'DRAFT' &&
                isLotCompatibleWithSession(assignTarget.lotType, session.sessionType))
                .map((session) => <option key={session.sessionId} value={session.sessionId}>
                  #{session.sessionId} · {sessionTypeName(session.sessionType)} · Starts {formatDateTime(session.startTime)} · Ends {formatDateTime(session.endTime)}
                </option>)}
            </select>
          </label>
          <button type="button" className="btn btn--outline" onClick={() => setNewSession(true)}>Create new draft session</button>
          {assignTarget.session ? <button type="button" className="btn btn--primary" onClick={() => setAssignTarget({ ...assignTarget, modal: true })}>Set pricing and assign</button> : null}
          <button type="button" className="btn btn--outline" onClick={() => setAssignTarget(null)}>Close</button>
          {assignTarget.modal ? <AttachLotModal open session={assignTarget.session} initialLotId={assignTarget.lotId} onClose={() => setAssignTarget(null)} onSaved={onReload} /> : null}
        </div>
      ) : null}
      <SessionFormModal open={newSession} onClose={() => setNewSession(false)} onSaved={createSessionThenAssign} />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete lot"
        message={deleteTarget?.lotType === 'SINGLE'
          ? `Delete lot #${deleteTarget.lotId} and its vehicle (${deleteTarget.items[0]?.description || 'single vehicle'})?`
          : 'Delete this available lot?'}
        confirmLabel="Delete lot"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void act(() => deleteSellerLot(target.lotId));
        }}
      />
      <ConfirmDialog
        open={Boolean(itemDeleteTarget)}
        title="Delete item?"
        message={`Delete ${itemDeleteTarget?.item?.description || 'this item'} from lot #${itemDeleteTarget?.lot?.lotId}?`}
        confirmLabel={itemDeleteBusy ? 'Deleting…' : 'Delete item'}
        onCancel={() => { if (!itemDeleteBusy) setItemDeleteTarget(null); }}
        onConfirm={() => void confirmItemDelete()}
      />
    </section>
  );
}
