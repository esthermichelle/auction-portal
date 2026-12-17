import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchListingReleasePass, fetchManagedSessions, fetchSellerLots, isSellerMockMode, SELLER_DEMO_MODE_BANNER } from '../api/seller.js';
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

export function SellerDashboardPage() {
  const [lots, setLots] = useState([]); const [sessions, setSessions] = useState([]);
  const [passByListing, setPassByListing] = useState({}); const [passError, setPassError] = useState('');
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [searchInput, setSearchInput] = useState(''); const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeTab, setActiveTab] = useState('lots'); const [createLot, setCreateLot] = useState(false); const [createSession, setCreateSession] = useState(false);
  const tabRefs = useRef({});
  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250); return () => clearTimeout(timer); }, [searchInput]);

  const reload = useCallback(async () => {
    setLoading(true); setError('');
    const [lotResult, sessionResult] = await Promise.allSettled([
      fetchSellerLots(),
      fetchManagedSessions(),
    ]);
    if (lotResult.status === 'fulfilled') setLots(lotResult.value);
    if (sessionResult.status === 'fulfilled') setSessions(sessionResult.value);
    const failures = [lotResult, sessionResult].filter((r) => r.status === 'rejected');
    if (failures.length) setError(failures.map((r) => r.reason?.message || 'Could not load seller data.').join(' '));
    setLoading(false);
  }, []);

  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    let active = true;
    const paidListings = sessions.flatMap((session) =>
      session.listings
        .filter((listing) => listing.listingStatus === 'PAID')
        .map((listing) => ({ ...listing, sessionId: session.sessionId })),
    );
    setPassError('');
    Promise.allSettled(paidListings.map(async (listing) => [
      listing.listingId,
      await fetchListingReleasePass(listing.listingId),
    ])).then((results) => {
      if (!active) return;
      const fulfilled = results.filter((result) => result.status === 'fulfilled');
      setPassByListing(Object.fromEntries(fulfilled.map((result) => result.value)));
      if (fulfilled.length !== results.length) {
        setPassError('Some release pass records could not be checked. Retry to update the count.');
      }
    });
    return () => { active = false; };
  }, [sessions]);

  const onTabKeyDown = (event, index) => {
    const rtl = document.documentElement.dir === 'rtl' || getComputedStyle(document.documentElement).direction === 'rtl';
    let next = null;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === 'ArrowRight') next = (index + (rtl ? -1 : 1) + tabs.length) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + (rtl ? 1 : -1) + tabs.length) % tabs.length;
    if (next !== null) { event.preventDefault(); setActiveTab(tabs[next].id); tabRefs.current[tabs[next].id]?.focus(); }
  };
  const available = lots.filter((l) => l.lotStatus === 'AVAILABLE').length;
  const drafts = sessions.filter((s) => s.sessionStatus === 'DRAFT').length;
  const activeSessions = sessions.filter((s) => ['SCHEDULED', 'LIVE'].includes(s.sessionStatus)).length;
  const pending = sessions.filter((s) => s.sessionStatus === 'CLOSED').flatMap((s) => s.listings).filter((l) => l.listingStatus === 'PENDING_APPROVAL' && l.approvalStatus === 'PENDING').length;
  const paidListings = sessions.flatMap((session) =>
    session.listings
      .filter((listing) => listing.listingStatus === 'PAID')
      .map((listing) => ({ ...listing, sessionId: session.sessionId })),
  );
  const awaitingPass = paidListings.filter((listing) => !passByListing[listing.listingId]).length;
  return <div className="seller-dashboard">
    {isSellerMockMode() && <p className="seller-demo-banner" role="status">{SELLER_DEMO_MODE_BANNER}</p>}
    <header className="seller-hero"><div><p className="seller-eyebrow">Seller workspace</p><h1>Seller Dashboard</h1><p>Manage inventory, prepare auctions and release paid lots.</p></div><div className="seller-hero-actions"><button className="btn btn--gold" onClick={() => setCreateLot(true)}>Create lot</button><button className="btn btn--outline" onClick={() => setCreateSession(true)}>Create session</button></div></header>
    <section className="seller-kpis" aria-label="Seller overview"><article><span>Draft / Active Sessions</span><strong>{drafts} / {activeSessions}</strong></article><article><span>Available Lots</span><strong>{available}</strong></article><article><span>Pending Approvals</span><strong>{pending}</strong></article><article><span>Paid Awaiting Release Pass</span><strong>{awaitingPass}</strong></article></section>
    <div className="seller-search"><label htmlFor="seller-search">Search lots and sessions</label><input id="seller-search" type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Lot, yard, chassis, session…" /></div>
    <div className="seller-tabs" role="tablist" aria-label="Seller management" aria-orientation="horizontal">{tabs.map((tab, index) => <button key={tab.id} ref={(el) => { tabRefs.current[tab.id] = el; }} id={`seller-tab-${tab.id}`} role="tab" aria-selected={activeTab === tab.id} aria-controls={`seller-panel-${tab.id}`} tabIndex={activeTab === tab.id ? 0 : -1} onClick={() => setActiveTab(tab.id)} onKeyDown={(e) => onTabKeyDown(e, index)}>{tab.label}</button>)}</div>
    {error && <p role="alert" className="seller-error">{error} <button className="btn btn--outline btn--sm" onClick={() => reload()}>Retry</button></p>}
    {passError && activeTab !== 'passes' && <p role="alert" className="seller-error">{passError} <button className="btn btn--outline btn--sm" onClick={() => reload()}>Retry</button></p>}
    {loading && <p className="seller-loading" role="status">Loading seller records…</p>}
    <div id={`seller-panel-${activeTab}`} role="tabpanel" aria-labelledby={`seller-tab-${activeTab}`} tabIndex="0" className="seller-panel">
      {activeTab === 'lots' && <SellerLotsTab lots={lots} sessions={sessions} search={debouncedSearch} onReload={reload} />}
      {activeTab === 'sessions' && <SellerSessionsTab sessions={sessions} search={debouncedSearch} onReload={reload} />}
      {activeTab === 'approvals' && <PendingApprovalsTab sessions={sessions} lots={lots} onReload={reload} />}
      {activeTab === 'passes' && <ReleasePassesTab sessions={sessions} lots={lots} passByListing={passByListing} passError={passError} onReload={reload} />}
    </div>
    <LotFormModal open={createLot} onClose={() => setCreateLot(false)} onSaved={reload} />
    <SessionFormModal open={createSession} onClose={() => setCreateSession(false)} onSaved={reload} />
  </div>;
}
