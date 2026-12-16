import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const ROLE_COPY = {
  ADMIN: {
    title: 'Admin dashboard',
    description:
      'Admin home. Session, settlement and audit screens arrive in later issues.',
  },
  SELLER: {
    title: 'Seller dashboard',
    description:
      'Seller home. Lot, session and listing management arrive in later issues.',
  },
  BIDDER: {
    title: 'Bidder dashboard',
    description:
      'Bidder home. Browsing auctions and bidding arrive in later issues.',
  },
};

export function RoleHomePage({ role: roleProp }) {
  const { user, isDefaulted, isDealerTaxExpired } = useAuth();
  const role = roleProp ?? user?.userRole;
  const copy = ROLE_COPY[role] ?? { title: 'Home', description: '' };

  return (
    <section>
      <h1>{copy.title}</h1>
      <p>{copy.description}</p>
      {user ? (
        <p>
          Signed in as {user.email ?? 'unknown user'} ({user.userRole ?? role}).
        </p>
      ) : null}

      {user?.bidderType ? (
        <dl className="account-summary">
          <div>
            <dt>Bidder type</dt>
            <dd>{user.bidderType}</dd>
          </div>
          {user.verificationStatus ? (
            <div>
              <dt>Verification status</dt>
              <dd>{user.verificationStatus}</dd>
            </div>
          ) : null}
          {user.taxCardExpiryDate ? (
            <div>
              <dt>Tax card expiry date</dt>
              <dd>{user.taxCardExpiryDate}</dd>
            </div>
          ) : null}
          <div>
            <dt>Account status</dt>
            <dd>{user.accountStatus ?? '—'}</dd>
          </div>
        </dl>
      ) : null}

      {isDefaulted ? (
        <p>
          Bidding and account changes are disabled while your account is
          read-only.
        </p>
      ) : null}
      {isDealerTaxExpired ? (
        <p>Renew your dealer documents before entering new auction sessions.</p>
      ) : null}

      {role === 'ADMIN' ? (
        <p>
          <Link to="/admin/audit-logs">View audit logs</Link>
        </p>
      ) : null}
    </section>
  );
}
