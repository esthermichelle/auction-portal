import React, { useEffect, useState } from 'react';
import { formatDate } from './adminFormat.js';
import { CreateSellerForm } from './CreateSellerForm.jsx';

function getAccountStatusBadgeClass(status) {
  if (status === 'ACTIVE') return 'badge badge--open';
  if (status === 'BANNED') return 'badge badge--closed';
  if (status === 'SUSPENDED' || status === 'DEFAULTED')
    return 'badge badge--warning';
  return 'badge badge--neutral';
}

function getVerificationBadgeClass(status) {
  if (status === 'VERIFIED') return 'badge badge--open';
  if (status === 'REJECTED') return 'badge badge--closed';
  if (status === 'PENDING') return 'badge badge--warning';
  return 'badge badge--neutral';
}

export function UsersVerificationTab({
  users = [],
  listLoading,
  listError,
  refreshTick,
  onLookupUser,
  onVerificationDecision,
  onStatusChange,
  onCreateSeller,
}) {
  const [userIdInput, setUserIdInput] = useState('');
  const [lookup, setLookup] = useState(null);
  const [lookedUpId, setLookedUpId] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [verificationFilter, setVerificationFilter] = useState('ALL');

  const [showCreateSeller, setShowCreateSeller] = useState(false);

  useEffect(() => {
    if (!lookedUpId) return undefined;

    let isCurrent = true;
    setLookupLoading(true);

    onLookupUser(lookedUpId)
      .then((userRecord) => {
        if (isCurrent) {
          setLookup(userRecord);
          setLookupError('');
        }
      })
      .catch((error) => {
        if (isCurrent) {
          setLookupError(error.message || 'User not found.');
        }
      })
      .finally(() => {
        if (isCurrent) setLookupLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [lookedUpId, onLookupUser, refreshTick]);

  async function handleLookupSubmit(event) {
    event.preventDefault();

    const requestedUserId = userIdInput.trim();

    if (!requestedUserId) return;

    setLookupLoading(true);
    setLookupError('');

    try {
      const userRecord = await onLookupUser(requestedUserId);
      setLookup(userRecord);
      setLookedUpId(requestedUserId);
    } catch (error) {
      setLookup(null);
      setLookedUpId('');
      setLookupError(error.message || 'User not found.');
    } finally {
      setLookupLoading(false);
    }
  }

  const filteredUsers = users.filter(
    (userRecord) =>
      verificationFilter !== 'PENDING' ||
      (userRecord.userRole === 'BIDDER' &&
        userRecord.verificationStatus === 'PENDING'),
  );

  function renderUserActions(userRecord) {
    return (
      <div className="admin-actions-cell">
        {userRecord.userRole === 'ADMIN' ? (
          <span className="table-sub">Protected role</span>
        ) : (
          <>
            {userRecord.userRole === 'BIDDER' &&
              userRecord.verificationStatus !== 'VERIFIED' && (
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={() =>
                    onVerificationDecision(userRecord, 'VERIFIED')
                  }
                >
                  Verify
                </button>
              )}

            {userRecord.userRole === 'BIDDER' &&
              userRecord.verificationStatus !== 'REJECTED' && (
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  onClick={() =>
                    onVerificationDecision(userRecord, 'REJECTED')
                  }
                >
                  Reject verification
                </button>
              )}

            {userRecord.accountStatus !== 'SUSPENDED' && (
              <button
                type="button"
                className="btn btn--outline btn--sm"
                onClick={() =>
                  onStatusChange(userRecord, 'SUSPENDED')
                }
              >
                Suspend
              </button>
            )}

            {userRecord.accountStatus !== 'BANNED' && (
              <button
                type="button"
                className="btn btn--danger btn--sm"
                onClick={() => onStatusChange(userRecord, 'BANNED')}
              >
                Ban
              </button>
            )}

            {userRecord.accountStatus !== 'ACTIVE' && (
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => onStatusChange(userRecord, 'ACTIVE')}
              >
                Activate
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <section aria-label="Users and bidder verification">
      <form className="filter-bar" onSubmit={handleLookupSubmit}>
        <input
          className="filter-input"
          aria-label="Lookup user by ID"
          placeholder="Look up user by ID"
          value={userIdInput}
          disabled={lookupLoading}
          onChange={(event) => setUserIdInput(event.target.value)}
        />

        <button
          type="submit"
          className="btn btn--primary btn--sm"
          disabled={!userIdInput.trim() || lookupLoading}
        >
          {lookupLoading ? 'Loading…' : 'Fetch user'}
        </button>
      </form>

      {lookupError && (
        <p className="alert alert--error" role="alert">
          {lookupError}
        </p>
      )}

      {lookupLoading && (
        <div className="empty-card" role="status">
          Loading user…
        </div>
      )}

      {lookup && !lookupLoading && (
        <article className="session-card">
          <h3>
            User #{lookup.userId} — {lookup.username}
          </h3>

          <p>
            {lookup.email} · {lookup.userRole}
          </p>

          <p>
            {lookup.companyName ||
              [lookup.fname, lookup.lname].filter(Boolean).join(' ') ||
              '—'}
            {' · '}
            {formatDate(lookup.createdAt)}
          </p>

          {renderUserActions(lookup)}
        </article>
      )}

      <div className="admin-toolbar">
        <h3 className="admin-section-title">
          User Directory &amp; Verification Queue
        </h3>

        <select
          className="filter-select"
          aria-label="Filter user directory"
          value={verificationFilter}
          onChange={(event) =>
            setVerificationFilter(event.target.value)
          }
        >
          <option value="ALL">All users</option>
          <option value="PENDING">
            Pending bidder verifications
          </option>
        </select>

        {onCreateSeller && !showCreateSeller && (
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => setShowCreateSeller(true)}
          >
            + Create Seller
          </button>
        )}
      </div>

      {showCreateSeller && onCreateSeller && (
        <CreateSellerForm
          onCreate={async (payload) => {
            await onCreateSeller(payload);
            setVerificationFilter('ALL');
            setShowCreateSeller(false);
          }}
          onCancel={() => setShowCreateSeller(false)}
        />
      )}

      {listLoading ? (
        <div className="empty-card">Loading users…</div>
      ) : listError ? (
        <div className="alert alert--info" role="status">
          {listError} Use the User ID lookup above to manage individual
          accounts via <code>GET /api/users/:userId</code>.
        </div>
      ) : !filteredUsers.length ? (
        <div className="empty-card">
          No users match this filter.
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role / Type</th>
                <th>Verification</th>
                <th>Account Status</th>
                <th>Details</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {filteredUsers.map((userRecord) => (
                <tr key={userRecord.userId}>
                  <td>
                    <strong>#{userRecord.userId}</strong>{' '}
                    {userRecord.username}

                    <div className="table-sub">
                      {userRecord.email}
                    </div>
                  </td>

                  <td>
                    {userRecord.userRole}
                    {userRecord.bidderType &&
                      ` · ${userRecord.bidderType}`}
                  </td>

                  <td>
                    <span
                      className={getVerificationBadgeClass(
                        userRecord.verificationStatus,
                      )}
                    >
                      {userRecord.verificationStatus || '—'}
                    </span>
                  </td>

                  <td>
                    <span
                      className={getAccountStatusBadgeClass(
                        userRecord.accountStatus,
                      )}
                    >
                      {userRecord.accountStatus}
                    </span>
                  </td>

                  <td>
                    {userRecord.companyName ||
                      [userRecord.fname, userRecord.lname]
                        .filter(Boolean)
                        .join(' ') ||
                      userRecord.department ||
                      '—'}

                    {userRecord.taxCardExpiryDate && (
                      <div className="table-sub">
                        Tax exp: {formatDate(userRecord.taxCardExpiryDate)}
                      </div>
                    )}
                  </td>

                  <td>{renderUserActions(userRecord)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}