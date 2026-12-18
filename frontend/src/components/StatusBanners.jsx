import { useContext } from 'react';
import { AuthContext, isDealerTaxCardExpired } from '../context/AuthContext.jsx';

/**
 * Account-status warnings. Props may be passed explicitly (useful in tests
 * and isolated rendering); otherwise values come from AuthContext.
 * These banners mirror backend enforcement — the backend remains
 * responsible for rejecting unauthorized mutations.
 */
export function StatusBanners({ user: userProp, isDefaulted, isDealerTaxExpired: taxExpiredProp } = {}) {
  const context = useContext(AuthContext);
  const user = userProp ?? context?.user ?? null;
  const extendedProfile = context?.extendedProfile?.userId === user?.userId
    ? context.extendedProfile
    : null;
  const profile = extendedProfile?.data;
  const defaulted =
    isDefaulted ?? context?.isDefaulted ?? user?.accountStatus === 'DEFAULTED';
  const taxExpired =
    taxExpiredProp ?? context?.isDealerTaxExpired ?? isDealerTaxCardExpired(user);

  if (!defaulted && !taxExpired) return null;

  return (
    <div className="status-banners">
      {defaulted ? (
        <p className="status-banner warning" role="status">
          Your account is in read-only mode because of a missed installment deadline. Bidding and account changes are disabled.
          {profile?.defaultReason ? ` Reason: ${profile.defaultReason}` : null}
          {!profile?.defaultReason && extendedProfile?.loading ? ' Loading account details…' : null}
          {!profile?.defaultReason && extendedProfile?.error ? ` ${extendedProfile.error}` : null}
        </p>
      ) : null}
      {user?.userRole === 'BIDDER' && user?.verificationStatus === 'REJECTED' ? (
        <p className="status-banner warning" role="status">
          Your bidder verification was rejected.
          {profile?.rejectionReason ? ` Reason: ${profile.rejectionReason}` : null}
          {!profile?.rejectionReason && extendedProfile?.loading ? ' Loading account details…' : null}
          {!profile?.rejectionReason && extendedProfile?.error ? ` ${extendedProfile.error}` : null}
        </p>
      ) : null}
      {taxExpired ? (
        <p className="status-banner warning" role="status">
          Your dealer tax card has expired. Renew your documents before
          entering new auction sessions.
        </p>
      ) : null}
    </div>
  );
}
