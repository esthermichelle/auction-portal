import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchAdminUsers } from '../api/adminDirectory.js';
import AdminStaffForm from '../components/admin/AdminStaffForm.jsx';
import AdminUserDetails, {
  userName,
} from '../components/admin/AdminUserDetails.jsx';
import {
  ErrorBlock,
  Field,
  PageControls,
  PageHeading,
  SelectFilter,
  Status,
  usePagedRecords,
} from '../components/admin/adminGovernanceShared.jsx';
import { label } from '../components/admin/sessionDisplay.js';
const empty = {
  search: '',
  userRole: '',
  accountStatus: '',
  verificationStatus: '',
  bidderType: '',
};

export default function AdminUsersPage() {
  const [params] = useSearchParams();
  const initial =
    params.get('queue') === 'pending'
      ? { ...empty, userRole: 'BIDDER', verificationStatus: 'PENDING' }
      : empty;
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  const [userId, setUserId] = useState(null);
  const [createRole, setCreateRole] = useState(null);
  const [notice, setNotice] = useState('');
  const read = useCallback(
    (options) => fetchAdminUsers({ ...filters, ...options }),
    [filters],
  );
  const { result, error, loading, refresh } = usePagedRecords(
    read,
    filters,
    page,
    setPage,
  );
  function apply(values) {
    setFilters(values);
    setDraft(values);
    setPage(1);
    setNotice('');
  }
  function change(key, value) {
    setDraft((v) => ({ ...v, [key]: value }));
  }
  const pending =
    filters.userRole === 'BIDDER' && filters.verificationStatus === 'PENDING';
  return (
    <section className="ag-panel">
      <PageHeading
        title="Users"
        description="Review bidder verification requests, manage account access, and create staff accounts."
      >
        <div className="ag-row-actions">
          <button
            type="button"
            className="admin-secondary-button"
            onClick={() => setCreateRole('ADMIN')}
          >
            Create admin
          </button>
          <button
            type="button"
            className="ag-primary"
            onClick={() => setCreateRole('SELLER')}
          >
            Create seller
          </button>
        </div>
      </PageHeading>
      <div className="ag-tabs" role="group" aria-label="User list">
        <button
          type="button"
          aria-pressed={!pending}
          onClick={() => apply(empty)}
        >
          All users
        </button>
        <button
          type="button"
          aria-pressed={pending}
          onClick={() =>
            apply({
              ...empty,
              userRole: 'BIDDER',
              verificationStatus: 'PENDING',
            })
          }
        >
          Pending verifications
        </button>
      </div>
      <form
        className="ag-filters"
        onSubmit={(e) => {
          e.preventDefault();
          apply({ ...draft, search: draft.search.trim() });
        }}
      >
        <Field name="Search users" wide>
          <input
            type="search"
            value={draft.search}
            onChange={(e) => change('search', e.target.value)}
            placeholder="Name, email or username"
          />
        </Field>
        <SelectFilter
          name="Role"
          value={draft.userRole}
          values={['ADMIN', 'SELLER', 'BIDDER']}
          onChange={(v) =>
            setDraft((d) => ({
              ...d,
              userRole: v,
              ...(v && v !== 'BIDDER'
                ? { bidderType: '', verificationStatus: '' }
                : {}),
            }))
          }
        />
        <SelectFilter
          name="Account status"
          value={draft.accountStatus}
          values={['ACTIVE', 'SUSPENDED', 'BANNED', 'DEFAULTED']}
          onChange={(v) => change('accountStatus', v)}
        />
        {(!draft.userRole || draft.userRole === 'BIDDER') && (
          <>
            <SelectFilter
              name="Verification"
              value={draft.verificationStatus}
              values={['PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED']}
              onChange={(v) => change('verificationStatus', v)}
            />
            <SelectFilter
              name="Bidder type"
              value={draft.bidderType}
              values={['INDIVIDUAL', 'DEALER']}
              onChange={(v) => change('bidderType', v)}
            />
          </>
        )}
        <button type="submit" className="ag-primary">
          Apply filters
        </button>
        <button
          type="button"
          className="admin-secondary-button"
          onClick={() => apply(empty)}
        >
          Clear
        </button>
        <button
          type="button"
          className="admin-secondary-button"
          disabled={loading}
          onClick={() => {
            setNotice('');
            refresh();
          }}
        >
          Refresh
        </button>
      </form>
      {notice && (
        <p role="status" className="ag-notice">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">Loading users…</p>
      ) : error ? (
        <ErrorBlock error={error} retry={refresh} />
      ) : (
        <>
          {result.data.length ? (
            <div
              className="admin-table-container"
              role="region"
              aria-label="User directory"
              tabIndex={0}
            >
              <table className="admin-table">
                <thead>
                  <tr>
                    {[
                      'User',
                      'Role',
                      'Account status',
                      'Verification',
                      'Review',
                    ].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.data.map((user) => (
                    <tr key={user.userId}>
                      <td>
                        <strong>{userName(user)}</strong>
                        <span className="admin-cell-secondary">
                          #{user.userId} · {user.username}
                        </span>
                        <span className="admin-cell-secondary">
                          {user.email}
                        </span>
                      </td>
                      <td>
                        {label(user.userRole)}
                        {user.bidderType && (
                          <span className="admin-cell-secondary">
                            {label(user.bidderType)}
                          </span>
                        )}
                      </td>
                      <td>
                        <Status value={user.accountStatus} />
                      </td>
                      <td>
                        {user.userRole === 'BIDDER' ? (
                          <Status value={user.verificationStatus} />
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <button
                          className="admin-secondary-button"
                          type="button"
                          aria-label={`Review user #${user.userId}`}
                          onClick={() => setUserId(user.userId)}
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="admin-empty">
              <p>No users match the selected filters.</p>
            </div>
          )}
          <PageControls
            page={page}
            metadata={result.pagination}
            setPage={setPage}
            name="users"
          />
        </>
      )}
      {userId !== null && (
        <AdminUserDetails
          userId={userId}
          onClose={() => setUserId(null)}
          onChanged={refresh}
        />
      )}
      {createRole && (
        <AdminStaffForm
          role={createRole}
          onClose={() => setCreateRole(null)}
          onSaved={(message) => {
            setCreateRole(null);
            refresh();
            setNotice(message);
          }}
        />
      )}
    </section>
  );
}
