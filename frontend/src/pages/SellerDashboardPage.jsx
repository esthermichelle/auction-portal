import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchManagedSessions,
  fetchSellerLots,
  isSellerMockMode,
  loadListingReleasePass,
  SELLER_DEMO_MODE_BANNER,
} from '../api/seller.js';
import { getErrorMessage } from '../api/client.js';
import { LotFormModal } from '../components/seller/LotFormModal.jsx';
import { PendingApprovalsTab } from '../components/seller/PendingApprovalsTab.jsx';
import { ReleasePassesTab } from '../components/seller/ReleasePassesTab.jsx';
import { SellerLotsTab } from '../components/seller/SellerLotsTab.jsx';
import { SellerSessionsTab } from '../components/seller/SellerSessionsTab.jsx';
import { SessionFormModal } from '../components/seller/SessionFormModal.jsx';

const tabs = [
  { id: 'lots', label: 'Lots & Inventory' },
  { id: 'sessions', label: 'Auction Sessions' },
  { id: 'approvals', label: 'Pending Approvals' },
  { id: 'passes', label: 'Release Passes' },
];

function getPaidListings(sessions) {
  return sessions.flatMap((session) => session.listings
    .filter((listing) => listing.listingStatus === 'PAID')
    .map((listing) => ({ ...listing, sessionId: session.sessionId })));
}

export function SellerDashboardPage() {
  const [lots, setLots] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [passByListing, setPassByListing] = useState({});
  const [passRetryKey, setPassRetryKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeTab, setActiveTab] = useState('lots');
  const [createLot, setCreateLot] = useState(false);
  const [createSession, setCreateSession] = useState(false);
  const tabRefs = useRef({});

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const reload = useCallback(async ({ signal, isActive = () => true } = {}) => {
    setLoading(true);
    setError('');
    const [lotResult, sessionResult] = await Promise.allSettled([
      fetchSellerLots({ signal }),
      fetchManagedSessions({ signal }),
    ]);
    if (!isActive() || signal?.aborted) return;
    if (lotResult.status === 'fulfilled') setLots(lotResult.value);
    if (sessionResult.status === 'fulfilled') setSessions(sessionResult.value);
    const failures = [lotResult, sessionResult].filter((result) => result.status === 'rejected');
    if (failures.length) {
      setError(failures.map((result) => getErrorMessage(result.reason, 'Could not load seller data.')).join(' '));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void reload({ signal: controller.signal, isActive: () => !controller.signal.aborted });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    let active = true;
    const paidListings = getPaidListings(sessions);
    setPassByListing(Object.fromEntries(paidListings.map((listing) => [
      listing.listingId,
      { status: 'loading' },
    ])));
    Promise.all(paidListings.map(async (listing) => [
      listing.listingId,
      await loadListingReleasePass(listing.listingId),
    ])).then((results) => {
      if (active) setPassByListing(Object.fromEntries(results));
    });
    return () => { active = false; };
  }, [sessions, passRetryKey]);

  function onTabKeyDown(event, index) {
    const rtl = document.documentElement.dir === 'rtl' ||
      getComputedStyle(document.documentElement).direction === 'rtl';
    let nextIndex = null;
    if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    else if (event.key === 'ArrowRight') nextIndex = (index + (rtl ? -1 : 1) + tabs.length) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index + (rtl ? 1 : -1) + tabs.length) % tabs.length;
    if (nextIndex !== null) {
      event.preventDefault();
      setActiveTab(tabs[nextIndex].id);
      tabRefs.current[tabs[nextIndex].id]?.focus();
    }
  }

  const paidListings = getPaidListings(sessions);
  const awaitingPass = paidListings.filter((listing) => passByListing[listing.listingId]?.status === 'missing').length;
  const available = lots.filter((lot) => lot.lotStatus === 'AVAILABLE').length;
  const drafts = sessions.filter((session) => session.sessionStatus === 'DRAFT').length;
  const activeSessions = sessions.filter((session) => ['SCHEDULED', 'LIVE'].includes(session.sessionStatus)).length;
  const pending = sessions.filter((session) => session.sessionStatus === 'CLOSED')
    .flatMap((session) => session.listings)
    .filter((listing) => listing.listingStatus === 'PENDING_APPROVAL' && listing.approvalStatus === 'PENDING').length;

  return (
    <div className="seller-dashboard">
      {isSellerMockMode() ? <p className="seller-demo-banner" role="status">{SELLER_DEMO_MODE_BANNER}</p> : null}
      <header className="seller-hero">
        <div>
          <p className="seller-eyebrow">Seller workspace</p>
          <h1>Seller Dashboard</h1>
          <p>Manage inventory, prepare auctions and release paid lots.</p>
        </div>
        <div className="seller-hero-actions">
          <button type="button" className="btn btn--gold" onClick={() => setCreateLot(true)}>Create lot</button>
          <button type="button" className="btn btn--outline" onClick={() => setCreateSession(true)}>Create session</button>
        </div>
      </header>

      <section className="seller-kpis" aria-label="Seller overview">
        <article><span>Draft / Active Sessions</span><strong>{drafts} / {activeSessions}</strong></article>
        <article><span>Available Lots</span><strong>{available}</strong></article>
        <article><span>Pending Approvals</span><strong>{pending}</strong></article>
        <article><span>Paid Awaiting Release Pass</span><strong>{awaitingPass}</strong></article>
      </section>

      <div className="seller-search">
        <label htmlFor="seller-search">Search lots and sessions</label>
        <input id="seller-search" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Lot, yard, chassis, session…" />
      </div>

      <div className="seller-tabs" role="tablist" aria-label="Seller management" aria-orientation="horizontal">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => { tabRefs.current[tab.id] = element; }}
            id={`seller-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`seller-panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? <p role="alert" className="seller-error">{error} <button type="button" className="btn btn--outline btn--sm" onClick={() => reload()}>Retry</button></p> : null}
      {loading ? <p className="seller-loading" role="status">Loading seller records…</p> : null}

      <div id={`seller-panel-${activeTab}`} role="tabpanel" aria-labelledby={`seller-tab-${activeTab}`} tabIndex="0" className="seller-panel">
        {activeTab === 'lots' ? <SellerLotsTab lots={lots} sessions={sessions} search={debouncedSearch} onReload={reload} /> : null}
        {activeTab === 'sessions' ? <SellerSessionsTab lots={lots} sessions={sessions} search={debouncedSearch} onReload={reload} /> : null}
        {activeTab === 'approvals' ? <PendingApprovalsTab sessions={sessions} lots={lots} onReload={reload} /> : null}
        {activeTab === 'passes' ? <ReleasePassesTab
          sessions={sessions}
          lots={lots}
          passByListing={passByListing}
          onReload={reload}
          onRetryPass={() => setPassRetryKey((key) => key + 1)}
        /> : null}
      </div>

      <LotFormModal open={createLot} onClose={() => setCreateLot(false)} onSaved={reload} />
      <SessionFormModal open={createSession} onClose={() => setCreateSession(false)} onSaved={reload} />
    </div>
  );
}
