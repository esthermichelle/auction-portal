import React, { useEffect, useId, useRef, useState } from 'react';
import {
  fetchListingBidHistory,
  fetchListingPass,
  normalizePassCode,
  validPassCode,
  verifyPassCode,
} from '../../api/adminInspection.js';
import { getErrorMessage } from '../../api/client.js';
import { ModalFrame } from '../ModalFrame.jsx';
import { amount, dateText, label } from './sessionDisplay.js';
import './adminInspection.css';

function Summary({ fields }) {
  return (
    <dl className="as-summary">
      {Object.entries(fields).map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function BidHistory({ listingId }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({});
  const key = JSON.stringify([listingId, page, revision]);
  const { result, error, checked } = state.key === key ? state : {};
  const loading = !result && !error;

  useEffect(() => {
    const controller = new AbortController();
    fetchListingBidHistory(listingId, {
      page,
      limit: 20,
      signal: controller.signal,
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (
          String(response?.listingId) !== String(listingId) ||
          !Array.isArray(response.bids) ||
          !response.pagination
        ) {
          throw new Error('Unexpected bid history response.');
        }
        setState({ key, result: response, checked: new Date().toISOString() });
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setState({
            key,
            error: getErrorMessage(err, 'Unable to load bid history.'),
          });
      });
    return () => controller.abort();
  }, [key, listingId, page]);

  function refresh() {
    setPage(1);
    setRevision((n) => n + 1);
  }
  const metadata = result?.pagination;
  const acceptingBids =
    result?.listingStatus === 'LIVE' &&
    result?.sessionStatus === 'LIVE' &&
    Date.parse(result?.startTime) <= Date.now() &&
    Date.now() < Date.parse(result?.endTime);
  return (
    <>
      <div className="as-inspection-toolbar">
        <p className="admin-description">
          Anonymized bid records, newest first. All times are Cairo time.
        </p>
        <button
          className="admin-secondary-button"
          type="button"
          disabled={loading}
          onClick={refresh}
        >
          Refresh bids
        </button>
      </div>
      {loading ? (
        <p role="status">Loading bid history…</p>
      ) : error ? (
        <div role="alert" className="admin-error">
          <p>{error}</p>
          <button
            type="button"
            className="admin-secondary-button"
            onClick={refresh}
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <p className="admin-description">Last checked {dateText(checked)}</p>
          <Summary
            fields={{
              'Highest bid':
                result.currentBidAmount == null
                  ? 'No bids yet'
                  : amount(result.currentBidAmount),
              'Minimum next bid': acceptingBids
                ? amount(result.minimumNextBid)
                : 'Bidding unavailable',
              'Starting price': amount(result.startingPrice),
              'Session status': label(result.sessionStatus),
            }}
          />
          {result.bids.length ? (
            <div
              className="admin-table-container as-bid-table"
              role="region"
              aria-label="Anonymized bid history"
              tabIndex={0}
            >
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Bid</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Placed at</th>
                  </tr>
                </thead>
                <tbody>
                  {result.bids.map((bid) => (
                    <tr key={bid.bidId}>
                      <td>#{bid.bidId}</td>
                      <td>{amount(bid.bidAmount)}</td>
                      <td>{dateText(bid.bidTimestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No bids on this page.</p>
          )}
          <nav className="admin-pagination" aria-label="Bid history pages">
            <span>{metadata.totalItems} bids</span>
            <div className="admin-pagination-controls">
              <button
                type="button"
                className="admin-secondary-button"
                disabled={!metadata.hasPrevPage}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </button>
              <span>
                Page {page} of {Math.max(1, metadata.totalPages)}
              </span>
              <button
                type="button"
                className="admin-secondary-button"
                disabled={!metadata.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </nav>
        </>
      )}
    </>
  );
}

function readPass(response) {
  const pass = response?.releasePass;
  if (
    !pass ||
    pass.listingId == null ||
    typeof pass.releasePassCode !== 'string' ||
    !pass.releasePassCode
  )
    throw new Error('Unexpected release pass response.');
  return pass;
}

function PassDetails({ pass }) {
  return (
    <Summary
      fields={{
        'Pass code': pass.releasePassCode,
        Listing: '#' + pass.listingId,
        Lot: pass.lotId == null ? '—' : '#' + pass.lotId,
        Winner: pass.winnerBidderId == null ? '—' : '#' + pass.winnerBidderId,
        Status: label(pass.releaseStatus),
        'Winning price': amount(pass.winningPrice),
        Issued: dateText(pass.issueDate),
      }}
    />
  );
}

function ReleasePass({ listingId }) {
  const [lookup, setLookup] = useState({});
  const [revision, setRevision] = useState(0);
  const [code, setCode] = useState('');
  const [verification, setVerification] = useState({});
  const verificationRequest = useRef(null);
  const fieldId = useId();
  const loading = !lookup.pass && !lookup.error && !lookup.missing;

  useEffect(() => {
    const controller = new AbortController();
    fetchListingPass(listingId, { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        const pass = readPass(response);
        if (String(pass.listingId) !== String(listingId))
          throw new Error('Release pass belongs to a different listing.');
        setLookup({ pass });
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setLookup(
            err.status === 404
              ? { missing: true }
              : { error: getErrorMessage(err, 'Unable to load release pass.') },
          );
      });
    return () => {
      controller.abort();
      verificationRequest.current?.abort();
      verificationRequest.current = null;
    };
  }, [listingId, revision]);

  function refresh() {
    verificationRequest.current?.abort();
    verificationRequest.current = null;
    setVerification({});
    setLookup({});
    setRevision((n) => n + 1);
  }

  function updateCode(value) {
    verificationRequest.current?.abort();
    verificationRequest.current = null;
    setCode(value);
    setVerification({});
  }

  async function verify(event) {
    event.preventDefault();
    if (verificationRequest.current) return;
    if (!validPassCode(code)) {
      setVerification({
        error:
          'Enter a code matching RP-XXXXXXXXXXXX (12 hexadecimal characters).',
      });
      return;
    }
    const controller = new AbortController();
    verificationRequest.current = controller;
    setVerification({ busy: true });
    try {
      const pass = readPass(
        await verifyPassCode(code, { signal: controller.signal }),
      );
      if (controller.signal.aborted) return;
      if (normalizePassCode(pass.releasePassCode) !== normalizePassCode(code))
        throw new Error('The returned pass code does not match your request.');
      if (String(pass.listingId) !== String(listingId)) {
        setVerification({
          error:
            'This code belongs to a different listing (#' +
            pass.listingId +
            ').',
        });
        return;
      }
      setVerification({ pass });
    } catch (err) {
      if (!controller.signal.aborted)
        setVerification({
          error: getErrorMessage(err, 'Unable to verify the release pass.'),
        });
    } finally {
      if (verificationRequest.current === controller)
        verificationRequest.current = null;
    }
  }

  return (
    <>
      <div className="as-inspection-toolbar">
        <p className="admin-description">
          Inspect the issued pass and verify a code against the current listing.
        </p>
        <button
          type="button"
          className="admin-secondary-button"
          disabled={loading}
          onClick={refresh}
        >
          Refresh pass
        </button>
      </div>
      {loading ? (
        <p role="status">Loading release pass…</p>
      ) : lookup.error ? (
        <p role="alert" className="admin-error">
          {lookup.error}
        </p>
      ) : lookup.missing ? (
        <p>No release pass found for this listing.</p>
      ) : (
        <PassDetails pass={lookup.pass} />
      )}
      <form
        className="as-verify-pass"
        onSubmit={verify}
        aria-busy={Boolean(verification.busy)}
      >
        <label htmlFor={fieldId}>Release pass code</label>
        <input
          id={fieldId}
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="RP-XXXXXXXXXXXX"
          value={code}
          onChange={(e) => updateCode(e.target.value)}
          required
        />
        <div className="as-actions">
          {lookup.pass && (
            <button
              type="button"
              className="admin-secondary-button"
              onClick={() => updateCode(lookup.pass.releasePassCode)}
            >
              Use issued code
            </button>
          )}
          <button
            type="submit"
            className="admin-secondary-button"
            disabled={verification.busy}
          >
            {verification.busy ? 'Verifying…' : 'Verify code'}
          </button>
        </div>
      </form>
      {verification.error && (
        <p role="alert" className="admin-error">
          {verification.error}
        </p>
      )}
      {verification.pass && (
        <section aria-label="Verification result">
          <p className="as-notice" role="status">
            Code matched listing #{listingId}. Recorded status:{' '}
            {label(verification.pass.releaseStatus)}.
          </p>
          <PassDetails pass={verification.pass} />
        </section>
      )}
    </>
  );
}

export default function AdminListingInspection({ listingId, kind, onClose }) {
  const headingId = useId();
  return (
    <ModalFrame open labelledBy={headingId} onClose={onClose}>
      <div className="as-inspection">
        <h2 id={headingId}>
          {kind === 'bids' ? 'Bid history' : 'Release pass'} · Listing #
          {listingId}
        </h2>
        {kind === 'bids' ? (
          <BidHistory listingId={listingId} />
        ) : (
          <ReleasePass listingId={listingId} />
        )}
        <div className="as-actions">
          <button
            type="button"
            className="admin-secondary-button"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}
