import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { getErrorMessage } from '../api/client.js';
import {
  DEMO_MODE_BANNER,
  evaluateBidderEligibility,
  fetchAuctionSessions,
  fetchMyDeposits,
  fetchMyReleasePasses,
  fetchMyWins,
  isMockMode,
  isSelfOutbidConfirmationError,
  payForWin,
  placeBid,
  registerForSession,
  resolveEligibilityUser,
} from '../api/bidder.js';
import { BrowseAuctions } from '../components/bidder/BrowseAuctions.jsx';
import { RegistrationModal } from '../components/bidder/RegistrationModal.jsx';
import { BidModal } from '../components/bidder/BidModal.jsx';
import { PayModal } from '../components/bidder/PayModal.jsx';
import { WinsPaymentsTab } from '../components/bidder/WinsPaymentsTab.jsx';
import { ReleasePassesTab } from '../components/bidder/ReleasePassesTab.jsx';
import { DepositsTab } from '../components/bidder/DepositsTab.jsx';
import { formatMoney } from '../utils/format.js';

const TABS = [
  { id: 'browse', label: 'Browse Auctions' },
  { id: 'wins', label: 'My Wins & Payments' },
  { id: 'passes', label: 'Release Passes' },
  { id: 'deposits', label: 'Deposits' },
];

export function BidderDashboardPage() {
  const { user } = useAuth();

  // Browse state (search is debounced to avoid request spam).
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Data state.
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState('');
  const [wins, setWins] = useState([]);
  const [winsLoading, setWinsLoading] = useState(true);
  const [winsError, setWinsError] = useState('');
  const [passes, setPasses] = useState([]);
  const [passesLoading, setPassesLoading] = useState(true);
  const [passesError, setPassesError] = useState('');
  const [deposits, setDeposits] = useState([]);
  const [depositsLoading, setDepositsLoading] = useState(true);
  const [depositsError, setDepositsError] = useState('');

  // Tab and modal state.
  const [activeTab, setActiveTab] = useState('browse');

  // In live mode only fetch a secondary tab's data after it has been visited;
  // the backend does not implement those endpoints yet.
  const mockMode = isMockMode();
  const [visitedTabs, setVisitedTabs] = useState(() => new Set(['browse']));

  useEffect(() => {
    setVisitedTabs(new Set(['browse']));
  }, [user?.userId]);

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  const loadWins = mockMode || visitedTabs.has('wins');
  const loadPasses = mockMode || visitedTabs.has('passes');
  const loadDeposits = mockMode || visitedTabs.has('deposits');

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

  // Bumped after any mutation so every section reloads through its own
  // cancellation-safe effect instead of an imperative reloadAll().
  const [refreshTick, setRefreshTick] = useState(0);
  const triggerRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  // Debounce the search input before it reaches the API adapter.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load sessions whenever the (debounced) search or status filter changes.
  useEffect(() => {
    let cancelled = false;
    setSessionsLoading(true);
    fetchAuctionSessions({ search, status: statusFilter })
      .then((data) => {
        if (cancelled) return;
        setSessions(data);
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
    };
  }, [search, statusFilter, user?.userId, refreshTick]);

  // Load wins, release passes and deposits independently so a missing
  // backend endpoint only affects its own section. Each effect is keyed
  // to the signed-in user and invalidates stale responses on change.
  useEffect(() => {
    if (!loadWins) {
      setWinsLoading(false);
      return undefined;
    }
    let cancelled = false;
    setWinsLoading(true);
    fetchMyWins()
      .then((data) => {
        if (!cancelled) {
          setWins(data);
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
    };
  }, [user?.userId, refreshTick, loadWins]);

  useEffect(() => {
    if (!loadPasses) {
      setPassesLoading(false);
      return undefined;
    }
    let cancelled = false;
    setPassesLoading(true);
    fetchMyReleasePasses()
      .then((data) => {
        if (!cancelled) {
          setPasses(data);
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
    };
  }, [user?.userId, refreshTick, loadPasses]);

  useEffect(() => {
    if (!loadDeposits) {
      setDepositsLoading(false);
      return undefined;
    }
    let cancelled = false;
    setDepositsLoading(true);
    fetchMyDeposits()
      .then((data) => {
        if (!cancelled) {
          setDeposits(data);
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
    };
  }, [user?.userId, refreshTick, loadDeposits]);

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
    ? wins.find((win) => win.winId === payRequest.winId) || null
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
        setBidError(err.message || 'Unable to place bid.');
      }
    } finally {
      setBidSubmitting(false);
    }
  }

  async function handlePaySubmit(details) {
    if (!payTarget || !user) return;
    setPaySubmitting(true);
    setPayError('');
    try {
      await payForWin(payTarget.winId, details);
      setPayRequest(null);
      triggerRefresh();
    } catch (err) {
      setPayError(getErrorMessage(err, 'Payment failed.'));
    } finally {
      setPaySubmitting(false);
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
            sessions={sessions}
            loading={sessionsLoading}
            error={sessionsError}
            search={searchInput}
            statusFilter={statusFilter}
            onSearchChange={setSearchInput}
            onStatusChange={setStatusFilter}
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
            onPayRequest={(winId) => {
              setPayError('');
              setPayRequest({ winId });
            }}
          />
        ) : null}

        {activeTab === 'passes' ? (
          <ReleasePassesTab passes={passes} loading={passesLoading} error={passesError} />
        ) : null}

        {activeTab === 'deposits' ? (
          <DepositsTab deposits={deposits} loading={depositsLoading} error={depositsError} />
        ) : null}
      </div>

      <RegistrationModal
        open={Boolean(registrationTarget)}
        onClose={closeRegistrationModal}
        session={registrationTarget}
        evaluation={registrationTarget ? eligibilityBySession[registrationTarget.sessionId] : null}
        submitting={registrationSubmitting}
        error={registrationError}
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

      {payTarget ? (
        <PayModal
          key={payTarget?.winId ?? 'pay-modal'}
          open
          onClose={closePayModal}
          win={payTarget}
          onSubmit={handlePaySubmit}
          submitting={paySubmitting}
          error={payError}
        />
      ) : null}
    </div>
  );
}
