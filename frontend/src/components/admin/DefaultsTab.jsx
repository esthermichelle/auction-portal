import React from 'react';
import { formatDate, formatMoney } from './adminFormat.js';

export function DefaultsTab({
  preview = [],
  loading,
  error,
  lastResult,
  processing,
  onRefreshPreview,
  onRequestProcess,
  readOnly = false,
}) {
  if (readOnly) {
    return (
      <section aria-label="Defaulted listings">
        <div className="admin-toolbar">
          <div><h2 className="admin-section-title">Defaulted listings</h2><p className="table-sub">The server enforces overdue payments automatically through background jobs.</p></div>
          <button type="button" className="btn btn--outline" disabled={loading} onClick={onRefreshPreview}>Refresh</button>
        </div>
        {loading ? <div className="empty-card">Loading defaulted listings…</div> : error ? <div className="alert alert--error" role="alert">{error}</div> : !preview.length ? <div className="empty-card">No defaulted listings.</div> : (
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Listing</th><th>Lot</th><th>Session</th><th>Bidder</th><th>Winning price</th><th>Status</th></tr></thead>
            <tbody>{preview.map((item) => (
              <tr key={item.listingId}><td>#{item.listingId}</td><td>{item.lotTitle}</td><td>{item.sessionTitle}</td><td>{item.winnerLabel}</td><td>{formatMoney(item.winningPrice)}</td><td><span className="badge badge--closed">DEFAULTED</span></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    );
  }
  const totalOverdue = preview.reduce(
    (total, payment) => total + Number(payment.amountDue || 0),
    0,
  );
  const totalDeposits = preview.reduce(
    (total, payment) => total + Number(payment.depositToForfeit || 0),
    0,
  );

  return (
    <section aria-label="Overdue defaults settlement">
      <div className="admin-toolbar">
        <div>
          <h2 className="admin-section-title">Overdue Payment Defaults</h2>
          <p className="table-sub">
            Preview overdue installments before triggering automated default
            enforcement.
          </p>
        </div>
        <div className="admin-actions-cell">
          <button
            type="button"
            className="btn btn--outline"
            onClick={onRefreshPreview}
            disabled={loading || processing}
          >
            Refresh preview
          </button>
          <button
            type="button"
            className="btn btn--danger"
            onClick={onRequestProcess}
            disabled={loading || processing || Boolean(error)}
          >
            {processing ? 'Processing defaults…' : 'Process Defaults'}
          </button>
        </div>
      </div>
      {lastResult && (
        <div
          className={`alert ${lastResult.processedCount ? 'alert--success' : 'alert--info'}`}
          role="status"
        >
          <strong>
            {lastResult.processedCount
              ? `Process Defaults complete — ${lastResult.processedCount} processed`
              : 'Nothing to process'}
          </strong>
          <p>{lastResult.message}</p>
          {lastResult.processedCount > 0 && (
            <>
              <dl className="detail-grid">
                <div>
                  <dt>Bidders marked DEFAULTED</dt>
                  <dd className="num">
                    {lastResult.defaultedBidderIds.length}
                  </dd>
                </div>
                <div>
                  <dt>Deposits forfeited</dt>
                  <dd className="num">
                    {formatMoney(lastResult.forfeitedDepositTotal)}
                  </dd>
                </div>
                <div>
                  <dt>Cancelled listings</dt>
                  <dd className="num">
                    {lastResult.cancelledListingIds?.length
                      ? lastResult.cancelledListingIds
                          .map((listingId) => `#${listingId}`)
                          .join(', ')
                      : '—'}
                  </dd>
                </div>
              </dl>
              {lastResult.items?.length > 0 && (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Payment</th>
                        <th>Listing</th>
                        <th>Lot</th>
                        <th>Bidder</th>
                        <th>Deposit forfeited</th>
                        <th>Outcome</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lastResult.items.map((item) => (
                        <tr key={item.paymentId}>
                          <td className="num">#{item.paymentId}</td>
                          <td className="num">#{item.listingId}</td>
                          <td>{item.lotTitle}</td>
                          <td>
                            {item.bidderLabel} (#{item.bidderId})
                          </td>
                          <td className="num">
                            {formatMoney(item.depositForfeited)}
                          </td>
                          <td>{item.outcome}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {loading ? (
        <div className="empty-card">Loading overdue defaults preview…</div>
      ) : error ? (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      ) : !preview.length ? (
        <div className="empty-card">
          No overdue payments eligible for default. Running Process Defaults
          will report that there is nothing to process.
        </div>
      ) : (
        <>
          <div className="deposit-summary-row">
            <div className="deposit-stat">
              <span>Overdue installments</span>
              <strong className="num">{preview.length}</strong>
            </div>
            <div className="deposit-stat">
              <span>Total balance overdue</span>
              <strong className="num">{formatMoney(totalOverdue)}</strong>
            </div>
            <div className="deposit-stat">
              <span>Deposits to forfeit</span>
              <strong className="num">{formatMoney(totalDeposits)}</strong>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Payment</th>
                  <th>Lot / Session</th>
                  <th>Bidder</th>
                  <th>Type</th>
                  <th>Amount due</th>
                  <th>Deposit at risk</th>
                  <th>Due date</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((payment) => (
                  <tr key={payment.paymentId}>
                    <td className="num">#{payment.paymentId}</td>
                    <td>
                      {payment.lotTitle} (Session #{payment.sessionId})
                    </td>
                    <td>
                      {payment.bidderLabel} (#{payment.bidderId})
                    </td>
                    <td>{payment.paymentType}</td>
                    <td className="num">{formatMoney(payment.amountDue)}</td>
                    <td className="num">
                      {formatMoney(payment.depositToForfeit)}
                    </td>
                    <td>
                      {formatDate(payment.dueDate)} ({payment.daysOverdue}d
                      overdue)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
