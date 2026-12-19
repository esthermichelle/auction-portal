import { useLotDetails } from '../components/LotPreview.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { getErrorMessage } from '../api/client.js';
import {
  DEMO_MODE_BANNER,
  evaluateBidderEligibility,
  canSettleInstallment,
  fetchAuctionSessions,
  fetchSessionParticipation,
  fetchPaymentDetail,
  fetchMyDeposits,
  fetchMyReleasePasses,
  fetchListingReleasePass,
  fetchMyWins,
  isMockMode,
  isSelfOutbidConfirmationError,
  payInstallment,
  normalizeParticipation,
  placeBid,
  registerForSession,
  resolveEligibilityUser,
  sessionsMatchFilters,
} from '../api/bidder.js';
import { BrowseAuctions } from '../components/bidder/BrowseAuctions.jsx';
import { RegistrationModal } from '../components/bidder/RegistrationModal.jsx';
import { BidModal } from '../components/bidder/BidModal.jsx';
import { PayModal } from '../components/bidder/PayModal.jsx';
import { WinsPaymentsTab } from '../components/bidder/WinsPaymentsTab.jsx';
import { ReleasePassesTab } from '../components/bidder/ReleasePassesTab.jsx';
import { DepositsTab } from '../components/bidder/DepositsTab.jsx';
import { ModalFrame } from '../components/bidder/ModalFrame.jsx';
import { formatMoney } from '../utils/format.js';

const TABS = [
  { id: 'browse', label: 'Browse Auctions' },
  { id: 'wins', label: 'My Wins & Payments' },
  { id: 'passes', label: 'Release Passes' },
  { id: 'deposits', label: 'Deposits' },
];

export function BidderDashboardPage() {
  const { user } = useAuth();

  // Search is filtered locally against the current server page.
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Each dashboard dataset is paginated and loads independently on mount.
  const [rawSessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState('');
  const [rawWins, setWins] = useState([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const [passes, setPasses] = useState([]);
  const details = useLotDetails(isMockMode() ? [] : [...passes.map(p => p.listingId), ...rawSessions.flatMap(s => (s.items ?? []).map(l => l.listingId)), ...rawWins.map(w => w.listingId)], refreshTick);
  const sessions = useMemo(() => rawSessions.map(s => ({ ...s, items: (s.items ?? []).map(l => {
    const d = details[l.listingId];
    return d ? { ...l, title: d.name || l.title, photo: d.photo, photos: d.photos, yard: d.yard,
      highestBid: Number(d.summary?.highestBidAmount ?? l.highestBid),
      bidCount: Number(d.summary?.bidCount ?? l.bidCount) } : l;
  }) })), [rawSessions, details]);
  const wins = useMemo(() => rawWins.map(w => ({ ...w, itemTitle: details[w.listingId]?.name || w.itemTitle })), [rawWins, details]);
  const [winsLoading, setWinsLoading] = useState(true);
  const [winsError, setWinsError] = useState('');

  const [passesLoading, setPassesLoading] = useState(true);
  const [passesError, setPassesError] = useState('');
  const [passDetails, setPassDetails] = useState({});
  const [passDetailLoading, setPassDetailLoading] = useState({});
  const [passDetailErrors, setPassDetailErrors] = useState({});
  const [deposits, setDeposits] = useState([]);
  const [depositsLoading, setDepositsLoading] = useState(true);
  const [depositsError, setDepositsError] = useState('');
  const [sessionPagination, setSessionPagination] = useState(null);
  const [winsPagination, setWinsPagination] = useState(null);
  const [passesPagination, setPassesPagination] = useState(null);
  const [depositsPagination, setDepositsPagination] = useState(null);
  const [pages, setPages] = useState({ sessions: 1, wins: 1, passes: 1, deposits: 1 });

  // Tab and modal state.
  const [activeTab, setActiveTab] = useState('browse');

  const loadWins = true;
  const loadPasses = true;
  const loadDeposits = true;

  const [registrationSessionId, setRegistrationSessionId] = useState(null);
  const [registrationSubmitting, setRegistrationSubmitting] = useState(false);
  const [registrationError, setRegistrationError] = useState('');
  const [bidRequest, setBidRequest] = useState(null);
  const [bidSubmitting, setBidSubmitting] = useState(false);
  const [bidError, setBidError] = useState('');
  const [selfOutbidRequired, setSelfOutbidRequired] = useState(false);
  const [payRequest, setPayRequest] = useState(null);
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState('');

  // Bumped after any mutation so every section reloads through its own
  // cancellation-safe effect instead of an imperative reloadAll().

  const triggerRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  // Fetch a server page; search and status filters are applied to this page.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setSessionsLoading(true);
    fetchAuctionSessions({ page: pages.sessions, limit: 20, signal: controller.signal })
      .then(async (result) => {
        const sessionsWithParticipation = await Promise.all(result.data.map(async (session) => {
          try {
            const rawParticipation = await fetchSessionParticipation(session.sessionId, { signal: controller.signal });
            const participation = normalizeParticipation(rawParticipation);
            if (!participation) return session;
            return {
              ...session,
              registered: true,
              depositStatus: participation.refundStatus,
              depositPaymentStatus: participation.paymentStatus ?? (isMockMode() ? 'PAID' : null),
            };
          } catch {
            return session;
          }
        }));
        if (cancelled) return;
        setSessions(sessionsWithParticipation);
        setSessionPagination(result.pagination);
        setSessionsError('');
      })
      .catch((err) => {
        if (cancelled) return;
        setSessions([]);
        setSessionsError(
          getErrorMessage(err, 'Could not load auction sessions.'),
        );
      })
      .finally(() => {
        if (!cancelled) setSessionsLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [pages.sessions, user?.userId, refreshTick]);

  // Load wins, release passes and deposits independently so a missing
  // backend endpoint only affects its own section. Each effect is keyed
  // to the signed-in user and invalidates stale responses on change.
  useEffect(() => {
    if (!loadWins) {
      setWinsLoading(false);
      return undefined;
    }
    let cancelled = false;
    const controller = new AbortController();
    setWinsLoading(true);
    fetchMyWins({ page: pages.wins, limit: 20, signal: controller.signal })
      .then((result) => {
        if (!cancelled) {
          setWins(result.data);
          setWinsPagination(result.pagination);
          setWinsError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setWins([]);
          setWinsError(
            getErrorMessage(err, 'Could not load your wins.'),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setWinsLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [user?.userId, refreshTick, loadWins, pages.wins]);

  useEffect(() => {
    if (!loadPasses) {
      setPassesLoading(false);
      return undefined;
    }
    let cancelled = false;
    const controller = new AbortController();
    setPassesLoading(true);
    fetchMyReleasePasses({ page: pages.passes, limit: 20, signal: controller.signal })
      .then((result) => {
        if (!cancelled) {
          setPasses(result.data);
          setPassesPagination(result.pagination);
          setPassesError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPasses([]);
          setPassesError(
            getErrorMessage(err, 'Could not load release passes.'),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setPassesLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [user?.userId, refreshTick, loadPasses, pages.passes]);

  useEffect(() => {
    if (!loadDeposits) {
      setDepositsLoading(false);
      return undefined;
    }
    let cancelled = false;
    const controller = new AbortController();
    setDepositsLoading(true);
    fetchMyDeposits({ page: pages.deposits, limit: 20, signal: controller.signal })
      .then((result) => {
        if (!cancelled) {
          setDeposits(result.data);
          setDepositsPagination(result.pagination);
          setDepositsError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDeposits([]);
          setDepositsError(
            getErrorMessage(err, 'Could not load deposits.'),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setDepositsLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [user?.userId, refreshTick, loadDeposits, pages.deposits]);

  // Eligibility: user-level (no session) plus per-session evaluations.
  const userEvaluation = useMemo(
    () => evaluateBidderEligibility(resolveEligibilityUser(user), null),
    [user],
  );

  const eligibilityBySession = useMemo(() => {
    const map = {};
    for (const session of sessions) {
      map[session.sessionId] = evaluateBidderEligibility(
        resolveEligibilityUser(user),
        session,
      );
    }
    return map;
  }, [sessions, user]);

  const userEligible = Boolean(userEvaluation.eligible);
  const filteredSessions = useMemo(
    () => sessionsMatchFilters(sessions, { search: searchInput, status: statusFilter }),
    [sessions, searchInput, statusFilter],
  );

  // Derived KPIs.
  const heldDeposits = deposits.filter((deposit) => deposit.status === 'HELD');
  const depositsHeldTotal = heldDeposits.reduce(
    (sum, deposit) => sum + Number(deposit.amount || 0),
    0,
  );
  // Only seller-approved unpaid wins are actually payable now; pending
  // approvals are not counted as immediately due.
  const paymentsDue = wins.filter(
    (win) => win.sellerApproval === 'APPROVED' && win.paymentStatus !== 'PAID',
  );
  const paymentsDueTotal = paymentsDue.reduce(
    (sum, win) => sum + Number(win.balanceDue || 0),
    0,
  );

  // Modal targets.
  const registrationTarget = registrationSessionId
    ? sessions.find((session) => session.sessionId === registrationSessionId) || null
    : null;
  const bidTarget = useMemo(() => {
    if (!bidRequest) return null;
    const session = sessions.find(
      (item) => item.sessionId === bidRequest.sessionId,
    );
    const listing = (session?.items || []).find(
      (item) =>
        String(item.listingId) === String(bidRequest.listingId) ||
        String(item.itemId) === String(bidRequest.listingId),
    );
    return { session, listing };
  }, [bidRequest, sessions]);

  const payTarget = payRequest
    ? wins.flatMap((win) => (win.installments || []).map((installment) => ({ win, installment })))
        .find(({ installment }) => installment.paymentId === payRequest.paymentId) || null
    : null;

  // --- Actions -----------------------------------------------------------

  async function handleRegistrationConfirm() {
    if (!registrationTarget || !user) return;
    setRegistrationSubmitting(true);
    setRegistrationError('');
    try {
      await registerForSession(registrationTarget.sessionId, user);
      setRegistrationSessionId(null);
      triggerRefresh();
    } catch (err) {
      setRegistrationError(
        getErrorMessage(err, 'Registration failed.'),
      );
    } finally {
      setRegistrationSubmitting(false);
    }
  }

  function closeRegistrationModal() {
    if (registrationSubmitting) return;
    setRegistrationSessionId(null);
    setRegistrationError('');
  }

  function closeBidModal() {
    if (bidSubmitting) return;
    setBidRequest(null);
    setBidError('');
    setSelfOutbidRequired(false);
  }

  function closePayModal() {
    if (paySubmitting) return;
    setPayRequest(null);
    setPayError('');
  }

  async function handleBidSubmit(amount, options = {}) {
    if (!bidTarget?.listing || !user || !bidTarget.session) return;
    setBidSubmitting(true);
    setBidError('');
    try {
      await placeBid(
        bidTarget.session.sessionId,
        bidTarget.listing.listingId,
        amount,
        user,
        { confirmSelfOutbid: Boolean(options.confirmSelfOutbid) },
      );
      setBidRequest(null);
      setBidError('');
      setSelfOutbidRequired(false);
      triggerRefresh();
    } catch (err) {
      if (isSelfOutbidConfirmationError(err)) {
        setSelfOutbidRequired(true);
        setBidError(
          err.message || 'Confirm before raising your own highest bid.',
        );
      } else {
        setBidError(getErrorMessage(err, 'Unable to place bid.'));
      }
    } finally {
      setBidSubmitting(false);
    }
  }

  async function handlePaySubmit(details) {
    if (!payTarget || !user || !canSettleInstallment(user, payTarget.installment)) return;
    setPaySubmitting(true);
    setPayError('');
    try {
      await payInstallment(payTarget.installment.paymentId);
      setPayRequest(null);
      setPayError('Simulated payment recorded in the ledger. No real bank/card transfer occurred.');
      triggerRefresh();
    } catch (err) {
      setPayError(getErrorMessage(err, 'Payment failed.'));
    } finally {
      setPaySubmitting(false);
    }
  }

  async function handleReceiptRequest(paymentId) {
    setReceiptLoading(true);
    setReceiptError('');
    setReceipt(null);
    try {
      const detail = await fetchPaymentDetail(paymentId);
      setReceipt(detail);
    } catch (error) {
      setReceiptError(getErrorMessage(error, 'Could not load payment receipt.'));
    } finally {
      setReceiptLoading(false);
    }
  }

  async function handlePassDetailRequest(listingId) {
    setPassDetailLoading((current) => ({ ...current, [listingId]: true }));
    setPassDetailErrors((current) => ({ ...current, [listingId]: '' }));
    try {
      const detail = await fetchListingReleasePass(listingId);
      setPassDetails((current) => ({ ...current, [listingId]: detail }));
    } catch (error) {
      setPassDetailErrors((current) => ({
        ...current,
        [listingId]: getErrorMessage(error, 'Could not load release pass details.'),
      }));
    } finally {
      setPassDetailLoading((current) => ({ ...current, [listingId]: false }));
    }
  }

  // --- Render ------------------------------------------------------------

  function handleTabKeyDown(event) {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    // In RTL the arrow direction that moves "next" is reversed.
    const rtl =
      getComputedStyle(event.currentTarget).direction === 'rtl';
    const index = TABS.findIndex((tab) => tab.id === activeTab);
    let next;
    if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = TABS.length - 1;
    } else {
      const forward =
        rtl ? event.key === 'ArrowLeft' : event.key === 'ArrowRight';
      next = forward
        ? (index + 1) % TABS.length
        : (index - 1 + TABS.length) % TABS.length;
    }
    setActiveTab(TABS[next].id);
    // Roving tabindex: the newly selected tab receives focus.
    requestAnimationFrame(() => {
      document.getElementById(`tab-${TABS[next].id}`)?.focus();
    });
  }

  return (
    <div className="bidder-dashboard">
      {isMockMode() ? (
        <div
          className="alert alert--info demo-mode-banner"
          role="status"
        >
          {DEMO_MODE_BANNER}{' '}
          Refreshing may reset simulated data.
        </div>
      ) : null}

      <section className="bidder-hero">
        <div>
          <h1 className="bidder-hero__title">Bidder Dashboard</h1>
          <p className="bidder-hero__subtitle">
            Your auction sessions, deposits, wins and release passes
            for government asset sales
          </p>
        </div>
        <div className="bidder-kpi-grid">
          <div className="bidder-kpi">
            <span className="bidder-kpi__label">Account eligibility</span>
            <span
              className={`bidder-kpi__value ${
                userEligible ? 'is-ok' : 'is-warn'
              }`}
            >
              {userEligible ? 'Eligible' : 'Blocked'}
            </span>
            <span className="bidder-kpi__meta">
              {userEligible ? 'All checks below pass' : 'One or more checks fail below'}
            </span>
          </div>
          <div className="bidder-kpi">
            <span className="bidder-kpi__label">Deposits held</span>
            <span className="bidder-kpi__value">
              {loadDeposits ? formatMoney(depositsHeldTotal) : '—'}
            </span>
            <span className="bidder-kpi__meta">
              {loadDeposits ? `${heldDeposits.length} held` : 'Open tab to load'}
            </span>
          </div>
          <div className="bidder-kpi">
            <span className="bidder-kpi__label">Payments due</span>
            <span
              className={`bidder-kpi__value ${
                paymentsDue.length ? 'is-warn' : ''
              }`}
            >
              {loadWins ? formatMoney(paymentsDueTotal) : '—'}
            </span>
            <span className="bidder-kpi__meta">
              {loadWins ? `${paymentsDue.length} approved & unpaid` : 'Open tab to load'}
            </span>
          </div>
          <div className="bidder-kpi">
            <span className="bidder-kpi__label">Release passes</span>
            <span className="bidder-kpi__value">{loadPasses ? passes.length : '—'}</span>
            <span className="bidder-kpi__meta">
              {loadPasses ? 'issued to this account' : 'Open tab to load'}
            </span>
          </div>
        </div>
      </section>

      <section
        className={`eligibility-panel ${userEligible ? '' : 'is-blocked'}`}
        aria-label="Eligibility checks"
      >
        <div className="eligibility-panel__header">
          <h2>Eligibility checks</h2>
          <span>
            {userEligible
              ? 'You meet the requirements for this account.'
              : 'Some checks are failing.'}
          </span>
        </div>
        <ul className="eligibility-list">
          {userEvaluation.checks.map((check) => (
            <li
              key={check.key}
              className={check.passed ? 'is-pass' : 'is-fail'}
            >
              <span className="eligibility-check" aria-hidden="true">
                {check.passed ? '✓' : '✗'}
              </span>
              <span className="visually-hidden">
                {check.passed ? 'Passed: ' : 'Failed: '}
              </span>
              {check.reason}
            </li>
          ))}
        </ul>
      </section>

      <nav
        className="bidder-tabs"
        role="tablist"
        aria-label="Bidder dashboard sections"
        onKeyDown={handleTabKeyDown}
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`tabpanel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            className={`bidder-tab ${activeTab === tab.id ? 'is-active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div
        role="tabpanel"
        id={`tabpanel-${activeTab}`}
        aria-labelledby={`tab-${activeTab}`}
      >
        {activeTab === 'browse' ? (
          <BrowseAuctions
            sessions={filteredSessions}
            loading={sessionsLoading}
            error={sessionsError}
            search={searchInput}
            statusFilter={statusFilter}
            onSearchChange={setSearchInput}
            onStatusChange={setStatusFilter}
            pagination={sessionPagination}
            onPageChange={(page) => setPages((current) => ({ ...current, sessions: page }))}
            eligibilityBySession={eligibilityBySession}
            userEligible={userEligible}
            onRegisterRequest={(sessionId) => {
              setRegistrationError('');
              setRegistrationSessionId(sessionId);
            }}
            onBidRequest={(sessionId, listingId) => {
              setBidError('');
              setSelfOutbidRequired(false);
              setBidRequest({ sessionId, listingId });
            }}
          />
        ) : null}

        {activeTab === 'wins' ? (
          <WinsPaymentsTab
            wins={wins}
            loading={winsLoading}
            error={winsError}
            onInstallmentPayRequest={(paymentId) => { setPayError(''); setPayRequest({ paymentId }); }}
            onReceiptRequest={handleReceiptRequest}
            canSettle={(installment) => canSettleInstallment(user, installment)}
            readOnly={user?.accountStatus === 'DEFAULTED'}
            pagination={winsPagination}
            onPageChange={(page) => setPages((current) => ({ ...current, wins: page }))}
          />
        ) : null}

        {activeTab === 'passes' ? (
          <ReleasePassesTab
            passes={passes.map((pass) => ({ ...pass, itemTitle: details[pass.listingId]?.name || pass.itemTitle,
              pickupLocation: details[pass.listingId]?.pickup || pass.pickupLocation,
              issuingAuthority: pass.issuingAuthority || (pass.sellerId ? 'Seller #' + pass.sellerId : undefined),
              ...(passDetails[pass.listingId] || {}) }))}
            loading={passesLoading}
            error={passesError}
            pagination={passesPagination}
            onPageChange={(page) => setPages((current) => ({ ...current, passes: page }))}
            onLoadDetails={handlePassDetailRequest}
            detailLoading={passDetailLoading}
            detailErrors={passDetailErrors}
          />
        ) : null}

        {activeTab === 'deposits' ? (
          <DepositsTab deposits={deposits} loading={depositsLoading} error={depositsError} pagination={depositsPagination} onPageChange={(page) => setPages((current) => ({ ...current, deposits: page }))} />
        ) : null}
      </div>

      <RegistrationModal
        open={Boolean(registrationTarget)}
        onClose={closeRegistrationModal}
        session={registrationTarget}
        evaluation={registrationTarget ? eligibilityBySession[registrationTarget.sessionId] : null}
        submitting={registrationSubmitting}
        error={registrationError}
        readOnly={user?.accountStatus === 'DEFAULTED'}
        onConfirm={handleRegistrationConfirm}
      />

      <BidModal
        key={bidRequest ? `${bidRequest.sessionId}-${bidRequest.listingId}` : 'none'}
        open={Boolean(bidTarget?.listing)}
        onClose={closeBidModal}
        listing={bidTarget?.listing}
        onSubmit={handleBidSubmit}
        submitting={bidSubmitting}
        error={bidError}
        requireSelfOutbidConfirm={selfOutbidRequired}
      />

      {payError && !payRequest ? <p className="alert alert--info" role="status">{payError}</p> : null}
      {payTarget ? (
        <PayModal
          key={payTarget.installment.paymentId}
          open
          onClose={closePayModal}
          win={payTarget.win}
          installment={payTarget.installment}
          onSubmit={handlePaySubmit}
          submitting={paySubmitting}
          error={payError}
        />
      ) : null}
      <ModalFrame
        open={Boolean(receipt || receiptLoading || receiptError)}
        onClose={() => { setReceipt(null); setReceiptError(''); }}
        labelledBy="receipt-title"
      >
            <h2 id="receipt-title">Payment receipt details</h2>
            {receiptLoading ? <p>Loading receipt…</p> : null}
            {receiptError ? <p className="alert alert--error" role="alert">{receiptError}</p> : null}
            {receipt ? <pre>{JSON.stringify(receipt, null, 2)}</pre> : null}
            <p>Simulated payment ledger record.</p>
            <button type="button" className="btn btn--outline" onClick={() => { setReceipt(null); setReceiptError(''); }}>Close</button>
      </ModalFrame>
    </div>
  );
}

