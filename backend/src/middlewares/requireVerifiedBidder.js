import { AppError } from '../errors/AppError.js';

export function requireVerifiedBidder(req, _res, next) {
  if (!req.user) {
    return next(new AppError(401, 'Authentication required'));
  }

  if (req.user.userRole !== 'BIDDER') {
    return next(new AppError(403, 'Forbidden'));
  }

  if (req.user.verificationStatus !== 'VERIFIED') {
    return next(new AppError(403, 'Bidder account must be verified'));
  }

  if (req.user.bidderType === 'DEALER') {
    // taxCardExpiryDate is formatted as YYYY-MM-DD in SQL, so lexical order
    // matches calendar order against today's UTC date string.
    const todayUtc = new Date().toISOString().slice(0, 10);
    if (!req.user.taxCardExpiryDate || req.user.taxCardExpiryDate < todayUtc) {
      return next(new AppError(403, 'Dealer tax card has expired'));
    }
  }

  next();
}
