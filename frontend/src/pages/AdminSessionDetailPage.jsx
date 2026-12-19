import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  approveAdminSession,
  cancelAdminSession,
  extendAdminSession,
  fetchAdminListingReleasePass,
  fetchAdminManagedSessionById,
  fetchAdminPaymentReceipt,
  fetchAdminSessionParticipations,
  getAdminSessionControlState,
  joinSessionMonitor,
  leaveSessionMonitor,
  refundSessionDeposit,
  resumeAdminSession,
  returnAdminSession,
  suspendAdminSession,
  verifyAdminReleasePassCode,
  validateExtendEndTime,
} from '../api/adminSessions.js';
import { fetchListingBidHistory, shouldPollPublicListing } from '../api/auctions.js';
import { getErrorMessage } from '../api/client.js';
import { ModalFrame } from '../components/ModalFrame.jsx';
import { PaginationControls } from '../components/bidder/PaginationControls.jsx';
import { usePolling } from '../hooks/usePolling.js';
import '../styles/admin.css';

const REFUND_STATUSES = ['HELD', 'ELIGIBLE', 'REFUNDED', 'FORFEITED'];
const REFUND_DISCLOSURE = 'Simulated ledger refund (updates application ledger only — no real bank/card/wallet transfer)';

function displayValue(value) {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function sessionIdOf(session) {
  return String(session?.sessionId ?? session?.session_id ?? '');
}

function listingIdOf(listing) {
  return String(listing?.listingId ?? listing?.listing_id ?? '');
}

function listingStatusOf(listing) {
  return String(listing?.listingStatus ?? listing?.listing_status ?? listing?.status ?? '').toUpperCase();
}

function paymentIdOf(payment) {
  return payment?.paymentId ?? payment?.payment_id ?? null;
}

function bidderIdOf(row) {
  return row?.bidderId ?? row?.bidder_id;
}

function refundStatusOf(row) {
  return String(row?.refundStatus ?? row?.refund_status ?? '').toUpperCase();
}

function toIsoTimestamp(value) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : '';
}

export function AdminSessionDetailPage() {
  const { sessionId = '' } = useParams();
  const [session, setSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [sessionRefreshKey, setSessionRefreshKey] = useState(0);
  const [notice, setNotice] = useState('');
  const [operationError, setOperationError] = useState('');
  const [mutating, setMutating] = useState(false);
  const [action, setAction] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [actionEndTime, setActionEndTime] = useState('');
  const [actionValidationError, setActionValidationError] = useState('');
  const [monitoringOverride, setMonitoringOverride] = useState(null);

  const [selectedListingId, setSelectedListingId] = useState('');
  const [bidPage, setBidPage] = useState(1);
  const [bidData, setBidData] = useState([]);
  const [bidSummary, setBidSummary] = useState(null);
  const [bidPagination, setBidPagination] = useState(null);
  const [bidLoading, setBidLoading] = useState(false);
  const [bidError, setBidError] = useState('');
  const [bidRefreshKey, setBidRefreshKey] = useState(0);

  const [participations, setParticipations] = useState([]);
  const [participationPagination, setParticipationPagination] = useState(null);
  const [participationPage, setParticipationPage] = useState(1);
  const [refundStatusFilter, setRefundStatusFilter] = useState('');
  const [participationLoading, setParticipationLoading] = useState(true);
  const [participationError, setParticipationError] = useState('');
  const [participationRefreshKey, setParticipationRefreshKey] = useState(0);
  const [refundTarget, setRefundTarget] = useState(null);
  const [refundReason, setRefundReason] = useState('');

  const [receiptPaymentId, setReceiptPaymentId] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState('');
  const [releasePassListingId, setReleasePassListingId] = useState('');
  const [releasePass, setReleasePass] = useState(null);
  const [releasePassLoading, setReleasePassLoading] = useState(false);
  const [releasePassError, setReleasePassError] = useState('');
  const [releasePassCode, setReleasePassCode] = useState('');
  const [verifiedPass, setVerifiedPass] = useState(null);
  const [passVerificationLoading, setPassVerificationLoading] = useState(false);
  const [passVerificationError, setPassVerificationError] = useState('');

  const listings = Array.isArray(session?.listings) ? session.listings : [];
  const selectedListing = listings.find((listing) => listingIdOf(listing) === selectedListingId) ?? null;
  const controlState = getAdminSessionControlState(session ?? {});
  const isMonitoring = monitoringOverride ?? Boolean(session?.isMonitoring);
  const canPollSelectedListing = Boolean(
    session && selectedListing && shouldPollPublicListing(session, selectedListing),
  );

  const loadSession = useCallback(async (signal) => {
    const result = await fetchAdminManagedSessionById(sessionId, { signal });
    setSession(result);
  }, [sessionId]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setSessionLoading(true);
    setSessionError('');
    loadSession(controller.signal)
      .catch((error) => {
        if (active && error?.name !== 'AbortError') setSessionError(getErrorMessage(error, 'Could not load session details.'));
      })
      .finally(() => {
        if (active) setSessionLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [loadSession, sessionRefreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setParticipationLoading(true);
    setParticipationError('');
    fetchAdminSessionParticipations(sessionId, {
      page: participationPage,
      limit: 20,
      refundStatus: refundStatusFilter || undefined,
      signal: controller.signal,
    })
      .then((result) => {
        if (!active) return;
        setParticipations(result.data);
        setParticipationPagination(result.pagination);
      })
      .catch((error) => {
        if (active && error?.name !== 'AbortError') setParticipationError(getErrorMessage(error, 'Could not load session participants.'));
      })
      .finally(() => {
        if (active) setParticipationLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [sessionId, participationPage, refundStatusFilter, participationRefreshKey]);

  const loadBidHistory = useCallback(async ({ signal } = {}) => {
    if (!selectedListingId) return;
    setBidLoading(true);
    setBidError('');
    try {
      const result = await fetchListingBidHistory(selectedListingId, { page: bidPage, limit: 20, signal });
      if (signal?.aborted) return;
      setBidData(result.data);
      setBidSummary(result.summary);
      setBidPagination(result.pagination);
      if (result.summary?.sessionStatus || result.summary?.endTime) {
        setSession((current) => current ? {
          ...current,
          ...(result.summary.sessionStatus ? {
            sessionStatus: result.summary.sessionStatus,
            status: result.summary.sessionStatus,
          } : {}),
          ...(result.summary.endTime ? { endTime: result.summary.endTime } : {}),
        } : current);
      }
      if (result.summary?.listingStatus) {
        setSession((current) => current ? {
          ...current,
          listings: current.listings.map((listing) => listingIdOf(listing) === selectedListingId
            ? { ...listing, listingStatus: result.summary.listingStatus }
            : listing),
        } : current);
      }
    } catch (error) {
      if (error?.name !== 'AbortError' && !signal?.aborted) setBidError(getErrorMessage(error, 'Could not load bid history.'));
    } finally {
      if (!signal?.aborted) setBidLoading(false);
    }
  }, [selectedListingId, bidPage]);

  useEffect(() => {
    if (!selectedListingId) return undefined;
    const controller = new AbortController();
    void loadBidHistory({ signal: controller.signal });
    return () => controller.abort();
  }, [loadBidHistory, selectedListingId, bidRefreshKey]);

  usePolling(loadBidHistory, { intervalMs: 10000, enabled: canPollSelectedListing });

  useEffect(() => {
    if (!receiptPaymentId) return undefined;
    const controller = new AbortController();
    let active = true;
    setReceipt(null);
    setReceiptError('');
    setReceiptLoading(true);
    fetchAdminPaymentReceipt(receiptPaymentId, { signal: controller.signal })
      .then((result) => { if (active) setReceipt(result); })
      .catch((error) => { if (active && error?.name !== 'AbortError') setReceiptError(getErrorMessage(error, 'Could not load payment receipt.')); })
      .finally(() => { if (active) setReceiptLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [receiptPaymentId]);

  useEffect(() => {
    if (!releasePassListingId) return undefined;
    const controller = new AbortController();
    let active = true;
    setReleasePass(null);
    setReleasePassError('');
    setReleasePassLoading(true);
    fetchAdminListingReleasePass(releasePassListingId, { signal: controller.signal })
      .then((result) => { if (active) setReleasePass(result); })
      .catch((error) => { if (active && error?.name !== 'AbortError') setReleasePassError(getErrorMessage(error, 'Could not load release pass.')); })
      .finally(() => { if (active) setReleasePassLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [releasePassListingId]);

  const bidDisplayRows = useMemo(() => bidData.map((bid, index) => ({
    key: `${selectedListingId}-${bid.bidId ?? bid.bid_id ?? index}`,
    amount: bid.bidAmount ?? bid.bid_amount ?? bid.amount,
    createdAt: bid.bidTime ?? bid.bid_time ?? bid.createdAt ?? bid.created_at,
    label: bid.bidderLabel ?? bid.anonymousLabel ?? bid.bidderRank ?? bid.rank,
  })), [bidData, selectedListingId]);

  function openAction(nextAction) {
    setAction(nextAction);
    setActionReason('');
    setActionEndTime('');
    setActionValidationError('');
    setOperationError('');
  }

  function closeAction() {
    if (mutating) return;
    setAction('');
    setActionReason('');
    setActionEndTime('');
    setActionValidationError('');
  }

  async function performSessionAction(event) {
    event.preventDefault();
    if (!session) return;
    const reasonRequired = ['return', 'suspend', 'extend', 'cancel'].includes(action);
    if (reasonRequired && !actionReason.trim()) {
      setActionValidationError('A non-empty reason is required.');
      return;
    }
    if (action === 'extend') {
      const error = validateExtendEndTime(toIsoTimestamp(actionEndTime), session.endTime);
      if (error) {
        setActionValidationError(error);
        return;
      }
    }
    if (action === 'resume' && controlState.resumeRequiresNewEndTime && !actionEndTime) {
      setActionValidationError('A new end time is required because the original end time has passed.');
      return;
    }
    if (action === 'resume' && actionEndTime && !Number.isFinite(Date.parse(actionEndTime))) {
      setActionValidationError('Enter a valid new end date and time.');
      return;
    }

    setMutating(true);
    setOperationError('');
    try {
      if (action === 'approve') await approveAdminSession(sessionId);
      if (action === 'return') await returnAdminSession(sessionId, actionReason);
      if (action === 'suspend') await suspendAdminSession(sessionId, actionReason);
      if (action === 'resume') await resumeAdminSession(sessionId, { newEndTime: toIsoTimestamp(actionEndTime), reason: actionReason });
      if (action === 'extend') await extendAdminSession(sessionId, { newEndTime: toIsoTimestamp(actionEndTime), reason: actionReason });
      if (action === 'cancel') await cancelAdminSession(sessionId, actionReason);
      const completedAction = {
        approve: 'approved',
        return: 'returned to draft',
        suspend: 'suspended',
        resume: 'resumed',
        extend: 'extended',
        cancel: 'cancelled',
      }[action];
      setNotice(`Session #${sessionId} ${completedAction} successfully.`);
      setAction('');
      setSessionRefreshKey((value) => value + 1);
      setParticipationRefreshKey((value) => value + 1);
    } catch (error) {
      setOperationError(getErrorMessage(error, 'Session action failed.'));
    } finally {
      setMutating(false);
    }
  }

  async function toggleMonitor() {
    setMutating(true);
    setOperationError('');
    try {
      if (isMonitoring) {
        await leaveSessionMonitor(sessionId);
        setMonitoringOverride(false);
        setNotice('You left session monitoring.');
      } else {
        await joinSessionMonitor(sessionId);
        setMonitoringOverride(true);
        setNotice('You joined session monitoring.');
      }
      setSessionRefreshKey((value) => value + 1);
    } catch (error) {
      setOperationError(getErrorMessage(error, 'Could not update monitor status.'));
    } finally {
      setMutating(false);
    }
  }

  async function confirmRefund(event) {
    event.preventDefault();
    if (!refundTarget || refundStatusOf(refundTarget) !== 'ELIGIBLE') return;
    setMutating(true);
    setOperationError('');
    try {
      await refundSessionDeposit(sessionId, bidderIdOf(refundTarget), refundReason);
      setNotice('Simulated ledger refund recorded in the application ledger.');
      setRefundTarget(null);
      setRefundReason('');
      setParticipationRefreshKey((value) => value + 1);
    } catch (error) {
      setOperationError(getErrorMessage(error, 'Could not record the simulated ledger refund.'));
    } finally {
      setMutating(false);
    }
  }

  async function verifyPass(event) {
    event.preventDefault();
    if (!releasePassCode.trim()) return;
    setPassVerificationLoading(true);
    setPassVerificationError('');
    setVerifiedPass(null);
    try {
      const result = await verifyAdminReleasePassCode(releasePassCode.trim());
      setVerifiedPass(result);
    } catch (error) {
      setPassVerificationError(getErrorMessage(error, 'Could not verify release pass code.'));
    } finally {
      setPassVerificationLoading(false);
    }
  }

  function actionTitle() {
    return ({
      approve: 'Approve session',
      return: 'Return session to Draft',
      suspend: 'Suspend live session',
      resume: 'Resume suspended session',
      extend: 'Extend session end time',
      cancel: 'Cancel session',
    })[action] ?? 'Session action';
  }

  return (
    <section className="portal-page admin-session-detail" aria-labelledby="admin-session-detail-title">
      <header className="page-header">
        <div>
          <p className="eyebrow">Admin workspace</p>
          <h1 id="admin-session-detail-title">Session #{sessionId}</h1>
        </div>
        <button type="button" className="btn btn--outline" onClick={() => setSessionRefreshKey((value) => value + 1)}>
          {sessionLoading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      <p className="admin-session-manual-note">Session state changes and overdue defaults are handled manually. Use Refresh to check for updates.</p>
      {notice ? <p className="alert alert--success" role="status">{notice}</p> : null}
      {operationError ? <p className="alert alert--error" role="alert">{operationError}</p> : null}
      {sessionLoading ? <p role="status">Loading session details…</p> : null}
      {sessionError ? <p className="alert alert--error" role="alert">{sessionError}</p> : null}

      {session ? (
        <>
          <section className="admin-reference-panel" aria-labelledby="session-controls-title">
            <h2 id="session-controls-title">Session lifecycle and incident controls</h2>
            <dl className="admin-session-metadata">
              <div><dt>Status</dt><dd>{session.sessionStatus}</dd></div>
              <div><dt>Start time</dt><dd>{formatDate(session.startTime)}</dd></div>
              <div><dt>End time</dt><dd>{formatDate(session.endTime)}</dd></div>
              <div><dt>Deposit</dt><dd>{displayValue(session.depositAmount)}</dd></div>
              <div><dt>Type</dt><dd>{displayValue(session.sessionType)}</dd></div>
              {session.returnReason ? <div><dt>Return reason</dt><dd>{session.returnReason}</dd></div> : null}
            </dl>
            <div className="admin-session-actions">
              {controlState.canApprove ? <button type="button" className="btn btn--primary" disabled={mutating} onClick={() => openAction('approve')}>Approve</button> : null}
              {controlState.canReturn ? <button type="button" className="btn btn--outline" disabled={mutating} onClick={() => openAction('return')}>Return to Draft</button> : null}
              {controlState.canMonitor ? <button type="button" className="btn btn--outline" disabled={mutating} onClick={toggleMonitor}>{isMonitoring ? 'Leave Monitor' : 'Join Monitor'}</button> : null}
              {controlState.canSuspend ? <button type="button" className="btn btn--outline" disabled={mutating} onClick={() => openAction('suspend')}>Suspend</button> : null}
              {controlState.canResume ? <button type="button" className="btn btn--primary" disabled={mutating} onClick={() => openAction('resume')}>Resume</button> : null}
              {controlState.canExtend ? <button type="button" className="btn btn--outline" disabled={mutating} onClick={() => openAction('extend')}>Extend</button> : null}
              {controlState.canCancel ? <button type="button" className="btn btn--danger" disabled={mutating} onClick={() => openAction('cancel')}>Cancel session</button> : null}
            </div>
            <p className="admin-session-manual-note">Approving, suspending, resuming, extending, and cancelling are explicit admin actions.</p>
          </section>

          <section className="admin-reference-panel" aria-labelledby="session-listings-title">
            <h2 id="session-listings-title">Listings and bid history</h2>
            {listings.length === 0 ? <p>No listings are attached to this session.</p> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Listing</th><th>Lot</th><th>Status</th><th>Starting price</th><th>Actions</th></tr></thead>
                  <tbody>
                    {listings.map((listing) => {
                      const listingId = listingIdOf(listing);
                      return (
                        <tr key={listingId}>
                          <td>#{listingId}</td>
                          <td>{displayValue(listing.lotId ?? listing.lot_id)}</td>
                          <td>{listingStatusOf(listing)}</td>
                          <td>{displayValue(listing.startingPrice ?? listing.starting_price)}</td>
                          <td className="admin-session-actions">
                            <button type="button" className="btn btn--outline btn--sm" onClick={() => { setSelectedListingId(listingId); setBidPage(1); setBidError(''); }}>Bid history</button>
                            <button type="button" className="btn btn--outline btn--sm" onClick={() => setReleasePassListingId(listingId)}>Inspect release pass</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {selectedListing ? (
            <section className="admin-reference-panel" aria-labelledby="bid-history-title">
              <div className="admin-reference-heading">
                <h2 id="bid-history-title">Anonymized bid history — listing #{selectedListingId}</h2>
                <button type="button" className="btn btn--outline" onClick={() => setBidRefreshKey((value) => value + 1)} disabled={bidLoading}>Refresh bids</button>
              </div>
              <p className="admin-session-manual-note">Bidder identities are not shown. Automatic refresh runs only while both this session and listing are LIVE and the page is visible.</p>
              {bidSummary ? <p>Highest bid: {displayValue(bidSummary.highestBidAmount)} · Next minimum: {displayValue(bidSummary.minimumNextBid)} · {displayValue(bidSummary.bidCount)} bids</p> : null}
              {bidLoading ? <p role="status">Loading bid history…</p> : null}
              {bidError ? <p className="alert alert--error" role="alert">{bidError}</p> : null}
              {!bidLoading && !bidError && bidDisplayRows.length === 0 ? <p>No bids are recorded for this listing.</p> : null}
              {bidDisplayRows.length > 0 ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Bidder</th><th>Amount</th><th>Time</th></tr></thead>
                    <tbody>{bidDisplayRows.map((bid, index) => <tr key={bid.key}><td>{bid.label ? `Anonymous bidder ${bid.label}` : `Anonymous bidder ${index + 1}`}</td><td>{displayValue(bid.amount)}</td><td>{formatDate(bid.createdAt)}</td></tr>)}</tbody>
                  </table>
                </div>
              ) : null}
              <PaginationControls pagination={bidPagination} onPageChange={setBidPage} label="Bid history" />
            </section>
          ) : null}

          <section className="admin-reference-panel" aria-labelledby="participants-title">
            <div className="admin-reference-heading">
              <h2 id="participants-title">Participants and deposit ledger</h2>
              <label className="admin-field">Refund status
                <select value={refundStatusFilter} onChange={(event) => { setRefundStatusFilter(event.target.value); setParticipationPage(1); }}>
                  <option value="">All statuses</option>
                  {REFUND_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </label>
            </div>
            {participationLoading ? <p role="status">Loading participants…</p> : null}
            {participationError ? <p className="alert alert--error" role="alert">{participationError}</p> : null}
            {!participationLoading && !participationError && participations.length === 0 ? <p>No participants match this filter.</p> : null}
            {participations.length > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Bidder</th><th>Refund status</th><th>Payment</th><th>Amount</th><th>Actions</th></tr></thead>
                  <tbody>
                    {participations.map((row) => {
                      const payment = row.payment ?? null;
                      const paymentId = paymentIdOf(payment);
                      const status = refundStatusOf(row);
                      return (
                        <tr key={`${bidderIdOf(row)}-${row.sessionId ?? sessionId}`}>
                          <td>{row.bidderUsername ?? row.username ?? row.bidderEmail ?? row.email ?? `Bidder #${bidderIdOf(row)}`}</td>
                          <td>{status}</td>
                          <td>{payment ? `${displayValue(payment.paymentStatus ?? payment.payment_status)} · ${displayValue(payment.transactionReference ?? payment.transaction_reference)}` : '—'}</td>
                          <td>{payment ? displayValue(payment.amount) : '—'}</td>
                          <td className="admin-session-actions">
                            {paymentId ? <button type="button" className="btn btn--outline btn--sm" onClick={() => setReceiptPaymentId(String(paymentId))}>View Receipt</button> : null}
                            {status === 'ELIGIBLE' ? <button type="button" className="btn btn--danger btn--sm" onClick={() => { setOperationError(''); setRefundReason(''); setRefundTarget(row); }}>Refund Deposit</button> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
            <PaginationControls pagination={participationPagination} onPageChange={setParticipationPage} label="Participants" />
          </section>

          <section className="admin-reference-panel" aria-labelledby="release-pass-verification-title">
            <h2 id="release-pass-verification-title">Verify a release pass code</h2>
            <form className="admin-session-actions" onSubmit={verifyPass}>
              <label className="admin-field">Release pass code<input value={releasePassCode} onChange={(event) => setReleasePassCode(event.target.value)} required /></label>
              <button type="submit" className="btn btn--primary" disabled={passVerificationLoading || !releasePassCode.trim()}>{passVerificationLoading ? 'Verifying…' : 'Verify code'}</button>
            </form>
            {passVerificationError ? <p className="alert alert--error" role="alert">{passVerificationError}</p> : null}
            {verifiedPass ? <p role="status">Release pass verified: {displayValue(verifiedPass.code ?? verifiedPass.releasePassCode)} · {displayValue(verifiedPass.status ?? verifiedPass.listingStatus)}</p> : null}
          </section>
        </>
      ) : null}

      <ModalFrame open={Boolean(action)} onClose={closeAction} dismissible={!mutating} labelledBy="admin-session-action-title">
        <form className="admin-confirm-form" onSubmit={performSessionAction}>
          <h2 id="admin-session-action-title">{actionTitle()}</h2>
          {action === 'cancel' ? <p className="alert alert--error">Cancelling this session cancels active listings and makes held deposits eligible for refund.</p> : null}
          {action === 'resume' ? <p>{controlState.resumeRequiresNewEndTime ? 'The original end time has passed; enter a new future end time to resume.' : 'A new end time is optional while the current end time is still in the future.'}</p> : null}
          {['return', 'suspend', 'extend', 'cancel'].includes(action) ? <label className="admin-field">Reason (required)<textarea value={actionReason} onChange={(event) => setActionReason(event.target.value)} maxLength={500} /></label> : null}
          {['resume', 'extend'].includes(action) ? <label className="admin-field">New end time{action === 'extend' || controlState.resumeRequiresNewEndTime ? ' (required)' : ' (optional)'}<input type="datetime-local" value={actionEndTime} onChange={(event) => setActionEndTime(event.target.value)} /></label> : null}
          {actionValidationError ? <p className="alert alert--error" role="alert">{actionValidationError}</p> : null}
          {operationError ? <p className="alert alert--error" role="alert">{operationError}</p> : null}
          <div className="admin-session-actions">
            <button type="button" className="btn btn--outline" onClick={closeAction} disabled={mutating}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={mutating}>{mutating ? 'Saving…' : actionTitle()}</button>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(refundTarget)} onClose={() => { if (!mutating) setRefundTarget(null); }} dismissible={!mutating} labelledBy="refund-confirm-title">
        <form className="admin-confirm-form" onSubmit={confirmRefund}>
          <h2 id="refund-confirm-title">Simulated ledger refund</h2>
          <p>{REFUND_DISCLOSURE}</p>
          <p>Bidder #{bidderIdOf(refundTarget)} · only ELIGIBLE deposits can be refunded.</p>
          <label className="admin-field">Reason (optional)<textarea value={refundReason} onChange={(event) => setRefundReason(event.target.value)} maxLength={500} /></label>
          {operationError ? <p className="alert alert--error" role="alert">{operationError}</p> : null}
          <div className="admin-session-actions">
            <button type="button" className="btn btn--outline" onClick={() => setRefundTarget(null)} disabled={mutating}>Cancel</button>
            <button type="submit" className="btn btn--danger" disabled={mutating || refundStatusOf(refundTarget) !== 'ELIGIBLE'}>{mutating ? 'Recording…' : 'Confirm simulated ledger refund'}</button>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(receiptPaymentId)} onClose={() => { setReceiptPaymentId(''); setReceipt(null); }} labelledBy="admin-payment-receipt-title">
        <div className="admin-confirm-form">
          <h2 id="admin-payment-receipt-title">Payment receipt</h2>
          {receiptLoading ? <p role="status">Loading receipt…</p> : null}
          {receiptError ? <p className="alert alert--error" role="alert">{receiptError}</p> : null}
          {receipt ? <dl className="admin-session-metadata"><div><dt>Payment ID</dt><dd>{displayValue(receipt.paymentId ?? receipt.payment_id)}</dd></div><div><dt>Type</dt><dd>{displayValue(receipt.paymentType ?? receipt.payment_type)}</dd></div><div><dt>Status</dt><dd>{displayValue(receipt.paymentStatus ?? receipt.payment_status)}</dd></div><div><dt>Amount</dt><dd>{displayValue(receipt.amount)}</dd></div><div><dt>Reference</dt><dd>{displayValue(receipt.transactionReference ?? receipt.transaction_reference)}</dd></div><div><dt>Date</dt><dd>{formatDate(receipt.paymentDate ?? receipt.payment_date)}</dd></div></dl> : null}
          <button type="button" className="btn btn--outline" onClick={() => { setReceiptPaymentId(''); setReceipt(null); }}>Close</button>
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(releasePassListingId)} onClose={() => { setReleasePassListingId(''); setReleasePass(null); }} labelledBy="admin-release-pass-title">
        <div className="admin-confirm-form">
          <h2 id="admin-release-pass-title">Release pass — listing #{releasePassListingId}</h2>
          {releasePassLoading ? <p role="status">Loading release pass…</p> : null}
          {releasePassError ? <p className="alert alert--error" role="alert">{releasePassError}</p> : null}
          {releasePass ? <dl className="admin-session-metadata"><div><dt>Code</dt><dd>{displayValue(releasePass.code ?? releasePass.releasePassCode)}</dd></div><div><dt>Status</dt><dd>{displayValue(releasePass.status ?? releasePass.listingStatus)}</dd></div><div><dt>Issued</dt><dd>{formatDate(releasePass.issuedAt ?? releasePass.issued_at)}</dd></div></dl> : null}
          <button type="button" className="btn btn--outline" onClick={() => { setReleasePassListingId(''); setReleasePass(null); }}>Close</button>
        </div>
      </ModalFrame>
    </section>
  );
}
