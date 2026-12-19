import { SessionSummary } from './SessionSummary.jsx';
import { useState } from 'react';
import {
  deleteSellerSession,
  removeLotFromSession,
  submitSellerSession,
} from '../../api/seller.js';
import { getErrorMessage } from '../../api/client.js';
import { formatMoney } from '../../utils/format.js';
import { ConfirmDialog } from '../ConfirmDialog.jsx';
import { AttachLotModal } from './AttachLotModal.jsx';
import { SessionFormModal } from './SessionFormModal.jsx';

export function SellerSessionsTab({ lots = [], sessions = [], search = '', onReload = () => {} }) {
  const [status, setStatus] = useState('ALL');
  const [editing, setEditing] = useState(null);
  const [attaching, setAttaching] = useState(null);
  const [pricing, setPricing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState('');
  const names = new Map(lots.map(lot => [String(lot.lotId), lot.items?.map(i => i.description).filter(Boolean).join(', ')]));
  const query = search.toLowerCase();
  const rows = sessions.filter((session) => (
    (status === 'ALL' || session.sessionStatus === status) &&
    (!query || [session.sessionId, session.sessionType, session.sessionStatus,
      ...session.listings.flatMap((listing) => [listing.lotId, names.get(String(listing.lotId))])]
      .some((value) => String(value).toLowerCase().includes(query)))
  ));

  async function act(operation) {
    setError('');
    try {
      await operation();
      await onReload();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not complete the session action.'));
    }
  }

  return (
    <section aria-label="Auction sessions" className="seller-tab-content">
      <div className="seller-filter-row">
        <label>Session status
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option>ALL</option>
            {['DRAFT', 'PENDING_APPROVAL', 'SCHEDULED', 'LIVE', 'SUSPENDED', 'CLOSED', 'CANCELLED']
              .map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>

      {error ? <p role="alert" className="seller-error">{error}</p> : null}
      {rows.map((session) => (
        <article className="seller-card seller-session-card" key={session.sessionId}>
          <header><h3>Session #{session.sessionId}</h3><span className="seller-status">{session.sessionStatus}</span></header>
          <SessionSummary session={session} />
          {session.sessionStatus === 'DRAFT' && session.returnReason ? (
            <p className="seller-notice" role="note"><strong>Returned for changes:</strong> {session.returnReason}</p>
          ) : null}
          {!session.listings.length ? (
            <p>{session.sessionStatus === 'DRAFT' ? 'Attach at least one lot to submit this session for approval.' : 'No lots in this session.'}</p>
          ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Listing</th><th>Lot</th><th>Status</th><th>Starting price (EGP)</th><th>Min. increase (EGP)</th><th>Winning price (EGP)</th><th>Actions</th></tr></thead>
              <tbody>
                {session.listings.map((listing) => (
                  <tr key={listing.listingId}>
                    <td>#{listing.listingId}</td>
                    <td>{names.get(String(listing.lotId)) && <div>{names.get(String(listing.lotId))}</div>}#{listing.lotId} ({listing.lotType})</td>
                    <td>{listing.listingStatus}</td>
                    <td>{formatMoney(listing.startingPrice)}</td>
                    <td>{formatMoney(listing.minBidIncrement)}</td>
                    <td>{listing.winningPrice == null ? '—' : formatMoney(listing.winningPrice)}</td>
                    <td>
                      {session.sessionStatus === 'DRAFT' ? <>
                        <button type="button" onClick={() => setPricing({ session, listing })}>Edit pricing</button>
                        <button type="button" onClick={() => void act(() => removeLotFromSession(session.sessionId, listing.listingId))}>Remove</button>
                      </> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          {session.sessionStatus === 'DRAFT' ? (
            <div className="seller-card-actions">
              <button type="button" className="btn btn--outline" onClick={() => setEditing(session)}>Edit settings</button>
              <button type="button" className="btn btn--outline" onClick={() => setAttaching(session)}>Attach available lot</button>
              <button type="button" className="btn btn--primary" disabled={!session.listings.length} onClick={() => void act(() => submitSellerSession(session.sessionId))}>Submit for Admin Approval</button>
              <button type="button" className="btn btn--outline" onClick={() => setDeleteTarget(session)}>Delete draft</button>
            </div>
          ) : null}
        </article>
      ))}
      {!rows.length ? <p className="seller-empty">No sessions match these filters.</p> : null}

      <SessionFormModal open={Boolean(editing)} session={editing} onClose={() => setEditing(null)} onSaved={onReload} />
      <AttachLotModal open={Boolean(attaching)} session={attaching} onClose={() => setAttaching(null)} onSaved={onReload} />
      <AttachLotModal open={Boolean(pricing)} session={pricing?.session} listing={pricing?.listing} listingName={names.get(String(pricing?.listing.lotId))} onClose={() => setPricing(null)} onSaved={onReload} />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete draft session"
        message="Delete this draft session?"
        confirmLabel="Delete session"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void act(() => deleteSellerSession(target.sessionId));
        }}
      />
    </section>
  );
}
