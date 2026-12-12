import { useEffect, useMemo, useState } from 'react';
import './App.css';

const STORAGE_KEY = 'auction-portal-bidder-demo';

const initialData = {
  registrations: ['session-live'],
  bids: [],
  wins: [
    {
      id: 'win-1',
      title: '2021 Hyundai Elantra',
      sessionId: 'session-live',
      sessionName: 'Cairo Vehicle Auction',
      price: 185000,
      approval: 'APPROVED',
      deadline: '2027-01-18T16:00:00',
      payment: 'PENDING',
    },
    {
      id: 'win-2',
      title: 'Mixed Copper Scrap · Lot 08',
      sessionId: 'session-closed',
      sessionName: 'Alexandria Surplus Sale',
      price: 42000,
      approval: 'PENDING',
      deadline: null,
      payment: 'PENDING',
    },
    {
      id: 'win-3',
      title: '2019 Nissan Sunny',
      sessionId: 'session-closed',
      sessionName: 'Alexandria Surplus Sale',
      price: 156000,
      approval: 'APPROVED',
      deadline: '2026-11-20T16:00:00',
      payment: 'PAID',
    },
  ],
  deposits: [
    {
      sessionId: 'session-live',
      sessionName: 'Cairo Vehicle Auction',
      amount: 5000,
      status: 'HELD',
      paid: true,
    },
    {
      sessionId: 'session-closed',
      sessionName: 'Alexandria Surplus Sale',
      amount: 3000,
      status: 'REFUNDED',
      paid: true,
    },
  ],
  releasePasses: [
    {
      code: 'RP-2026-00482',
      title: '2019 Nissan Sunny',
      issued: '2026-11-14',
      status: 'READY FOR COLLECTION',
    },
  ],
};

const sessions = [
  {
    id: 'session-live',
    reference: 'AU-2027-014',
    name: 'Cairo Vehicle Auction',
    venue: 'Cairo · Abo Rawash Yard',
    date: '18 Jan 2027 · 10:00 AM',
    status: 'LIVE',
    deposit: 5000,
    listings: [
      {
        id: 'listing-1',
        title: '2021 Hyundai Elantra',
        description: 'Automatic · 1,600 cc · Good condition',
        type: 'CAR',
        icon: '🚘',
        startingPrice: 160000,
        increment: 2500,
        highestBid: 185000,
        bids: 8,
      },
      {
        id: 'listing-2',
        title: '2018 Toyota Corolla',
        description: 'Automatic · 1,800 cc · Fair condition',
        type: 'CAR',
        icon: '🚙',
        startingPrice: 120000,
        increment: 2000,
        highestBid: 134000,
        bids: 5,
      },
      {
        id: 'listing-3',
        title: 'Aluminium Scrap · Lot 12',
        description: 'Estimated 2,400 kg · Mixed profile',
        type: 'SCRAP',
        icon: '♻️',
        startingPrice: 28000,
        increment: 1000,
        highestBid: 32000,
        bids: 4,
      },
    ],
  },
  {
    id: 'session-upcoming',
    reference: 'AU-2027-021',
    name: 'Alexandria Fleet Disposal',
    venue: 'Alexandria · Amreya Storage Yard',
    date: '26 Jan 2027 · 11:30 AM',
    status: 'UPCOMING',
    deposit: 3500,
    listings: [
      {
        id: 'listing-4',
        title: '2020 Chevrolet Optra',
        description: 'Automatic · 1,500 cc · Good condition',
        type: 'CAR',
        icon: '🚗',
        startingPrice: 95000,
        increment: 1500,
        highestBid: null,
        bids: 0,
      },
      {
        id: 'listing-5',
        title: 'Steel Scrap · Lot 04',
        description: 'Estimated 3,100 kg · Mixed grade',
        type: 'SCRAP',
        icon: '🏗️',
        startingPrice: 22000,
        increment: 750,
        highestBid: null,
        bids: 0,
      },
    ],
  },
  {
    id: 'session-closed',
    reference: 'AU-2026-089',
    name: 'Alexandria Surplus Sale',
    venue: 'Alexandria · Dekheila Yard',
    date: '14 Nov 2026 · Session closed',
    status: 'CLOSED',
    deposit: 3000,
    listings: [],
  },
];

const bidder = {
  name: 'Mariam Hassan',
  initials: 'MH',
  verification: 'VERIFIED',
  account: 'ACTIVE',
};

const money = (amount) =>
  new Intl.NumberFormat('en-EG', {
    style: 'currency',
    currency: 'EGP',
    maximumFractionDigits: 0,
  }).format(amount);

const isPaymentOverdue = (win) =>
  win.deadline && Date.now() > new Date(win.deadline).getTime();

function loadData() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? { ...initialData, ...JSON.parse(saved) } : initialData;
  } catch {
    return initialData;
  }
}

function App() {
  const [data, setData] = useState(loadData);
  const [activePage, setActivePage] = useState('Overview');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedListing, setSelectedListing] = useState(null);
  const [bidAmount, setBidAmount] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      setNotice('Your browser could not save this demo session.');
    }
  }, [data]);

  useEffect(() => {
    if (!notice) return undefined;
    const timeout = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const registrations = data.registrations ?? [];
  const registeredDeposits = data.deposits ?? [];
  const wins = data.wins ?? [];
  const releasePasses = data.releasePasses ?? [];
  const highestBid = (listing) => {
    const highestFromBids = (data.bids ?? [])
      .filter((bid) => bid.listingId === listing.id)
      .reduce((highest, bid) => Math.max(highest, bid.amount), 0);
    return Math.max(listing.highestBid ?? 0, highestFromBids) || null;
  };
  const upcomingSessions = sessions.filter((session) =>
    ['LIVE', 'UPCOMING'].includes(session.status),
  );
  const visibleSessions = useMemo(
    () =>
      upcomingSessions.filter((session) => {
        const matchesSearch = `${session.name} ${session.venue} ${session.reference}`
          .toLowerCase()
          .includes(search.toLowerCase());
        return (
          matchesSearch &&
          (statusFilter === 'ALL' || session.status === statusFilter)
        );
      }),
    [search, statusFilter],
  );
  const pendingPayments = wins.filter(
    (win) => win.approval === 'APPROVED' && win.payment !== 'PAID',
  ).length;

  function registerForSession(session) {
    if (registrations.includes(session.id)) {
      setNotice('You are already registered for this session.');
      return;
    }
    if (bidder.account !== 'ACTIVE' || bidder.verification !== 'VERIFIED') {
      setNotice('Registration is unavailable. Check your eligibility details.');
      return;
    }
    setData((current) => ({
      ...current,
      registrations: [...(current.registrations ?? []), session.id],
      deposits: [
        ...(current.deposits ?? []),
        {
          sessionId: session.id,
          sessionName: session.name,
          amount: session.deposit,
          status: 'HELD',
          paid: true,
        },
      ],
    }));
    setNotice(
      `Registered for ${session.name}. A ${money(session.deposit)} deposit is now held.`,
    );
  }

  function openBidDialog(listing) {
    const session = sessions.find((item) => item.id === listing.sessionId);
    if (session.status !== 'LIVE') {
      setNotice('Bidding opens when this auction session goes live.');
      return;
    }
    if (!registrations.includes(listing.sessionId)) {
      setNotice(`Register for ${session.name} before placing a bid.`);
      setActivePage('Auctions');
      return;
    }
    const nextBid = (highestBid(listing) ?? listing.startingPrice) + listing.increment;
    setSelectedListing(listing);
    setBidAmount(String(nextBid));
  }

  function placeBid(event) {
    event.preventDefault();
    const amount = Number(bidAmount);
    const currentHighest = highestBid(selectedListing) ?? selectedListing.startingPrice;
    const minimum = currentHighest + selectedListing.increment;
    if (!Number.isFinite(amount) || amount < minimum) {
      setNotice(`Enter a bid of at least ${money(minimum)}.`);
      return;
    }
    setData((current) => ({
      ...current,
      bids: [
        ...(current.bids ?? []),
        {
          listingId: selectedListing.id,
          amount,
          placedAt: new Date().toISOString(),
        },
      ],
    }));
    setSelectedListing(null);
    setNotice(`Your bid of ${money(amount)} has been placed.`);
  }

  function payForWin(winId) {
    const win = wins.find((item) => item.id === winId);
    if (!win || win.approval !== 'APPROVED' || win.payment === 'PAID') return;
    if (isPaymentOverdue(win)) {
      setNotice('The payment deadline has passed. Contact auction support for next steps.');
      return;
    }
    setData((current) => ({
      ...current,
      wins: current.wins.map((item) =>
        item.id === winId ? { ...item, payment: 'PAID' } : item,
      ),
      releasePasses: [
        ...(current.releasePasses ?? []),
        {
          code: `RP-DEMO-${Date.now().toString().slice(-6)}`,
          title: win.title,
          issued: new Date().toISOString().slice(0, 10),
          status: 'READY FOR COLLECTION',
        },
      ],
    }));
    setNotice(
      `Demo payment of ${money(win.price)} recorded. Your Release Pass is ready.`,
    );
  }

  function resetDemo() {
    setData(initialData);
    setNotice('Demo data restored.');
  }

  function renderPage() {
    if (activePage === 'Auctions') {
      return (
        <AuctionBrowse
          sessions={visibleSessions}
          registrations={registrations}
          deposits={registeredDeposits}
          search={search}
          statusFilter={statusFilter}
          onSearch={setSearch}
          onFilter={setStatusFilter}
          onRegister={registerForSession}
          onBid={openBidDialog}
          getHighestBid={highestBid}
        />
      );
    }
    if (activePage === 'My activity') {
      return (
        <Activity
          wins={wins}
          deposits={registeredDeposits}
          releasePasses={releasePasses}
          onPay={payForWin}
        />
      );
    }
    return (
      <Overview
        sessions={upcomingSessions}
        registrations={registrations}
        wins={wins}
        bids={data.bids ?? []}
        deposits={registeredDeposits}
        releasePasses={releasePasses}
        onNavigate={setActivePage}
        onRegister={registerForSession}
        onBid={openBidDialog}
        onPay={payForWin}
      />
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" onClick={() => setActivePage('Overview')}>
          <span className="brand-mark" aria-hidden="true">A</span>
          <span>
            <strong>ASSET<span>SALE</span></strong>
            <small>GOVERNMENT AUCTIONS</small>
          </span>
        </a>
        <div className="sidebar-label">BIDDER PORTAL</div>
        <nav className="main-nav" aria-label="Main navigation">
          {[
            ['Overview', '⌂'],
            ['Auctions', '◇'],
            ['My activity', '▤'],
          ].map(([page, icon]) => (
            <button
              className={`nav-link ${activePage === page ? 'active' : ''}`}
              key={page}
              onClick={() => setActivePage(page)}
              type="button"
            >
              <span aria-hidden="true">{icon}</span>
              {page}
              {page === 'My activity' && pendingPayments > 0 && (
                <span className="nav-count">{pendingPayments}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="support-card">
            <span className="support-icon" aria-hidden="true">?</span>
            <strong>Need assistance?</strong>
            <p>Our bidder support team is here to help.</p>
            <a href="mailto:auctions-support@example.gov.eg">Contact support <span aria-hidden="true">↗</span></a>
          </div>
          <p className="sidebar-foot">SECURE GOVERNMENT PLATFORM</p>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Bidder portal <span>/</span> {activePage}</div>
          <div className="account-menu">
            <span className="account-status"><i /> Account verified</span>
            <span className="avatar">{bidder.initials}</span>
            <span className="account-name">{bidder.name}<small>Individual bidder</small></span>
            <button className="more-button" type="button" aria-label="Account options">···</button>
          </div>
        </header>

        <section className="page-content">
          <div className="demo-banner">
            <span className="demo-dot" />
            DEMO EXPERIENCE <span>Actions and payments are simulated and saved only in this browser.</span>
            <button type="button" onClick={resetDemo}>Reset demo</button>
          </div>
          {renderPage()}
        </section>
        <footer className="page-footer">
          <span>© 2027 Government Asset Auction Portal</span>
          <span>For demonstration purposes only</span>
        </footer>
      </main>

      {notice && (
        <div className="toast" role="status">
          <span aria-hidden="true">✓</span>{notice}
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}>×</button>
        </div>
      )}

      {selectedListing && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedListing(null);
        }}>
          <section className="bid-modal" role="dialog" aria-modal="true" aria-labelledby="bid-title">
            <button className="modal-close" type="button" onClick={() => setSelectedListing(null)} aria-label="Close">×</button>
            <span className="eyebrow">PLACE YOUR BID</span>
            <h2 id="bid-title">{selectedListing.title}</h2>
            <p className="muted">{selectedListing.sessionName}</p>
            <div className="bid-summary">
              <span>Current highest bid<strong>{money(highestBid(selectedListing) ?? selectedListing.startingPrice)}</strong></span>
              <span>Minimum increment<strong>{money(selectedListing.increment)}</strong></span>
            </div>
            <form onSubmit={placeBid}>
              <label htmlFor="bid-amount">Your bid (EGP)</label>
              <input
                autoFocus
                id="bid-amount"
                min={(highestBid(selectedListing) ?? selectedListing.startingPrice) + selectedListing.increment}
                onChange={(event) => setBidAmount(event.target.value)}
                step="any"
                type="number"
                value={bidAmount}
              />
              <p className="field-note">Minimum next bid: {money((highestBid(selectedListing) ?? selectedListing.startingPrice) + selectedListing.increment)}</p>
              <button className="button primary full-width" type="submit">Submit demo bid <span aria-hidden="true">→</span></button>
            </form>
            <p className="modal-note">By submitting, you confirm that this demo bid is not a binding offer.</p>
          </section>
        </div>
      )}
    </div>
  );
}

function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

function Overview({
  sessions,
  registrations,
  wins,
  bids,
  deposits,
  releasePasses,
  onNavigate,
  onRegister,
  onBid,
  onPay,
}) {
  const liveSession = sessions.find((session) => session.status === 'LIVE');
  const registeredCount = registrations.length;
  const pendingCount = wins.filter(
    (win) => win.approval === 'APPROVED' && win.payment !== 'PAID',
  ).length;
  const activeBids = new Set(
    bids
      .filter((bid) =>
        sessions.some(
          (session) =>
            session.status === 'LIVE' &&
            session.listings.some((listing) => listing.id === bid.listingId),
        ),
      )
      .map((bid) => bid.listingId),
  ).size;

  return (
    <>
      <PageHeading
        eyebrow="YOUR AUCTION DESK"
        title={`Welcome back, ${bidder.name.split(' ')[0]}`}
        description="Track your auctions, bids and payments from one place."
        action={<button className="button primary" onClick={() => onNavigate('Auctions')} type="button">Explore auctions <span aria-hidden="true">→</span></button>}
      />

      <section className="eligibility-card" aria-label="Bidder eligibility">
        <div className="eligibility-icon" aria-hidden="true">✓</div>
        <div className="eligibility-copy">
          <span className="eyebrow">BIDDER ELIGIBILITY</span>
          <strong>You’re eligible to participate</strong>
          <p>Your account is active and your identity verification is approved.</p>
        </div>
        <span className="status-pill success">VERIFIED</span>
        <button className="text-button" type="button" onClick={() => onNavigate('My activity')}>View details <span aria-hidden="true">→</span></button>
      </section>

      <div className="stats-grid">
        <StatCard label="Registered sessions" value={registeredCount} helper="Deposit held for each" icon="◇" />
        <StatCard label="Active bids" value={activeBids} helper="Across live listings" icon="↗" />
        <StatCard label="Awaiting payment" value={pendingCount} helper="Approved wins" icon="◷" />
        <StatCard label="Release passes" value={releasePasses.length} helper="Ready for collection" icon="▣" />
      </div>

      <div className="dashboard-grid">
        <section className="panel upcoming-panel">
          <div className="panel-heading">
            <div><h2>Live & upcoming auctions</h2><p>Find an item and join the bidding.</p></div>
            <button className="text-button" onClick={() => onNavigate('Auctions')} type="button">View all <span aria-hidden="true">→</span></button>
          </div>
          {sessions.slice(0, 2).map((session) => (
            <SessionSummary
              key={session.id}
              session={session}
              registered={registrations.includes(session.id)}
              onRegister={onRegister}
              onExplore={() => onNavigate('Auctions')}
            />
          ))}
        </section>

        <section className="panel action-panel">
          <div className="panel-heading">
            <div><h2>Action required</h2><p>Keep your bidder account up to date.</p></div>
            <span className="action-count">{pendingCount}</span>
          </div>
          {wins.filter((win) => win.approval === 'APPROVED' && win.payment !== 'PAID').length ? (
          wins.filter((win) => win.approval === 'APPROVED' && win.payment !== 'PAID').map((win) => (
              <div className="action-item" key={win.id}>
                <div className="action-item-icon" aria-hidden="true">৳</div>
                <div className="action-item-copy">
                  <strong>Payment due</strong>
                  <p>{win.title}</p>
                  <small>Due {new Date(win.deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</small>
                </div>
                {isPaymentOverdue(win) ? (
                  <span className="status-pill pending">OVERDUE</span>
                ) : (
                  <button className="small-button" onClick={() => onPay(win.id)} type="button">Pay now</button>
                )}
              </div>
            ))
          ) : (
            <EmptyState title="You’re all caught up" description="No payments need your attention right now." />
          )}
          {liveSession && (
            <div className="live-callout">
              <span className="live-indicator" />
              <span><strong>Live now</strong><small>{liveSession.name}</small></span>
              <button type="button" aria-label="Browse live auction" onClick={() => onNavigate('Auctions')}>→</button>
            </div>
          )}
        </section>
      </div>

      <section className="panel deposit-panel">
        <div className="panel-heading">
          <div><h2>Session deposits</h2><p>Registration deposits are tracked separately from item payments.</p></div>
          <button className="text-button" onClick={() => onNavigate('My activity')} type="button">All activity <span aria-hidden="true">→</span></button>
        </div>
        {deposits.length ? (
          <DepositTable deposits={deposits.slice(0, 3)} />
        ) : (
          <EmptyState title="No session deposits" description="Register for an auction to see your deposit details here." />
        )}
      </section>
    </>
  );
}

function StatCard({ label, value, helper, icon }) {
  return (
    <div className="stat-card">
      <div className="stat-top"><span>{label}</span><span className="stat-icon" aria-hidden="true">{icon}</span></div>
      <strong>{value}</strong>
      <small>{helper}</small>
    </div>
  );
}

function SessionSummary({ session, registered, onRegister, onExplore }) {
  return (
    <article className="session-summary">
      <div className={`session-date ${session.status === 'LIVE' ? 'is-live' : ''}`}>
        {session.status === 'LIVE' ? <><span className="live-indicator" />LIVE</> : <><strong>{session.date.slice(0, 2)}</strong><small>JAN</small></>}
      </div>
      <div className="session-summary-copy">
        <div className="session-title-line"><h3>{session.name}</h3><span className={`status-pill ${session.status === 'LIVE' ? 'live' : 'neutral'}`}>{session.status}</span></div>
        <p>{session.venue} <span>·</span> {session.listings.length} lots</p>
        <small>Registration deposit: <strong>{money(session.deposit)}</strong></small>
      </div>
      {registered ? (
        <button className="button secondary compact" onClick={onExplore} type="button">View auction <span aria-hidden="true">→</span></button>
      ) : (
        <button className="button secondary compact" onClick={() => onRegister(session)} type="button">Register <span aria-hidden="true">+</span></button>
      )}
    </article>
  );
}

function AuctionBrowse({
  sessions,
  registrations,
  deposits,
  search,
  statusFilter,
  onSearch,
  onFilter,
  onRegister,
  onBid,
  getHighestBid,
}) {
  return (
    <>
      <PageHeading
        eyebrow="FIND YOUR NEXT LOT"
        title="Auctions"
        description="Browse government assets, register for a session, and place your bids."
      />
      <section className="eligibility-strip">
        <span className="eligibility-icon small" aria-hidden="true">✓</span>
        <span><strong>Eligible to bid</strong><small>Active account · Verified bidder</small></span>
        <span className="eligibility-reason">You meet the account and verification requirements.</span>
      </section>
      <section className="browse-toolbar" aria-label="Filter auctions">
        <label className="search-field">
          <span aria-hidden="true">⌕</span>
          <input aria-label="Search auctions" onChange={(event) => onSearch(event.target.value)} placeholder="Search auctions or locations" value={search} />
        </label>
        <label className="filter-field">
          <span className="sr-only">Auction status</span>
          <select onChange={(event) => onFilter(event.target.value)} value={statusFilter}>
            <option value="ALL">All sessions</option>
            <option value="LIVE">Live now</option>
            <option value="UPCOMING">Upcoming</option>
          </select>
        </label>
      </section>
      <div className="auction-results-heading">
        <h2>Available sessions <span>{sessions.length}</span></h2>
        <span>Sorted by session date</span>
      </div>
      {sessions.length ? sessions.map((session) => {
        const registered = registrations.includes(session.id);
        const deposit = deposits.find((item) => item.sessionId === session.id);
        return (
          <section className="auction-session panel" key={session.id}>
            <header className="auction-session-header">
              <div className="session-reference">{session.reference} <span className={`status-pill ${session.status === 'LIVE' ? 'live' : 'neutral'}`}>{session.status}</span></div>
              <h2>{session.name}</h2>
              <div className="session-meta">
                <span><b aria-hidden="true">⌖</b>{session.venue}</span>
                <span><b aria-hidden="true">◷</b>{session.date}</span>
                <span><b aria-hidden="true">▤</b>{session.listings.length} lots listed</span>
              </div>
            </header>
            <div className="deposit-callout">
              <div className="deposit-callout-icon" aria-hidden="true">▣</div>
              <div><strong>Registration deposit</strong><small>Refundable if you don’t win an item, subject to auction terms.</small></div>
              <strong className="deposit-amount">{money(session.deposit)}</strong>
              {registered ? (
                <span className="status-pill success">{deposit?.status ?? 'HELD'}</span>
              ) : (
                <button className="button primary compact" onClick={() => onRegister(session)} type="button">Register & pay deposit <span aria-hidden="true">→</span></button>
              )}
            </div>
            <div className="listing-grid">
              {session.listings.map((listing) => (
                <ListingCard
                  key={listing.id}
                  listing={{
                    ...listing,
                    sessionId: session.id,
                    sessionName: session.name,
                    sessionStatus: session.status,
                  }}
                  registered={registered}
                  highestBid={getHighestBid(listing)}
                  onBid={onBid}
                />
              ))}
            </div>
          </section>
        );
      }) : (
        <div className="panel empty-results"><EmptyState title="No auctions match your search" description="Try a different search term or change the session filter." /></div>
      )}
    </>
  );
}

function ListingCard({ listing, registered, highestBid, onBid }) {
  const canBid = registered && listing.sessionStatus === 'LIVE';
  return (
    <article className="listing-card">
      <div className={`listing-art ${listing.type.toLowerCase()}`}>
        <span className="listing-category">{listing.type === 'SCRAP' ? 'SCRAP LOT' : 'VEHICLE'}</span>
        <span className="listing-illustration" aria-hidden="true">{listing.icon}</span>
        <span className="listing-lot">LOT {listing.id.split('-')[1].padStart(2, '0')}</span>
      </div>
      <div className="listing-content">
        <h3>{listing.title}</h3>
        <p>{listing.description}</p>
        <div className="listing-prices">
          <div><small>Starting price</small><strong>{money(listing.startingPrice)}</strong></div>
          <div><small>Highest bid</small><strong>{highestBid ? money(highestBid) : 'No bids yet'}</strong></div>
        </div>
        <div className="listing-increment"><span>Minimum increment</span><strong>{money(listing.increment)}</strong></div>
        <div className="listing-card-footer">
          <span>{listing.bids + (highestBid > listing.highestBid ? 1 : 0)} bids</span>
          <button
            className={`button ${registered ? 'primary' : 'disabled'} compact`}
            disabled={!canBid}
            onClick={() => onBid(listing)}
            type="button"
          >
            {!registered ? 'Register to bid' : canBid ? 'Place bid' : 'Opens when live'}
          </button>
        </div>
      </div>
    </article>
  );
}

function Activity({ wins, deposits, releasePasses, onPay }) {
  const [activeTab, setActiveTab] = useState('Wins & payments');
  return (
    <>
      <PageHeading
        eyebrow="YOUR BIDDER RECORD"
        title="My activity"
        description="Review your wins, registration deposits, payments and collection passes."
      />
      <section className="eligibility-detail panel">
        <div className="eligibility-icon" aria-hidden="true">✓</div>
        <div>
          <span className="eyebrow">ELIGIBILITY RESULT</span>
          <h2>Eligible to participate</h2>
          <p>Account status: <strong>Active</strong> · Bidder verification: <strong>Verified</strong></p>
          <small>No restrictions currently prevent you from registering or bidding.</small>
        </div>
        <span className="status-pill success">APPROVED</span>
      </section>
      <div className="activity-tabs" role="tablist" aria-label="Bidder activity">
        {['Wins & payments', 'Deposits', 'Release passes'].map((tab) => (
          <button
            aria-selected={activeTab === tab}
            className={activeTab === tab ? 'selected' : ''}
            key={tab}
            onClick={() => setActiveTab(tab)}
            role="tab"
            type="button"
          >{tab}</button>
        ))}
      </div>
      {activeTab === 'Wins & payments' && (
        <section className="panel activity-panel">
          <div className="panel-heading"><div><h2>Won listings</h2><p>Approval status and payment deadlines for your wins.</p></div></div>
          {wins.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Listing</th><th>Winning bid</th><th>Seller approval</th><th>Payment deadline</th><th>Payment</th><th /></tr></thead>
                <tbody>{wins.map((win) => (
                  <tr key={win.id}>
                    <td><strong>{win.title}</strong><small>{win.sessionName}</small></td>
                    <td>{money(win.price)}</td>
                    <td><span className={`status-pill ${win.approval === 'APPROVED' ? 'success' : 'pending'}`}>{win.approval === 'APPROVED' ? 'APPROVED' : 'AWAITING APPROVAL'}</span></td>
                    <td>{win.deadline ? new Date(win.deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Set after approval'}</td>
                    <td><span className={`status-pill ${win.payment === 'PAID' ? 'success' : 'pending'}`}>{isPaymentOverdue(win) && win.payment !== 'PAID' ? 'OVERDUE' : win.payment}</span></td>
                    <td>{win.approval === 'APPROVED' && win.payment !== 'PAID' && !isPaymentOverdue(win) ? <button className="small-button" onClick={() => onPay(win.id)} type="button">Pay now</button> : win.payment === 'PAID' ? <span className="paid-label">Paid ✓</span> : '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState title="No wins yet" description="Your won listings will appear here after an auction closes." />}
        </section>
      )}
      {activeTab === 'Deposits' && (
        <section className="panel activity-panel">
          <div className="panel-heading"><div><h2>Session deposits</h2><p>Deposit payments and their current refund status.</p></div></div>
          {deposits.length ? <DepositTable deposits={deposits} /> : <EmptyState title="No deposits yet" description="Register for an auction to create a session deposit." />}
        </section>
      )}
      {activeTab === 'Release passes' && (
        <section className="panel activity-panel">
          <div className="panel-heading"><div><h2>Release passes</h2><p>Present your pass when collecting a paid item.</p></div></div>
          {releasePasses.length ? (
            <div className="release-grid">{releasePasses.map((pass) => (
              <article className="release-card" key={pass.code}>
                <div className="release-icon" aria-hidden="true">✓</div>
                <div className="release-details"><span className="eyebrow">RELEASE PASS · {pass.code}</span><h3>{pass.title}</h3><p>Issued {new Date(pass.issued).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p></div>
                <span className="status-pill success">{pass.status}</span>
              </article>
            ))}</div>
          ) : <EmptyState title="No release passes yet" description="A release pass is issued once payment for a won item is complete." />}
        </section>
      )}
      <section className="payment-note"><span aria-hidden="true">i</span><p><strong>Payments in this demo</strong> are simulated. No real payment method is collected or charged.</p></section>
    </>
  );
}

function DepositTable({ deposits }) {
  return (
    <div className="table-scroll">
      <table className="data-table deposit-table">
        <thead><tr><th>Auction session</th><th>Deposit amount</th><th>Payment</th><th>Deposit status</th></tr></thead>
        <tbody>{deposits.map((deposit) => (
          <tr key={deposit.sessionId}>
            <td><strong>{deposit.sessionName}</strong></td>
            <td>{money(deposit.amount)}</td>
            <td><span className={`status-pill ${deposit.paid ? 'success' : 'pending'}`}>{deposit.paid ? 'PAID' : 'PENDING'}</span></td>
            <td><span className={`status-pill ${deposit.status === 'HELD' ? 'held' : deposit.status === 'REFUNDED' ? 'success' : 'neutral'}`}>{deposit.status}</span></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function EmptyState({ title, description }) {
  return <div className="empty-state"><span aria-hidden="true">◇</span><strong>{title}</strong><p>{description}</p></div>;
}

export default App;
