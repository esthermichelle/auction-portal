import { useEffect, useState } from 'react';
import {
  createAdminUser,
  createSellerUser,
  fetchAdminUsersPage,
  fetchUserById,
  getAllowedStatusTargets,
  getAllowedVerificationActions,
  updateBidderVerification,
  updateUserAccountStatus,
} from '../api/admin.js';
import { getErrorMessage } from '../api/client.js';
import { PaginationControls } from '../components/bidder/PaginationControls.jsx';
import { ModalFrame } from '../components/bidder/ModalFrame.jsx';

const detailLabels = {
  fname: 'First name', minit: 'Middle name', lname: 'Last name',
  userId: 'User ID', nationalId: 'National ID', userRole: 'Role',
  createdAt: 'Created', taxCardExpiryDate: 'Tax card expiry date',
};

function detailLabel(key) {
  return detailLabels[key] ?? key.replace(/[A-Z]/g, letter => ' ' + letter.toLowerCase())
    .replace(/^./, letter => letter.toUpperCase());
}

function detailValue(key, value) {
  if (key === 'createdAt' && Number.isFinite(Date.parse(value))) {
    return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  }
  return String(value);
}

const FILTERS = {
  userRole: '',
  accountStatus: '',
  verificationStatus: '',
  bidderType: '',
  search: '',
};
const STAFF_FIELDS = {
  email: '', username: '', password: '', fname: '', minit: '', lname: '',
  nationalId: '', department: '', reason: '', employeeCode: '',
};

function FieldError({ error }) {
  return error ? <p className="alert alert--error" role="alert">{error}</p> : null;
}

export function AdminUsersPage() {
  const [filters, setFilters] = useState(FILTERS);
  const [page, setPage] = useState(1);
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState('');
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [staffRole, setStaffRole] = useState(null);
  const [staffForm, setStaffForm] = useState(STAFF_FIELDS);
  const [staffError, setStaffError] = useState('');
  const [staffSubmitting, setStaffSubmitting] = useState(false);
  const [statusTarget, setStatusTarget] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [verificationReason, setVerificationReason] = useState('');
  const [mutationError, setMutationError] = useState('');
  const [mutating, setMutating] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    fetchAdminUsersPage({ ...filters, page, limit: 20 }, { signal: controller.signal })
      .then((result) => {
        if (!active) return;
        setUsers(result.data);
        setPagination(result.pagination);
        setDirectoryError('');
      })
      .catch((caughtError) => {
        if (active && caughtError?.name !== 'AbortError') {
          setUsers([]);
          setDirectoryError(getErrorMessage(caughtError, 'Could not load the user directory.'));
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [filters, page, refreshTick]);

  useEffect(() => {
    if (!selectedUserId) {
      setSelectedUser(null);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setDetailLoading(true);
    setDetailError('');
    fetchUserById(selectedUserId, { signal: controller.signal })
      .then((user) => { if (active) setSelectedUser(user); })
      .catch((caughtError) => {
        if (active && caughtError?.name !== 'AbortError') setDetailError(getErrorMessage(caughtError, 'Could not load user details.'));
      })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [selectedUserId, refreshTick]);

  function setFilter(name, value) {
    setFilters((previous) => ({ ...previous, [name]: value }));
    setPage(1);
  }

  function resetFilters() {
    setFilters(FILTERS);
    setPage(1);
  }

  function openStaffDialog(role) {
    setStaffRole(role);
    setStaffForm(STAFF_FIELDS);
    setStaffError('');
  }

  async function submitStaff(event) {
    event.preventDefault();
    setStaffSubmitting(true);
    setStaffError('');
    const payload = {
      email: staffForm.email,
      username: staffForm.username,
      password: staffForm.password,
      fname: staffForm.fname,
      minit: staffForm.minit || null,
      lname: staffForm.lname,
      nationalId: staffForm.nationalId,
      department: staffForm.department,
      reason: staffForm.reason || null,
      ...(staffRole === 'SELLER' ? { employeeCode: staffForm.employeeCode } : {}),
    };
    try {
      if (staffRole === 'ADMIN') await createAdminUser(payload);
      else await createSellerUser(payload);
      setStaffRole(null);
      setStaffForm(STAFF_FIELDS);
      setRefreshTick((tick) => tick + 1);
    } catch (caughtError) {
      setStaffError(getErrorMessage(caughtError, 'Could not create this staff account.'));
    } finally {
      setStaffSubmitting(false);
    }
  }

  async function applyStatusChange() {
    if (!selectedUser || !statusTarget || !statusReason.trim()) {
      setMutationError('A reason is required for every account status change.');
      return;
    }
    setMutating(true);
    setMutationError('');
    try {
      await updateUserAccountStatus(selectedUser.userId, { accountStatus: statusTarget, reason: statusReason });
      setStatusReason('');
      await refreshSelectedAndDirectory();
    } catch (caughtError) {
      setMutationError(getErrorMessage(caughtError, 'Could not update account status.'));
    } finally {
      setMutating(false);
    }
  }

  async function applyVerification(verificationStatus) {
    if (!selectedUser) return;
    if (verificationStatus === 'REJECTED' && !verificationReason.trim()) {
      setMutationError('A rejection reason is required.');
      return;
    }
    setMutating(true);
    setMutationError('');
    try {
      await updateBidderVerification(selectedUser.userId, {
        verificationStatus,
        ...(verificationStatus === 'REJECTED' ? { reason: verificationReason } : {}),
      });
      setVerificationReason('');
      await refreshSelectedAndDirectory();
    } catch (caughtError) {
      setMutationError(getErrorMessage(caughtError, 'Could not update bidder verification.'));
    } finally {
      setMutating(false);
    }
  }

  async function refreshSelectedAndDirectory() {
    setRefreshTick((tick) => tick + 1);
    const updated = await fetchUserById(selectedUser.userId);
    setSelectedUser(updated);
  }

  const verificationActions = selectedUser ? getAllowedVerificationActions(selectedUser) : null;
  const statusTargets = selectedUser ? getAllowedStatusTargets(selectedUser) : [];

  return (
    <section className="portal-page admin-users" aria-labelledby="admin-users-title">
      <header className="page-header"><div><p className="eyebrow">Admin workspace</p><h1 id="admin-users-title">Users & Governance</h1></div></header>
      <div className="admin-user-toolbar">
        <button type="button" className="btn btn--primary" onClick={() => openStaffDialog('ADMIN')}>Create Admin</button>
        <button type="button" className="btn btn--outline" onClick={() => openStaffDialog('SELLER')}>Create Seller</button>
      </div>
      <div className="admin-user-filters">
        <label className="admin-field">Search<input value={filters.search} onChange={(event) => setFilter('search', event.target.value)} /></label>
        <label className="admin-field">Role<select value={filters.userRole} onChange={(event) => setFilter('userRole', event.target.value)}><option value="">All roles</option><option value="ADMIN">Admin</option><option value="SELLER">Seller</option><option value="BIDDER">Bidder</option></select></label>
        <label className="admin-field">Account status<select value={filters.accountStatus} onChange={(event) => setFilter('accountStatus', event.target.value)}><option value="">All account statuses</option>{['ACTIVE', 'SUSPENDED', 'BANNED', 'DEFAULTED'].map((status) => <option key={status}>{status}</option>)}</select></label>
        <label className="admin-field">Verification<select value={filters.verificationStatus} onChange={(event) => setFilter('verificationStatus', event.target.value)}><option value="">All verification states</option>{['PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED'].map((status) => <option key={status}>{status}</option>)}</select></label>
        <label className="admin-field">Bidder type<select value={filters.bidderType} onChange={(event) => setFilter('bidderType', event.target.value)}><option value="">All bidder types</option><option value="INDIVIDUAL">Individual</option><option value="DEALER">Dealer</option></select></label>
        <button type="button" className="btn btn--outline" onClick={resetFilters}>Reset Filters</button>
        <button type="button" className="btn btn--outline" onClick={() => { setFilter('verificationStatus', filters.verificationStatus === 'PENDING' ? '' : 'PENDING'); }}>Pending Verifications</button>
      </div>
      {directoryError ? <p className="alert alert--error" role="alert">{directoryError}</p> : null}
      {loading ? <p role="status">Loading users…</p> : null}
      {!loading && !directoryError && users.length === 0 ? <p className="empty-card">No users match these filters.</p> : null}
      <div className="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Account</th><th>Verification</th><th>Bidder type</th><th>Actions</th></tr></thead><tbody>
        {users.map((user) => <tr key={user.userId}><td>{user.username}<br /><small>{user.email}</small></td><td>{user.userRole}</td><td>{user.accountStatus}</td><td>{user.verificationStatus ?? '—'}</td><td>{user.bidderType ?? '—'}</td><td><button type="button" className="btn btn--outline btn--sm" onClick={() => { setMutationError(''); setSelectedUserId(user.userId); }}>View details</button></td></tr>)}
      </tbody></table></div>
      <PaginationControls pagination={pagination} onPageChange={setPage} label="Users" />

      <ModalFrame open={Boolean(staffRole)} onClose={() => { if (!staffSubmitting) setStaffRole(null); }} dismissible={!staffSubmitting} labelledBy="staff-dialog-title">
        <h2 id="staff-dialog-title">Create {staffRole === 'ADMIN' ? 'Admin' : 'Seller'}</h2>
        <form className="admin-staff-form" onSubmit={submitStaff}>
          <label className="admin-field">Email<input type="email" required value={staffForm.email} onChange={(event) => setStaffForm({ ...staffForm, email: event.target.value })} /></label>
          <label className="admin-field">Username<input required minLength={3} maxLength={50} value={staffForm.username} onChange={(event) => setStaffForm({ ...staffForm, username: event.target.value })} /></label>
          <label className="admin-field">Password<input type="password" required minLength={12} maxLength={128} value={staffForm.password} onChange={(event) => setStaffForm({ ...staffForm, password: event.target.value })} /></label>
          <label className="admin-field">First name<input required value={staffForm.fname} onChange={(event) => setStaffForm({ ...staffForm, fname: event.target.value })} /></label>
          <label className="admin-field">Middle initial<input value={staffForm.minit} onChange={(event) => setStaffForm({ ...staffForm, minit: event.target.value })} /></label>
          <label className="admin-field">Last name<input required value={staffForm.lname} onChange={(event) => setStaffForm({ ...staffForm, lname: event.target.value })} /></label>
          <label className="admin-field">National ID<input required pattern="[0-9]{14}" maxLength={14} value={staffForm.nationalId} onChange={(event) => setStaffForm({ ...staffForm, nationalId: event.target.value })} /></label>
          <label className="admin-field">Department<input required maxLength={150} value={staffForm.department} onChange={(event) => setStaffForm({ ...staffForm, department: event.target.value })} /></label>
          {staffRole === 'SELLER' ? <label className="admin-field">Employee code<input required maxLength={50} value={staffForm.employeeCode} onChange={(event) => setStaffForm({ ...staffForm, employeeCode: event.target.value })} /></label> : null}
          <label className="admin-field">Reason (optional)<textarea maxLength={500} value={staffForm.reason} onChange={(event) => setStaffForm({ ...staffForm, reason: event.target.value })} /></label>
          <FieldError error={staffError} />
          <div className="admin-actions-cell"><button type="button" className="btn btn--outline" disabled={staffSubmitting} onClick={() => setStaffRole(null)}>Cancel</button><button type="submit" className="btn btn--primary" disabled={staffSubmitting}>{staffSubmitting ? 'Creating…' : 'Create account'}</button></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(selectedUserId)} onClose={() => { if (!mutating) setSelectedUserId(null); }} dismissible={!mutating} labelledBy="user-detail-title">
        <div className="admin-user-detail">
          <h2 id="user-detail-title">User details</h2>
          {detailLoading ? <p role="status">Loading user details…</p> : null}
          {detailError ? <FieldError error={detailError} /> : null}
          {selectedUser ? <>
            <dl className="detail-grid">
              {Object.entries(selectedUser).filter(([key, value]) => !/password/i.test(key) && value != null && typeof value !== 'object').map(([key, value]) => <div key={key}><dt>{detailLabel(key)}</dt><dd>{detailValue(key, value)}</dd></div>)}
            </dl>
            {selectedUser.userRole === 'ADMIN' ? <p>Admin accounts are protected; account status cannot be changed.</p> : statusTargets.length ? (
              <section><h3>Account status</h3><label className="admin-field">New status<select value={statusTarget} onChange={(event) => setStatusTarget(event.target.value)}><option value="">Choose allowed status</option>{statusTargets.map((status) => <option key={status}>{status}</option>)}</select></label><label className="admin-field">Reason (required)<textarea value={statusReason} onChange={(event) => setStatusReason(event.target.value)} required maxLength={500} /></label><button type="button" className="btn btn--primary" disabled={mutating || !statusTarget || !statusReason.trim()} onClick={applyStatusChange}>Update status</button></section>
            ) : <p>No account status transitions are available.</p>}
            {selectedUser.userRole === 'BIDDER' ? <section><h3>Bidder verification</h3>{verificationActions?.blockedReason ? <p className="alert alert--error">{verificationActions.blockedReason}</p> : null}{verificationActions?.canApprove ? <button type="button" className="btn btn--primary" disabled={mutating} onClick={() => applyVerification('VERIFIED')}>Approve verification</button> : selectedUser.verificationStatus === 'PENDING' && selectedUser.bidderType === 'DEALER' ? <p>Dealer tax card is expired; approval is blocked.</p> : null}{verificationActions?.canReject ? <><label className="admin-field">Rejection reason (required)<textarea value={verificationReason} onChange={(event) => setVerificationReason(event.target.value)} required maxLength={500} /></label><button type="button" className="btn btn--danger" disabled={mutating || !verificationReason.trim()} onClick={() => applyVerification('REJECTED')}>Reject verification</button></> : null}</section> : null}
          </> : null}
          <FieldError error={mutationError} />
          <button type="button" className="btn btn--outline" disabled={mutating} onClick={() => setSelectedUserId(null)}>Close</button>
        </div>
      </ModalFrame>
    </section>
  );
}
