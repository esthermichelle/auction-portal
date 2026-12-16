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

export function RoleHomePage({ role }) {
  const { user } = useAuth();
  const copy = ROLE_COPY[role] ?? { title: 'Home', description: '' };

  return (
    <section>
      <h1>{copy.title}</h1>
      <p>{copy.description}</p>
      {user ? (
        <p>
          Signed in as {user.email ?? 'unknown user'} ({user.role ?? role}).
        </p>
      ) : null}
    </section>
  );
}
