import React, { useState } from 'react';
import { dateText, amount, label, typeText } from './sessionDisplay.js';
import SessionActionDialog, { actions } from './SessionActionDialog.jsx';
import AdminDeposits from './AdminDeposits.jsx';
import AdminListingInspection from './AdminListingInspection.jsx';

export default function AdminSessionDetails({ session: s, onComplete }) {
  const [action, setAction] = useState(null);
  const [inspection, setInspection] = useState(null);
  const [showDeposits, setShowDeposits] = useState(false);
  const listings = s.listings ?? [];
  const canInspectBids = !['DRAFT', 'PENDING_APPROVAL'].includes(
    s.sessionStatus,
  );
  const active = Date.parse(s.endTime) > Date.now();
  const pending = s.sessionStatus === 'PENDING_APPROVAL';
  const canApprove =
    Date.parse(s.startTime) > Date.now() &&
    listings.some((l) => l.listingStatus === 'SCHEDULED');
  const controls = pending
    ? ['approve', 'return']
    : s.sessionStatus === 'LIVE' && active
      ? ['suspend', 'extend']
      : s.sessionStatus === 'SUSPENDED'
        ? ['resume', 'extend']
        : [];
  const monitorable = ['SCHEDULED', 'LIVE', 'SUSPENDED'].includes(
    s.sessionStatus,
  );
  function button(name) {
    return (
      <button
        key={name}
        type="button"
        className="admin-secondary-button"
        data-action={name}
        disabled={name === 'approve' && !canApprove}
        onClick={() => setAction(name)}
      >
        {actions[name].title}
      </button>
    );
  }
  return (
    <>
      <dl className="as-summary">
        {Object.entries({
          Status: label(s.sessionStatus),
          Type: typeText(s.sessionType),
          Seller: s.sellerId ? '#' + s.sellerId : '—',
          Deposit: amount(s.depositAmount),
          Starts: dateText(s.startTime),
          Ends: dateText(s.endTime),
        }).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {s.returnReason && <p>Returned for edits · {s.returnReason}</p>}
      <h2>Listings ({listings.length})</h2>
      {listings.length ? (
        <div
          className="admin-table-container"
          role="region"
          aria-label="Session listings"
          tabIndex={0}
        >
          <table className="admin-table">
            <thead>
              <tr>
                {[
                  'Listing / lot',
                  'Status',
                  'Starting price',
                  'Min. increment',
                  'Winner',
                  'Winning price',
                  'Approval',
                  'Inspect',
                ].map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {listings.map((l) => (
                <tr key={l.listingId}>
                  <td>
                    #{l.listingId}
                    <span className="admin-cell-secondary">
                      Lot #{l.lotId} · {label(l.lotType)}
                    </span>
                  </td>
                  <td>{label(l.listingStatus)}</td>
                  <td>{amount(l.startingPrice)}</td>
                  <td>{amount(l.minBidIncrement)}</td>
                  <td>{l.winnerBidderId ? '#' + l.winnerBidderId : '—'}</td>
                  <td>{amount(l.winningPrice)}</td>
                  <td>{label(l.approvalStatus)}</td>
                  <td>
                    <div className="as-listing-actions">
                      {canInspectBids && (
                        <button
                          type="button"
                          className="admin-secondary-button"
                          aria-label={`Bid history for listing #${l.listingId}`}
                          onClick={() =>
                            setInspection({
                              listingId: l.listingId,
                              kind: 'bids',
                            })
                          }
                        >
                          Bids
                        </button>
                      )}
                      {l.listingStatus === 'PAID' && (
                        <button
                          type="button"
                          className="admin-secondary-button"
                          aria-label={`Release pass for listing #${l.listingId}`}
                          onClick={() =>
                            setInspection({
                              listingId: l.listingId,
                              kind: 'pass',
                            })
                          }
                        >
                          Release pass
                        </button>
                      )}
                      {!canInspectBids && l.listingStatus !== 'PAID' && '—'}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No listings attached.</p>
      )}
      {pending && !canApprove && (
        <p>Approval requires a future start time and a scheduled listing.</p>
      )}
      {s.sessionStatus === 'LIVE' && !active && (
        <p>The end time has passed. Refresh to check the latest status.</p>
      )}
      {controls.length > 0 && (
        <div className="as-actions">{controls.map(button)}</div>
      )}
      {monitorable && (
        <>
          <h2>Monitoring</h2>
          <div className="as-actions">
            {button('join')}
            {button('leave')}
          </div>
          <div className="as-cancel">{button('cancel')}</div>
        </>
      )}
      <section className="as-deposit-section">
        <h2>Deposits and refunds</h2>
        <button
          type="button"
          className="admin-secondary-button"
          aria-expanded={showDeposits}
          onClick={() => setShowDeposits((v) => !v)}
        >
          {showDeposits ? 'Hide deposit register' : 'View deposit register'}
        </button>
        {showDeposits && <AdminDeposits sessionId={s.sessionId} />}
      </section>
      {inspection && (
        <AdminListingInspection
          key={`${inspection.listingId}:${inspection.kind}`}
          {...inspection}
          onClose={() => setInspection(null)}
        />
      )}
      {action && (
        <SessionActionDialog
          action={action}
          session={s}
          onClose={() => setAction(null)}
          onComplete={onComplete}
        />
      )}
    </>
  );
}
