import {
  AUDIT_ACTOR_TYPES,
  LISTING_STATUSES,
  LOT_STATUSES,
  PAYMENT_STATUSES,
  PAYMENT_TYPES,
  REFUND_STATUSES,
  USER_ACCOUNT_STATUSES,
  USER_AUDIT_ACTIONS,
  USER_ROLES,
} from '../../config/constants.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import {
  buildPaginationMeta,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
} from '../../utils/common.schema.js';
import { createSimulatedPaymentDetails } from '../../utils/simulated-payment.js';
import { insertUserAuditLog } from '../audit/audit.service.js';
import * as listingsRepository from '../listings/listings.repository.js';
import * as lotsRepository from '../lots/lots.repository.js';
import * as participationsRepository from '../participations/participations.repository.js';
import * as sessionsRepository from '../sessions/sessions.repository.js';
import * as usersRepository from '../users/users.repository.js';
import * as paymentsRepository from './payments.repository.js';

const UNSETTLED_LISTING_STATUSES = new Set([
  LISTING_STATUSES.AWAITING_DOWN_PAYMENT,
  LISTING_STATUSES.AWAITING_FINAL_PAYMENT,
]);

function compareBigIntIds(a, b) {
  const left = BigInt(a);
  const right = BigInt(b);
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function buildDefaultAuditDescription({
  sessionId,
  targetListingId,
  paymentId,
  paymentType,
  cascadedListingIds,
  previousAccountStatus,
  newAccountStatus,
}) {
  const parts = [
    `Overdue ${paymentType} (payment ${paymentId}) on listing ${targetListingId} in session ${sessionId}`,
  ];
  if (cascadedListingIds.length > 0) {
    parts.push(`cascaded default to listings ${cascadedListingIds.join(', ')}`);
  }
  parts.push('deposit forfeited');
  if (previousAccountStatus !== newAccountStatus) {
    parts.push(`account set to ${newAccountStatus}`);
  } else {
    parts.push(`account status kept as ${previousAccountStatus}`);
  }
  return parts.join('; ');
}

export async function listMyPayments(
  bidderId,
  {
    page = DEFAULT_PAGE,
    limit = DEFAULT_LIMIT,
    paymentType = null,
    paymentStatus = null,
  } = {},
) {
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { items, totalItems } = await paymentsRepository.listPaymentsByBidder(
    bidderId,
    { paymentType, paymentStatus, limit, offset },
  );

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function getPaymentById(user, paymentId) {
  const payment = await paymentsRepository.findPaymentById(paymentId);
  if (!payment) {
    throw new AppError(404, 'Payment not found');
  }

  if (
    user.userRole === USER_ROLES.BIDDER &&
    String(payment.bidderId) !== String(user.userId)
  ) {
    throw new AppError(403, 'You do not have access to this payment');
  }

  return payment;
}

export async function payInstallment(bidderId, paymentId) {
  return withTransaction(async (client) => {
    const context = await paymentsRepository.findPaymentSettlementContext(
      paymentId,
      client,
    );
    if (!context) {
      throw new AppError(404, 'Payment not found');
    }
    if (String(context.bidderId) !== String(bidderId)) {
      throw new AppError(403, 'You do not own this payment');
    }
    if (
      context.paymentType === PAYMENT_TYPES.DEPOSIT ||
      context.listingId === null ||
      context.sessionId === null
    ) {
      throw new AppError(
        409,
        'Only installment payments can be settled through this endpoint',
      );
    }

    const isFinalBalance = context.paymentType === PAYMENT_TYPES.FINAL_BALANCE;

    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> [LOT -> PARTICIPATES_IN] -> PAYMENT -> USER.
    const session = await listingsRepository.lockSessionForDecision(
      context.sessionId,
      client,
    );
    if (!session) {
      throw new AppError(404, 'Auction session not found');
    }

    const listing = await listingsRepository.lockListingForDecision(
      context.sessionId,
      context.listingId,
      client,
    );
    if (!listing) {
      throw new AppError(404, 'Auction listing not found');
    }

    let lockedParticipation = null;
    if (isFinalBalance) {
      await lotsRepository.lockLotById(listing.lotId, client);
      lockedParticipation = await participationsRepository.lockParticipation(
        bidderId,
        context.sessionId,
        client,
      );
    }

    const installments = await paymentsRepository.lockListingInstallments(
      context.listingId,
      client,
    );

    const user = await listingsRepository.lockUserAccountStatus(
      bidderId,
      client,
    );
    if (!user || user.accountStatus !== USER_ACCOUNT_STATUSES.ACTIVE) {
      throw new AppError(403, 'Account is not active. Please contact support.');
    }

    const targetPayment = installments.find(
      (row) => String(row.paymentId) === String(paymentId),
    );
    if (!targetPayment) {
      throw new AppError(404, 'Payment not found');
    }
    if (targetPayment.paymentStatus !== PAYMENT_STATUSES.PENDING) {
      throw new AppError(409, 'Payment is no longer pending');
    }
    if (targetPayment.isExpired) {
      throw new AppError(409, 'Payment due date has expired');
    }

    const simulated = createSimulatedPaymentDetails();

    if (!isFinalBalance) {
      if (listing.listingStatus !== LISTING_STATUSES.AWAITING_DOWN_PAYMENT) {
        throw new AppError(409, 'Listing is not awaiting down payment');
      }

      const updatedPayment = await paymentsRepository.markPaymentPaid(
        { paymentId, ...simulated },
        client,
      );
      const updatedListing = await paymentsRepository.updateListingStatus(
        listing.listingId,
        LISTING_STATUSES.AWAITING_FINAL_PAYMENT,
        client,
      );

      return { payment: updatedPayment, listing: updatedListing };
    }

    const downPayment = installments.find(
      (row) => row.paymentType === PAYMENT_TYPES.DOWN_PAYMENT,
    );
    if (
      !downPayment ||
      downPayment.paymentStatus !== PAYMENT_STATUSES.PAID ||
      listing.listingStatus !== LISTING_STATUSES.AWAITING_FINAL_PAYMENT
    ) {
      throw new AppError(
        409,
        'Down payment must be paid before the final balance',
      );
    }

    const updatedPayment = await paymentsRepository.markPaymentPaid(
      { paymentId, ...simulated },
      client,
    );
    const updatedListing = await paymentsRepository.updateListingStatus(
      listing.listingId,
      LISTING_STATUSES.PAID,
      client,
    );
    await paymentsRepository.markLotSold(listing.lotId, client);

    const promotedParticipation =
      lockedParticipation?.refundStatus === REFUND_STATUSES.HELD
        ? await participationsRepository.promoteLockedDepositToEligible(
            bidderId,
            context.sessionId,
            client,
          )
        : null;

    return {
      payment: updatedPayment,
      listing: updatedListing,
      lotStatus: LOT_STATUSES.SOLD,
      refundStatus:
        promotedParticipation?.refundStatus ??
        lockedParticipation?.refundStatus ??
        null,
    };
  });
}

export async function refundDeposit(
  adminId,
  { sessionId, bidderId, reason } = {},
) {
  return withTransaction(async (client) => {
    // Lock order: AUCTION_SESSION -> PARTICIPATES_IN -> USER.
    const session = await listingsRepository.lockSessionForDecision(
      sessionId,
      client,
    );
    if (!session) {
      throw new AppError(404, 'Auction session not found');
    }

    const participation = await participationsRepository.lockParticipation(
      bidderId,
      sessionId,
      client,
    );
    if (!participation) {
      throw new AppError(404, 'Participation not found');
    }

    await listingsRepository.lockUserAccountStatus(bidderId, client);

    if (participation.refundStatus !== REFUND_STATUSES.ELIGIBLE) {
      throw new AppError(409, 'Deposit is not eligible for refund');
    }

    const updated = await participationsRepository.markParticipationRefunded(
      bidderId,
      sessionId,
      client,
    );

    await insertUserAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: USER_AUDIT_ACTIONS.REFUND_DEPOSIT,
        adminId,
        actionDescription:
          reason ?? `Refunded eligible deposit for session ${sessionId}`,
        targetUserId: bidderId,
        previousAccountStatus: null,
        newAccountStatus: null,
      },
      client,
    );

    return { registration: updated };
  });
}

export async function processOverduePayment(paymentId) {
  return withTransaction(async (client) => {
    const context = await paymentsRepository.findPaymentSettlementContext(
      paymentId,
      client,
    );
    if (!context) {
      throw new AppError(404, 'Payment not found');
    }
    if (
      context.paymentType === PAYMENT_TYPES.DEPOSIT ||
      context.listingId === null ||
      context.sessionId === null
    ) {
      throw new AppError(
        400,
        'Only installment payments can be processed as overdue',
      );
    }

    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> LOT -> PARTICIPATES_IN -> PAYMENT -> USER.
    const session = await listingsRepository.lockSessionForDecision(
      context.sessionId,
      client,
    );
    if (!session) {
      throw new AppError(404, 'Auction session not found');
    }

    const lockedListings =
      await paymentsRepository.lockBidderSessionListingsForDefault(
        {
          sessionId: context.sessionId,
          bidderId: context.bidderId,
          targetListingId: context.listingId,
        },
        client,
      );

    const targetListing = lockedListings.find(
      (row) => String(row.listingId) === String(context.listingId),
    );
    if (
      !targetListing ||
      !UNSETTLED_LISTING_STATUSES.has(targetListing.listingStatus)
    ) {
      return { processed: false };
    }

    const listingsToDefault = lockedListings.filter((row) =>
      UNSETTLED_LISTING_STATUSES.has(row.listingStatus),
    );
    const listingIdsToDefault = listingsToDefault.map((row) => row.listingId);
    const lotIdsToDefault = [
      ...new Set(listingsToDefault.map((row) => row.lotId)),
    ].sort(compareBigIntIds);

    await sessionsRepository.lockLots(lotIdsToDefault, client);

    const participation = await participationsRepository.lockParticipation(
      context.bidderId,
      context.sessionId,
      client,
    );

    const installments = await paymentsRepository.lockInstallmentsForListings(
      listingIdsToDefault,
      client,
    );

    const user = await usersRepository.lockUserById(context.bidderId, client);
    if (!user) {
      throw new AppError(404, 'Bidder account not found');
    }

    const targetPayment = installments.find(
      (row) => String(row.paymentId) === String(paymentId),
    );
    if (
      !targetPayment ||
      targetPayment.paymentStatus !== PAYMENT_STATUSES.PENDING ||
      !targetPayment.isOverdue
    ) {
      return { processed: false };
    }

    const updatedPayments = await paymentsRepository.applyDefaultToInstallments(
      {
        overduePaymentId: targetPayment.paymentId,
        listingIds: listingIdsToDefault,
      },
      client,
    );

    await paymentsRepository.markListingsDefaulted(listingIdsToDefault, client);
    await sessionsRepository.releaseLots(lotIdsToDefault, client);

    const forfeitedParticipation =
      await participationsRepository.markParticipationForfeited(
        context.bidderId,
        context.sessionId,
        client,
      );

    const previousAccountStatus = user.accountStatus;
    const shouldDefaultAccount =
      previousAccountStatus === USER_ACCOUNT_STATUSES.ACTIVE;
    const newAccountStatus = shouldDefaultAccount
      ? USER_ACCOUNT_STATUSES.DEFAULTED
      : previousAccountStatus;

    if (shouldDefaultAccount) {
      await usersRepository.updateUserAccountStatus(
        context.bidderId,
        USER_ACCOUNT_STATUSES.DEFAULTED,
        client,
      );
    }

    const cascadedListingIds = listingIdsToDefault.filter(
      (id) => String(id) !== String(context.listingId),
    );

    await insertUserAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.SYSTEM,
        actionType: USER_AUDIT_ACTIONS.AUTO_DEFAULT_BIDDER,
        adminId: null,
        actionDescription: buildDefaultAuditDescription({
          sessionId: context.sessionId,
          targetListingId: context.listingId,
          paymentId: targetPayment.paymentId,
          paymentType: targetPayment.paymentType,
          cascadedListingIds,
          previousAccountStatus,
          newAccountStatus,
        }),
        targetUserId: context.bidderId,
        previousAccountStatus,
        newAccountStatus,
      },
      client,
    );

    return {
      processed: true,
      paymentId: targetPayment.paymentId,
      sessionId: context.sessionId,
      bidderId: context.bidderId,
      defaultedListingIds: listingIdsToDefault,
      releasedLotIds: lotIdsToDefault,
      payments: updatedPayments,
      refundStatus:
        forfeitedParticipation?.refundStatus ??
        participation?.refundStatus ??
        null,
      previousAccountStatus,
      accountStatus: newAccountStatus,
    };
  });
}
