import React, { useEffect, useId, useRef, useState } from 'react';
import {
  fetchSessionParticipations,
  refundDeposit,
  fetchPaymentDetails,
} from '../../api/adminSettlement.js';
import { getErrorMessage } from '../../api/client.js';
import { ModalFrame } from '../ModalFrame.jsx';
import { amount, dateText, label } from './sessionDisplay.js';
import './adminDeposits.css';

const STATUSES = ['HELD', 'ELIGIBLE', 'REFUNDED', 'FORFEITED'];
const nameFor = (row) =>
  row.bidder?.companyName ||
  [row.bidder?.fname, row.bidder?.lname].filter(Boolean).join(' ') ||
  row.bidder?.username ||
  `Bidder #${row.bidderId}`;

function RefundDialog({ row, sessionId, close, refresh }) {
  const id = useId();
  const lock = useRef(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (lock.current || stale) return;
    if (reason.trim().length > 500) {
      setError('Refund reason cannot exceed 500 characters.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await refundDeposit(sessionId, row.bidderId, reason);
    } catch (err) {
      setStale(
        !err.status || err.status >= 500 || [404, 409].includes(err.status),
      );
      setError(
        getErrorMessage(err, 'The refund outcome could not be confirmed.'),
      );
      lock.current = false;
      setBusy(false);
      return;
    }
    refresh(`Deposit refunded for ${nameFor(row)}.`);
  }

  return (
    <ModalFrame open labelledBy={id} onClose={close} dismissible={!busy}>
      <form onSubmit={submit} aria-busy={busy}>
        <h2 id={id}>Confirm deposit refund</h2>
        <dl className="as-summary">
          <div>
            <dt>Bidder</dt>
            <dd>
              {nameFor(row)} · #{row.bidderId}
            </dd>
          </div>
          <div>
            <dt>Amount</dt>
            <dd>{amount(row.payment.amount)}</dd>
          </div>
          <div>
            <dt>Session</dt>
            <dd>#{sessionId}</dd>
          </div>
          <div>
            <dt>Payment</dt>
            <dd>#{row.payment.paymentId}</dd>
          </div>
        </dl>
        <p>
          This records the return of the eligible deposit. Confirm only after
          checking the bidder and amount.
        </p>
        <label>
          Reason (optional)
          <textarea
            value={reason}
            maxLength={500}
            rows={3}
            disabled={busy || stale}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="admin-error">
            {error}
            {stale && ' Refresh the records before attempting another refund.'}
          </p>
        )}
        <div className="as-actions">
          <button
            type="button"
            className="admin-secondary-button"
            disabled={busy}
            onClick={stale ? () => refresh('') : close}
          >
            {stale ? 'Reload deposits' : 'Go back'}
          </button>
          {!stale && (
            <button
              type="submit"
              data-deposit-confirm
              className="admin-secondary-button"
              disabled={busy}
            >
              {busy ? 'Refunding…' : 'Confirm refund'}
            </button>
          )}
        </div>
      </form>
    </ModalFrame>
  );
}

function PaymentDialog({ paymentId, close }) {
  const id = useId();
  const [state, setState] = useState({});
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetchPaymentDetails(paymentId, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const payment = result?.payment ?? result;
        if (!payment || String(payment.paymentId) !== String(paymentId))
          throw new Error('Unexpected payment response.');
        setState({ payment });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({
            error: getErrorMessage(error, 'Unable to load payment.'),
          });
      });
    return () => controller.abort();
  }, [paymentId, reload]);

  const p = state.payment;
  return (
    <ModalFrame open labelledBy={id} onClose={close}>
      <h2 id={id}>Payment #{paymentId}</h2>
      {state.error ? (
        <div role="alert" className="admin-error">
          <p>{state.error}</p>
          <button
            type="button"
            className="admin-secondary-button"
            onClick={() => {
              setState({});
              setReload((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : p ? (
        <dl className="as-summary">
          {Object.entries({
            Amount: amount(p.amount),
            Type: label(p.paymentType),
            Status: label(p.paymentStatus),
            'Payment date': dateText(p.paymentDate),
            'Due date': dateText(p.dueDate),
            Method: label(p.paymentMethod),
            Reference: p.transactionReference ?? '—',
          }).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p role="status">Loading payment…</p>
      )}
      <div className="as-actions">
        <button
          type="button"
          className="admin-secondary-button"
          onClick={close}
        >
          Close
        </button>
      </div>
    </ModalFrame>
  );
}

export default function AdminDeposits({ sessionId }) {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({});
  const [selected, setSelected] = useState(null);
  const [paymentId, setPaymentId] = useState(null);
  const [notice, setNotice] = useState('');
  const key = JSON.stringify([sessionId, status, page, revision]);
  const { data, pagination, error } = state.key === key ? state : {};
  const loading = data === undefined && !error;

  function refresh(message = '') {
    setSelected(null);
    setNotice(message);
    setRevision((n) => n + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchSessionParticipations(sessionId, {
      page,
      limit: 20,
      refundStatus: status,
      signal: controller.signal,
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(response?.data) || !response.pagination)
          throw new Error('Unexpected participation response.');
        const last = Math.max(1, response.pagination.totalPages);
        if (page > last) {
          setPage(last);
          return;
        }
        setState({ key, data: response.data, pagination: response.pagination });
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setState({
            key,
            error: getErrorMessage(err, 'Unable to load deposits.'),
          });
      });
    return () => controller.abort();
  }, [key, page, sessionId, status]);

  return (
    <section className="as-deposits" aria-label="Deposit register">
      <div className="as-deposit-toolbar">
        <label>
          Refund status
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
              setNotice('');
            }}
          >
            <option value="">All statuses</option>
            {STATUSES.map((item) => (
              <option value={item} key={item}>
                {label(item)}
              </option>
            ))}
          </select>
        </label>
        <button
          className="admin-secondary-button"
          type="button"
          disabled={loading}
          onClick={() => refresh()}
        >
          Refresh deposits
        </button>
      </div>
      <p className="admin-description">
        Only eligible deposits with a recorded paid payment can be refunded. A
        refunded deposit keeps its original payment record.
      </p>
      {notice && (
        <p className="as-notice" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">Loading deposits…</p>
      ) : error ? (
        <div className="admin-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => refresh()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {!data.length ? (
            <p>No participations found for this filter.</p>
          ) : (
            <div
              className="admin-table-container"
              role="region"
              aria-label="Registered bidders and deposits"
              tabIndex={0}
            >
              <table className="admin-table">
                <thead>
                  <tr>
                    {[
                      'Bidder',
                      'Registered',
                      'Deposit',
                      'Refund status',
                      'Action',
                    ].map((h) => (
                      <th scope="col" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.map((row) => {
                    const paid =
                      row.payment?.paymentStatus === 'PAID' &&
                      row.payment?.paymentId != null &&
                      row.payment.amount != null;
                    return (
                      <tr key={row.bidderId}>
                        <td>
                          <strong>{nameFor(row)}</strong>
                          <span className="admin-cell-secondary">
                            #{row.bidderId} · {label(row.bidder?.bidderType)}
                          </span>
                          <span className="admin-cell-secondary">
                            {row.bidder?.email}
                          </span>
                        </td>
                        <td>{dateText(row.registerDate)}</td>
                        <td>
                          {amount(row.payment?.amount)}
                          {row.payment?.paymentId != null && (
                            <button
                              type="button"
                              className="as-payment-link"
                              onClick={() =>
                                setPaymentId(row.payment.paymentId)
                              }
                              aria-label={`Inspect payment #${row.payment.paymentId}`}
                            >
                              Payment #{row.payment.paymentId}
                            </button>
                          )}
                          {!row.payment && (
                            <span className="admin-cell-secondary">
                              No paid deposit recorded
                            </span>
                          )}
                        </td>
                        <td>
                          <span
                            className="admin-status"
                            data-refund-status={row.refundStatus}
                          >
                            {label(row.refundStatus)}
                          </span>
                        </td>
                        <td>
                          {row.refundStatus === 'ELIGIBLE' ? (
                            paid ? (
                              <button
                                type="button"
                                className="admin-secondary-button"
                                onClick={() => setSelected(row)}
                                aria-label={`Refund deposit for bidder #${row.bidderId}`}
                              >
                                Refund
                              </button>
                            ) : (
                              <span>Review payment</span>
                            )
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <nav className="admin-pagination" aria-label="Deposit pages">
            <span>
              {pagination.totalItems} participations ·{' '}
              {status ? label(status) : 'All statuses'}
            </span>
            <div className="admin-pagination-controls">
              <button
                type="button"
                className="admin-secondary-button"
                disabled={!pagination.hasPrevPage}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </button>
              <span>
                Page {page} of {Math.max(1, pagination.totalPages)}
              </span>
              <button
                type="button"
                className="admin-secondary-button"
                disabled={!pagination.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </nav>
        </>
      )}
      {selected && (
        <RefundDialog
          row={selected}
          sessionId={sessionId}
          close={() => setSelected(null)}
          refresh={refresh}
        />
      )}
      {paymentId !== null && (
        <PaymentDialog paymentId={paymentId} close={() => setPaymentId(null)} />
      )}
    </section>
  );
}
