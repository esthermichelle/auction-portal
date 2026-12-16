import { randomUUID } from 'node:crypto';
import { BIDDER_TYPES, SESSION_STATUSES, SESSION_TYPES, SESSION_TYPE_VALUES } from '../../config/constants.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import { buildPaginationMeta } from '../../utils/common.schema.js';
import * as repository from './participations.repository.js';

export async function checkEligibility(bidderId, sessionId, client) {
  const bidder = await repository.findEligibilityContext(bidderId, sessionId, client);
  if (!bidder) return { eligible: false, reasons: ['Bidder not found'] };
  if (bidder.sessionId === null) return { eligible: false, reasons: ['Auction session not found'] };

  const reasons = [];
  if (bidder.accountStatus !== 'ACTIVE') reasons.push('Account is not active');
  if (bidder.verificationStatus !== 'VERIFIED') reasons.push('Bidder is not verified');
  if (bidder.bidderType === BIDDER_TYPES.DEALER) {
    const todayUtc = new Date().toISOString().slice(0, 10);
    if (!bidder.taxCardExpiryDate || bidder.taxCardExpiryDate < todayUtc) {
      reasons.push('Dealer tax card has expired');
    }
  }
  if (!SESSION_TYPE_VALUES.includes(bidder.sessionType)) {
    reasons.push('Unsupported auction session type');
  } else if (bidder.sessionType === SESSION_TYPES.BULK_AND_SCRAP && bidder.bidderType !== BIDDER_TYPES.DEALER) {
    reasons.push('Only dealers can participate in bulk and scrap sessions');
  }
  return { eligible: reasons.length === 0, reasons };
}

// Local simulation only: no external provider or real funds are involved.
function simulatePayment() {
  return { paymentMethod: 'SIMULATED', transactionReference: `SIM-${randomUUID()}` };
}

function ensureRegistrationOpen(session) {
  if (!session) throw new AppError(404, 'Auction session not found');
  if (session.hasEnded) throw new AppError(409, 'Auction session has ended');
  if (session.sessionStatus !== SESSION_STATUSES.SCHEDULED || session.hasStarted) {
    throw new AppError(409, 'Auction session is not open for registration');
  }
}

export async function registerForSession(bidderId, sessionId) {
  return withTransaction(async (client) => {
    const session = await repository.lockRegistrationSession(sessionId, client);
    ensureRegistrationOpen(session);
    const eligibility = await checkEligibility(bidderId, sessionId, client);
    if (!eligibility.eligible) {
      throw new AppError(403, 'Bidder is not eligible', eligibility.reasons);
    }

    // The composite PK handles concurrent attempts without a redundant SELECT.
    const registration = await repository.insertParticipation(bidderId, sessionId, client);
    if (!registration) throw new AppError(409, 'Bidder already registered');

    const payment = await repository.insertDeposit({
      bidderId, sessionId, amount: session.depositAmount, ...simulatePayment(),
    }, client);
    if (!payment) throw new AppError(409, 'A deposit already exists for this session');
    return { registration, payment };
  });
}

export async function getMyParticipation(bidderId, sessionId) {
  const result = await repository.findParticipation(bidderId, sessionId);
  if (!result) throw new AppError(404, 'Participation not found');
  return result;
}

export async function getMyParticipations(bidderId, pagination) {
  const { items, totalItems } = await repository.listParticipations(bidderId, pagination);
  return { items, pagination: buildPaginationMeta({ ...pagination, totalItems }) };
}
