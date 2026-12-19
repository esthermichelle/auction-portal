import { useState } from 'react';
import { formatDate } from '../../utils/format.js';
import { isMockMode } from '../../api/bidder.js';

export function ReleasePassesTab({ passes, loading, error }) {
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

  function handlePrintPass(verificationCode) {
    setPrintingCode(verificationCode);
    const cleanup = () => {
      setPrintingCode(null);
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    requestAnimationFrame(() => {
      window.print();
    });
  }

  return (
    <div className={`passes-grid ${printingCode !== null ? 'is-printing-single' : ''}`}>
      {passes.map((pass) => (
        <article
          key={pass.verificationCode}
          className={`release-pass ${
            pass.verificationCode === printingCode ? 'is-print-target' : ''
          }`}
        >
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
                ['ACTIVE', 'ISSUED'].includes(pass.status) ? 'badge--open' : 'badge--closed'
              }`}
            >
              {pass.status}
            </span>
          </header>
          <dl className="detail-grid">
            <div>
              <dt>Pass number</dt>
              <dd>{pass.passNumber}</dd>
            </div>
            <div>
              <dt>Verification code</dt>
              <dd>{pass.verificationCode}</dd>
            </div>
            <div>
              <dt>Item title</dt>
              <dd>{pass.itemTitle}</dd>
            </div>
            <div>
              <dt>Session</dt>
              <dd>{pass.sessionTitle}</dd>
            </div>
            <div>
              <dt>{isMockMode() ? 'Issuing authority' : 'Issued by'}</dt>
              <dd>{pass.issuingAuthority}</dd>
            </div>
            <div>
              <dt>Pickup location</dt>
              <dd>{pass.pickupLocation}</dd>
            </div>
            <div>
              <dt>Issue date</dt>
              <dd>{formatDate(pass.issueDate)}</dd>
            </div>
            {pass.expirationDate && (
              <div>
                <dt>Expiration date</dt>
                <dd>{formatDate(pass.expirationDate)}</dd>
              </div>
            )}
          </dl>
          <footer className="release-pass__footer">
            <span className="table-sub">
              {isMockMode()
                ? 'This is a simulated release pass.'
                : 'Present this pass at pickup with valid ID.'}
            </span>
            <button
              type="button"
              className="btn btn--outline btn--sm no-print"
              onClick={() => handlePrintPass(pass.verificationCode)}
            >
              Print
            </button>
          </footer>
        </article>
      ))}
    </div>
  );
}
