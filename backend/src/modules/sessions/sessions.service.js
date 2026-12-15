import {
  AUDIT_ACTOR_TYPES,
  SESSION_AUDIT_ACTIONS,
  SESSION_STATUSES,
  SESSION_TYPES,
} from '../../config/constants.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import {
  buildPaginationMeta,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
} from '../../utils/common.schema.js';
import { insertSessionAuditLog } from '../audit/audit.service.js';
import * as repository from './sessions.repository.js';

async function requireLockedSession(sessionId, client) {
  const session = await repository.lockSession(sessionId, client);
  if (!session) {
    throw new AppError(404, 'Auction session not found');
  }
  return session;
}

function ensureOwner(session, sellerId) {
  if (String(session.sellerId) !== String(sellerId)) {
    throw new AppError(403, 'You do not own this auction session');
  }
}

async function ensureReadyForApproval(session, client) {
  if (!session.startsInFuture) {
    throw new AppError(409, 'Session start time has already passed');
  }
  if (!(await repository.hasScheduledListing(session.sessionId, client))) {
    throw new AppError(409, 'Session must contain at least one listing');
  }
}

export async function createAuctionSession(sellerId, data) {
  return withTransaction(async (client) => {
    const { validRange, startsInFuture } = await repository.getTimeChecks(
      data.startTime,
      data.endTime,
      client,
    );
    if (!validRange) {
      throw new AppError(400, 'End time must be after start time');
    }
    if (!startsInFuture) {
      throw new AppError(400, 'Start time must be in the future');
    }
    return repository.insertSession({ ...data, sellerId }, client);
  });
}

export async function addListing(sellerId, sessionId, data) {
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    ensureOwner(session, sellerId);
    if (session.sessionStatus !== SESSION_STATUSES.DRAFT) {
      throw new AppError(409, 'Listings can only be added to draft sessions');
    }

    // Business rule: the starting price must exceed the session deposit.
    if (
      !(await repository.isPriceGreaterThanDeposit(
        data.startingPrice,
        session.depositAmount,
        client,
      ))
    ) {
      throw new AppError(
        400,
        'Starting price must be greater than the deposit amount',
      );
    }

    // Inserting a new listing does not require locking an existing listing.
    const lot = await repository.lockLot(data.lotId, client);
    if (!lot) {
      throw new AppError(404, 'Lot not found');
    }
    if (lot.lotStatus !== 'AVAILABLE') {
      throw new AppError(409, 'Lot is not available for listing');
    }
    const compatibleLot =
      (session.sessionType === SESSION_TYPES.SINGLE_VEHICLES &&
        lot.lotType === 'SINGLE') ||
      (session.sessionType === SESSION_TYPES.BULK_AND_SCRAP &&
        ['BULK', 'SCRAP'].includes(lot.lotType));
    if (!compatibleLot) {
      throw new AppError(400, 'Lot type is not allowed for this session type');
    }
    const listing = await repository.insertListing(
      { ...data, sessionId },
      client,
    );
    if (!listing) {
      throw new AppError(409, 'Lot already has an active or paid listing');
    }
    await repository.markLotListed(data.lotId, client);
    return listing;
  });
}

async function listSessions(
  role,
  userId,
  { page = DEFAULT_PAGE, limit = DEFAULT_LIMIT } = {},
) {
  // A safe-integer page multiplied by limit can exceed JS safe integer range.
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { items, totalItems } = await repository.readSessions({
    role,
    userId,
    limit,
    offset,
  });
  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

async function getSession(role, userId, sessionId) {
  const { items } = await repository.readSessions({
    role,
    userId,
    sessionId,
    limit: 1,
    offset: '0',
  });
  if (!items[0]) {
    throw new AppError(404, 'Auction session not found');
  }
  return items[0];
}

export async function listPublicSessions(pagination) {
  return listSessions('PUBLIC', null, pagination);
}

export async function getPublicSession(sessionId) {
  return getSession('PUBLIC', null, sessionId);
}

export async function listManagedSessions(user, pagination) {
  return listSessions(user.userRole, user.userId, pagination);
}

export async function getManagedSession(user, sessionId) {
  return getSession(user.userRole, user.userId, sessionId);
}

export async function submitAuctionSession(sellerId, sessionId) {
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    ensureOwner(session, sellerId);
    if (session.sessionStatus !== SESSION_STATUSES.DRAFT) {
      throw new AppError(409, 'Only draft sessions can be submitted');
    }
    await ensureReadyForApproval(session, client);
    return repository.updateSessionStatus(
      sessionId,
      SESSION_STATUSES.PENDING_APPROVAL,
      client,
    );
  });
}

export async function approveAuctionSession(adminId, sessionId) {
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    if (session.sessionStatus !== SESSION_STATUSES.PENDING_APPROVAL) {
      throw new AppError(409, 'Session is not pending approval');
    }
    await ensureReadyForApproval(session, client);
    const updated = await repository.updateSessionStatus(
      sessionId,
      SESSION_STATUSES.SCHEDULED,
      client,
    );
    await insertSessionAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: SESSION_AUDIT_ACTIONS.APPROVE_SESSION,
        adminId,
        sessionId,
        previousSessionStatus: session.sessionStatus,
        newSessionStatus: SESSION_STATUSES.SCHEDULED,
      },
      client,
    );
    return updated;
  });
}

export async function cancelAuctionSession(adminId, sessionId, reason) {
  if (typeof reason !== 'string' || !reason.trim()) {
    throw new AppError(400, 'Cancellation reason is required');
  }
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    if (
      ![
        SESSION_STATUSES.SCHEDULED,
        SESSION_STATUSES.LIVE,
        SESSION_STATUSES.SUSPENDED,
      ].includes(session.sessionStatus)
    ) {
      throw new AppError(
        409,
        'Session cannot be cancelled in its current state',
      );
    }
    if (await repository.hasInconsistentDeposits(sessionId, client)) {
      throw new AppError(
        409,
        'Session contains unfinished or inconsistent deposits',
      );
    }

    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> LOT -> PARTICIPATES_IN.
    const listings = await repository.lockSessionListings(sessionId, client);
    if (
      listings.some(
        ({ listingStatus }) =>
          !['SCHEDULED', 'LIVE', 'CANCELLED'].includes(listingStatus),
      )
    ) {
      throw new AppError(
        409,
        'Session contains listings that cannot be cancelled',
      );
    }
    const activeListings = listings.filter(({ listingStatus }) =>
      ['SCHEDULED', 'LIVE'].includes(listingStatus),
    );
    if (activeListings.length > 0) {
      const lotIds = activeListings.map(({ lotId }) => lotId);
      await repository.lockLots(lotIds, client);
      await repository.cancelListings(
        activeListings.map(({ listingId }) => listingId),
        client,
      );
      await repository.releaseLots(lotIds, client);
    }
    await repository.markHeldDepositsEligible(sessionId, client);
    const updated = await repository.updateSessionStatus(
      sessionId,
      SESSION_STATUSES.CANCELLED,
      client,
    );
    await insertSessionAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: SESSION_AUDIT_ACTIONS.CANCEL_SESSION,
        actionDescription: reason.trim(),
        adminId,
        sessionId,
        previousSessionStatus: session.sessionStatus,
        newSessionStatus: SESSION_STATUSES.CANCELLED,
      },
      client,
    );
    return updated;
  });
}

// Exported for Phase 7; not wired to a background worker in this PR.
// Missed sessions whose end time has passed need separate Phase 7 handling.
export async function openDueSessions() {
  return withTransaction(async (client) => {
    const sessionIds = await repository.lockDueSessions(client);
    for (const sessionId of sessionIds) {
      await repository.updateSessionStatus(
        sessionId,
        SESSION_STATUSES.LIVE,
        client,
      );
      await repository.openScheduledListings(sessionId, client);
      await insertSessionAuditLog(
        {
          actorType: AUDIT_ACTOR_TYPES.SYSTEM,
          actionType: SESSION_AUDIT_ACTIONS.OPEN_SESSION,
          sessionId,
          previousSessionStatus: SESSION_STATUSES.SCHEDULED,
          newSessionStatus: SESSION_STATUSES.LIVE,
        },
        client,
      );
    }
    return sessionIds;
  });
}
