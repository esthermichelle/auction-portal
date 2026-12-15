import { findEligibilityContext } from './participations.repository.js';

export async function checkEligibility(bidderId, sessionId, client) {
  const bidder = await findEligibilityContext(
    bidderId,
    sessionId,
    client,
  );

  if (!bidder) {
    return {
      eligible: false,
      reasons: ['Bidder not found'],
    };
  }

  if (bidder.sessionId === null) {
    return {
      eligible: false,
      reasons: ['Auction session not found'],
    };
  }

  const reasons = [];

  if (bidder.accountStatus !== 'ACTIVE') {
    reasons.push('Account is not active');
  }

  if (bidder.verificationStatus !== 'VERIFIED') {
    reasons.push('Bidder is not verified');
  }

  if (bidder.bidderType === 'DEALER') {
    const todayUtc = new Date().toISOString().slice(0, 10);

    if (
      !bidder.taxCardExpiryDate ||
      bidder.taxCardExpiryDate < todayUtc
    ) {
      reasons.push('Dealer tax card has expired');
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}