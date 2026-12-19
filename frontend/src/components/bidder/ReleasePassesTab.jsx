import { useState } from 'react';
import { formatDate } from '../../utils/format.js';
import { isMockMode } from '../../api/bidder.js';
import { PaginationControls } from './PaginationControls.jsx';

export function ReleasePassesTab({
  passes,
  loading,
  error,
  pagination,
  onPageChange,
  onLoadDetails,
  detailLoading = {},
  detailErrors = {},
}) {
  const [printingCode, setPrintingCode] = useState(null);

  if (loading) {
    return <div className="empty-card bidder-loading">Loading release passes…</div>;
  }
  if (error) {
    return (
      <div className="alert alert--error" role="alert">
        {error}
      </div>
    );
  }
  if (!passes || passes.length === 0) {
    return <div className="empty-card">No release passes.</div>;
  }

  function handlePrintPass(code) {
    setPrintingCode(code);
    const cleanup = () => {
      setPrintingCode(null);
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    requestAnimationFrame(() => window.print());
  }

  return (
    <div className={`passes-grid ${printingCode !== null ? 'is-printing-single' : ''}`}>
      {passes.map((pass) => {
        const code = pass.verificationCode ?? pass.releasePassCode;
        const itemTitle = pass.itemTitle
          ?? pass.lot?.items?.map((item) => item.description || item.title).filter(Boolean).join(', ')
          ?? pass.lot?.lotType
          ?? `Listing ${pass.listingId}`;
        return (
          <article
            key={code ?? pass.releasePassId}
            className={`release-pass ${code === printingCode ? 'is-print-target' : ''}`}
          >
            {isMockMode() ? (
              <div className="demo-watermark" aria-hidden="true">DEMO</div>
            ) : null}
            <header className="release-pass__header">
              <div className="release-pass__brand">
                <h3 className="session-card__title">{itemTitle}</h3>
                <span className="release-pass__gov">{pass.issuingAuthority ?? '—'}</span>
              </div>
              <span className={`badge ${pass.status === 'ACTIVE' || pass.status === 'ISSUED' ? 'badge--open' : 'badge--closed'}`}>
                {pass.status ?? '—'}
              </span>
            </header>
            <dl className="detail-grid">
              <div><dt>Pass number</dt><dd>{pass.passNumber ?? pass.releasePassId ?? '—'}</dd></div>
              <div><dt>Verification code</dt><dd>{code ?? '—'}</dd></div>
              <div><dt>Item title</dt><dd>{itemTitle}</dd></div>
              <div><dt>Session</dt><dd>{pass.sessionTitle ?? pass.sessionId ?? '—'}</dd></div>
              <div><dt>Issuing authority</dt><dd>{pass.issuingAuthority ?? '—'}</dd></div>
              <div><dt>Pickup location</dt><dd>{pass.pickupLocation ?? '—'}</dd></div>
              <div><dt>Issue date</dt><dd>{formatDate(pass.issueDate)}</dd></div>
              <div><dt>Expiration date</dt><dd>{formatDate(pass.expirationDate)}</dd></div>
            </dl>
            <footer className="release-pass__footer">
              <span className="table-sub">
                {isMockMode() ? 'This is a simulated release pass.' : 'Present this pass at pickup with valid ID.'}
              </span>
              {!pass.itemTitle ? (
                <>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm no-print"
                    disabled={Boolean(detailLoading[pass.listingId])}
                    onClick={() => onLoadDetails?.(pass.listingId)}
                  >
                    {detailLoading[pass.listingId] ? 'Loading details…' : 'Load pass details'}
                  </button>
                  {detailErrors[pass.listingId] ? <span role="alert">{detailErrors[pass.listingId]}</span> : null}
                </>
              ) : null}
              <button
                type="button"
                className="btn btn--outline btn--sm no-print"
                onClick={() => handlePrintPass(code)}
              >
                Print
              </button>
            </footer>
          </article>
        );
      })}
      <PaginationControls pagination={pagination} onPageChange={onPageChange} label="Release passes" />
    </div>
  );
}
