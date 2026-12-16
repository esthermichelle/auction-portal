import { useEffect, useMemo, useState } from 'react';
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
  payForWin,
  placeBid,
  registerForSession,
  resolveEligibilityUser,
} from '../api/bidder.js';
import { BrowseAuctions } from '../components/bidder/BrowseAuctions.jsx';
import { RegistrationModal } from '../components/bidder/RegistrationModal.jsx';
import { BidModal } from '../components/bidder/BidModal.jsx';
import { formatMoney } from '../utils/format.js';
import { EgyptFlagStripe } from '../components/PortalBrand.jsx';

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
  const [winsError, setWinsError] = useState('');
  const [passes, setPasses] = useState([]);
  const [passesError, setPassesError] = useState('');
  const [deposits, setDeposits] = useState([]);
  const [depositsError, setDepositsError] = useState('');

  // Tab and modal state.
  const [activeTab, setActiveTab] = useState('browse');
  const [registrationSessionId, setRegistrationSessionId] = useState(null);
  const [registrationSubmitting, setRegistrationSubmitting] = useState(false);
  const [registrationError, setRegistrationError] = useState('');
  const [bidRequest, setBidRequest] = useState(null);
  const [bidSubmitting, setBidSubmitting] = useState(false);
  const [bidError, setBidError] = useState('');
  const [payRequest, setPayRequest] = useState(null);
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState('');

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
  }, [search, statusFilter]);

  // Load wins, release passes and deposits independently so a missing
  // backend endpoint only affects its own section.
  useEffect(() => {
    let cancelled = false;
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
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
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
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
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
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
  const paymentsDue = wins.filter(
    (win) => win.paymentStatus !== 'PAID',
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

  async function reloadAll() {
    try {
      const data = await fetchAuctionSessions({ search, status: statusFilter });
      setSessions(data);
      setSessionsError('');
    } catch (err) {
      setSessionsError(
        getErrorMessage(err, 'Could not reload auction sessions.'),
      );
    }
    try {
      const w = await fetchMyWins();
      setWins(w);
      setWinsError('');
    } catch (err) {
      setWinsError(getErrorMessage(err, 'Could not reload wins.'));
    }
    try {
      const p = await fetchMyReleasePasses();
      setPasses(p);
      setPassesError('');
    } catch (err) {
      setPassesError(getErrorMessage(err, 'Could not reload release passes.'));
    }
    try {
      const d = await fetchMyDeposits();
      setDeposits(d);
      setDepositsError('');
    } catch (err) {
      setDepositsError(getErrorMessage(err, 'Could not reload deposits.'));
    }
  }

  async function handleRegistrationConfirm() {
    if (!registrationTarget || !user) return;
    setRegistrationSubmitting(true);
    setRegistrationError('');
    try {
      await registerForSession(registrationTarget.sessionId, user);
      setRegistrationSessionId(null);
      await reloadAll();
    } catch (err) {
      setRegistrationError(
        getErrorMessage(err, 'Registration failed.'),
      );
    } finally {
      setRegistrationSubmitting(false);
    }
  }

  async function handleBidSubmit(amount) {
    if (!bidTarget?.listing || !user || !bidTarget.session) return;
    setBidSubmitting(true);
    setBidError('');
    try {
      const isSelfOutbid =
        Boolean(bidTarget.listing.isUserHighest) &&
        String(bidTarget.listing.highestBidderLabel ?? '') ===
          String(user.username ?? user.userId ?? '');
      await placeBid(
        bidTarget.session.sessionId,
        bidTarget.listing.listingId,
        amount,
        user,
        { confirmSelfOutbid: isSelfOutbid },
      );
      setBidRequest(null);
      setBidError('');
      await reloadAll();
    } catch (err) {
      setBidError(getErrorMessage(err, 'Bid failed.'));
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
      await reloadAll();
    } catch (err) {
      setPayError(getErrorMessage(err, 'Payment failed.'));
    } finally {
      setPaySubmitting(false);
    }
  }

  // --- Render ------------------------------------------------------------

  function handleTabKeyDown(event) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = TABS.findIndex((tab) => tab.id === activeTab);
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % TABS.length
        : (index - 1 + TABS.length) % TABS.length;
    setActiveTab(TABS[next].id);
  }

  return (
    <div className="bidder-dashboard">
      {isMockMode() ? (
        <div
          className="alert alert--success demo-mode-banner"
          role="status"
        >
          {DEMO_MODE_BANNER}{' '}
          Refreshing may reset simulated data.
        </div>
      ) : null}

      <EgyptFlagStripe />

      <section className="bidder-hero">
        <span className="bidder-hero__eyebrow">Bidder workspace</span>
        <h1 className="bidder-hero__title">Bidder Dashboard</h1>
        <p className="bidder-hero__subtitle">
          Browse auction sessions and listings, register for sessions,
          place bids, and track wins, payments, release passes and
          deposits.
        </p>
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
          </div>
          <div className="bidder-kpi">
            <span className="bidder-kpi__label">Deposits held</span>
            <span className="bidder-kpi__value">
              {heldDeposits.length} · {formatMoney(depositsHeldTotal)}
            </span>
          </div>
          <div className="bidder-kpi">
            <span className="bidder-kpi__label">Payments due</span>
            <span className="bidder-kpi__value is-warn">
              {paymentsDue.length} · {formatMoney(paymentsDueTotal)}
            </span>
          </div>
          <div className="bidder-kpi">
            <span className="bidder-kpi__label">Release passes</span>
            <span className="bidder-kpi__value">{passes.length}</span>
          </div>
        </div>
      </section>

      <section
        className={`eligibility-panel ${userEligible ? '' : 'is-blocked'}`}
        aria-label="Eligibility checks"
      >
        <div className="eligibility-panel__header">
          <h2 style={{ margin: 0 }}>Eligibility checks</h2>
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
              {check.passed ? '✓' : '✗'} {check.reason}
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
            search={search}
            statusFilter={statusFilter}
            onSearchChange={setSearchInput}
            onStatusChange={setStatusFilter}
            eligibilityBySession={eligibilityBySession}
            userEligible={userEligible}
            onRegisterRequest={setRegistrationSessionId}
            onBidRequest={(sessionId, listingId) => setBidRequest({ sessionId, listingId })}
          />
        ) : null}

        {activeTab === 'wins' ? (
          <section aria-label="My wins and payments">
            <h2>My Wins &amp; Payments</h2>
            {winsError ? (
              <div className="alert alert--error" role="alert">
                {winsError}
              </div>
            ) : null}
            {!winsError && wins.length === 0 ? (
              <div className="empty-card">No wins yet.</div>
            ) : null}
            {wins.map((win) => (
              <article key={win.winId} className="session-card">
                <header className="session-card__header">
                  <div>
                    <h3 className="session-card__title">{win.itemTitle}</h3>
                    <p className="session-card__sub">{win.sessionTitle}</p>
                  </div>
                  <span
                    className={`badge ${
                      win.paymentStatus === 'PAID'
                        ? 'badge--open'
                        : 'badge--warning'
                    }`}
                  >
                    {win.paymentStatus === 'PAID' ? 'Paid' : 'Awaiting payment'}
                  </span>
                </header>
                <dl className="release-pass__details">
                  <div>
                    <dt>Winning bid</dt>
                    <dd>{formatMoney(win.winningBid)}</dd>
                  </div>
                  <div>
                    <dt>Deposit applied</dt>
                    <dd>{formatMoney(win.depositApplied)}</dd>
                  </div>
                  <div>
                    <dt>Remaining balance</dt>
                    <dd>{formatMoney(win.balanceDue)}</dd>
                  </div>
                  <div>
                    <dt>Seller approval</dt>
                    <dd>{win.sellerApproval}</dd>
                  </div>
                  <div>
                    <dt>Payment deadline</dt>
                    <dd>{win.paymentDeadline}</dd>
                  </div>
                </dl>
                {win.sellerApproval === 'APPROVED' && win.paymentStatus !== 'PAID' ? (
                  <button
                    type="button"
                    className="btn btn--gold"
                    onClick={() => setPayRequest({ winId: win.winId })}
                  >
                    Pay Now
                  </button>
                ) : null}
              </article>
            ))}
          </section>
        ) : null}

        {activeTab === 'passes' ? (
          <section aria-label="Release passes">
            <h2>Release Passes</h2>
            {passesError ? (
              <div className="alert alert--error" role="alert">
                {passesError}
              </div>
            ) : null}
            {!passesError && passes.length === 0 ? (
              <div className="empty-card">No release passes.</div>
            ) : null}
            <div className="passes-grid">
              {passes.map((pass) => (
                <article key={pass.verificationCode} className="release-pass">
                  {isMockMode() ? (
                    <div className="demo-watermark" aria-hidden="true">
                      DEMO
                    </div>
                  ) : null}
                  <header className="release-pass__header">
                    <div className="release-pass__brand">
                      <h3 className="session-card__title">{pass.itemTitle}</h3>
                      <span className="release-pass__gov">{pass.issuingAuthority}</span>
                    </div>
                    <span
                      className={`badge ${
                        pass.status === 'ACTIVE' ? 'badge--open' : 'badge--closed'
                      }`}
                    >
                      {pass.status}
                    </span>
                  </header>
                  <dl className="release-pass__details">
                    <div>
                      <dt>Pass number</dt>
                      <dd>{pass.passNumber}</dd>
                    </div>
                    <div>
                      <dt>Verification code</dt>
                      <dd>{pass.verificationCode}</dd>
                    </div>
                    <div>
                      <dt>Session</dt>
                      <dd>{pass.sessionTitle}</dd>
                    </div>
                    <div>
                      <dt>Pickup location</dt>
                      <dd>{pass.pickupLocation}</dd>
                    </div>
                    <div>
                      <dt>Issue date</dt>
                      <dd>{pass.issueDate}</dd>
                    </div>
                    <div>
                      <dt>Expiration date</dt>
                      <dd>{pass.expirationDate}</dd>
                    </div>
                  </dl>
                  <footer className="release-pass__footer">
                    <span className="table-sub">This is a simulated release pass.</span>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm no-print"
                      onClick={() => window.print()}
                    >
                      Print
                    </button>
                  </footer>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {activeTab === 'deposits' ? (
          <section aria-label="Deposits">
            <h2>Deposits</h2>
            <div className="deposit-summary-row">
              <div className="deposit-stat">
                <span>Held deposits</span>
                <strong>{deposits.filter((d) => d.status === 'HELD').length}</strong>
              </div>
              <div className="deposit-stat">
                <span>Applied / eligible deposits</span>
                <strong>
                  {deposits.filter((d) => d.status === 'ELIGIBLE').length}
                </strong>
              </div>
              <div className="deposit-stat">
                <span>Refunded deposits</span>
                <strong>
                  {deposits.filter((d) => d.status === 'REFUNDED').length}
                </strong>
              </div>
              <div className="deposit-stat">
                <span>Forfeited deposits</span>
                <strong>
                  {deposits.filter((d) => d.status === 'FORFEITED').length}
                </strong>
              </div>
            </div>
            {depositsError ? (
              <div className="alert alert--error" role="alert">
                {depositsError}
              </div>
            ) : null}
            {!depositsError && deposits.length === 0 ? (
              <div className="empty-card">No deposits.</div>
            ) : null}
            {deposits.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Deposit ID</th>
                      <th>Session</th>
                      <th>Reference</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Last updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deposits.map((deposit) => (
                      <tr key={deposit.depositId}>
                        <td>{deposit.depositId}</td>
                        <td>{deposit.sessionId}</td>
                        <td>{deposit.reference}</td>
                        <td className="num">
                          {formatMoney(deposit.amount)}
                        </td>
                        <td>{deposit.status}</td>
                        <td>{deposit.lastUpdated}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      <RegistrationModal
        open={Boolean(registrationTarget)}
        onClose={() => setRegistrationSessionId(null)}
        session={registrationTarget}
        evaluation={registrationTarget ? eligibilityBySession[registrationTarget.sessionId] : null}
        submitting={registrationSubmitting}
        error={registrationError}
        onConfirm={handleRegistrationConfirm}
      />

      <BidModal
        key={bidRequest ? `${bidRequest.sessionId}-${bidRequest.listingId}` : 'none'}
        open={Boolean(bidTarget?.listing)}
        onClose={() => setBidRequest(null)}
        session={bidTarget?.session}
        listing={bidTarget?.listing}
        onSubmit={handleBidSubmit}
        submitting={bidSubmitting}
        error={bidError}
      />
    </div>
  );
}
