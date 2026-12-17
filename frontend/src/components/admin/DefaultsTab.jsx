import React from "react";
import { formatDate, formatMoney } from "./adminFormat.js";
export function DefaultsTab({
  preview = [],
  loading,
  error,
  lastResult,
  processing,
  onRefreshPreview,
  onRequestProcess,
}) {
  const total = preview.reduce((a, x) => a + Number(x.amountDue || 0), 0),
    deposits = preview.reduce((a, x) => a + Number(x.depositToForfeit || 0), 0);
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
            className="btn btn--outline"
            onClick={onRefreshPreview}
            disabled={loading || processing}
          >
            Refresh preview
          </button>
          <button
            className="btn btn--danger"
            onClick={onRequestProcess}
            disabled={loading || processing || Boolean(error)}
          >
            {processing ? "Processing defaults…" : "Process Defaults"}
          </button>
        </div>
      </div>
      {lastResult && (
        <div
          className={`alert ${lastResult.processedCount ? "alert--success" : "alert--info"}`}
          role="status"
        >
          <strong>
            {lastResult.processedCount
              ? `Process Defaults complete — ${lastResult.processedCount} processed`
              : "Nothing to process"}
          </strong>
          <p>{lastResult.message}</p>
          {lastResult.processedCount > 0 && (
            <dl className="detail-grid">
              <div>
                <dt>Bidders marked DEFAULTED</dt>
                <dd>{lastResult.defaultedBidderIds.length}</dd>
              </div>
              <div>
                <dt>Deposits forfeited</dt>
                <dd>{formatMoney(lastResult.forfeitedDepositTotal)}</dd>
              </div>
            </dl>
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
              <strong>{preview.length}</strong>
            </div>
            <div className="deposit-stat">
              <span>Total balance overdue</span>
              <strong>{formatMoney(total)}</strong>
            </div>
            <div className="deposit-stat">
              <span>Deposits to forfeit</span>
              <strong>{formatMoney(deposits)}</strong>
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
                {preview.map((x) => (
                  <tr key={x.paymentId}>
                    <td>#{x.paymentId}</td>
                    <td>
                      {x.lotTitle} (Session #{x.sessionId})
                    </td>
                    <td>
                      {x.bidderLabel} (#{x.bidderId})
                    </td>
                    <td>{x.paymentType}</td>
                    <td>{formatMoney(x.amountDue)}</td>
                    <td>{formatMoney(x.depositToForfeit)}</td>
                    <td>
                      {formatDate(x.dueDate)} ({x.daysOverdue}d overdue)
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
