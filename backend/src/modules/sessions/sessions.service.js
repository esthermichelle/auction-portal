import {
  AUDIT_ACTOR_TYPES,
  LISTING_STATUSES,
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
import { publishSessionUpdated } from '../../realtime/realtime.events.js';

// Live updates (Phase 8): chained after withTransaction, so they only fire
// once the change has committed.
function publishCommittedSession(session) {
  publishSessionUpdated(session);
  return session;
}

function publishOpenedSessions(sessionIds) {
  for (const sessionId of sessionIds) {
    publishSessionUpdated({
      sessionId,
      sessionStatus: SESSION_STATUSES.LIVE,
    });
  }
  return sessionIds;
}

const MONITORABLE_SESSION_STATUSES = [
  SESSION_STATUSES.SCHEDULED,
  SESSION_STATUSES.LIVE,
  SESSION_STATUSES.SUSPENDED,
];

const LIVE_INCIDENT_SESSION_STATUSES = [
  SESSION_STATUSES.LIVE,
  SESSION_STATUSES.SUSPENDED,
];

async function requireLockedSession(sessionId, client) {
  const session = await repository.lockSession(sessionId, client);
  if (!session) {
    throw new AppError(404, 'Auction session not found');
  }
  return session;
}

function requireReason(reason, message) {
  if (typeof reason !== 'string' || !reason.trim()) {
    throw new AppError(400, message);
  }
  return reason.trim();
}

function normalizeOptionalReason(reason) {
  if (reason === undefined) {
    return null;
  }
  return requireReason(reason, 'Resume reason cannot be empty');
}

function formatTimestamp(value) {
  return value instanceof Date ? value.toISOString() : String(value);
}

function formatEndTimeChangeDescription(oldEndTime, newEndTime, reason) {
  const change = `End time: ${formatTimestamp(oldEndTime)} -> ${formatTimestamp(newEndTime)}`;
  return reason ? `${reason} (${change})` : change;
}

async function ensureValidEndTimeExtension(sessionId, newEndTime, client) {
  if (!newEndTime) {
    throw new AppError(400, 'New end time is required');
  }
  const { isInFuture, isAfterCurrentEnd } =
    await repository.getEndTimeExtensionChecks(sessionId, newEndTime, client);
  if (!isInFuture) {
    throw new AppError(400, 'New end time must be in the future');
  }
  if (!isAfterCurrentEnd) {
    throw new AppError(400, 'New end time must be after the current end time');
  }
}

function ensureOwner(session, sellerId) {
  if (String(session.sellerId) !== String(sellerId)) {
    throw new AppError(403, 'You do not own this auction session');
  }
}

async function requireOwnedDraftSession(
  sellerId,
  sessionId,
  statusErrorMessage,
  client,
) {
  const session = await requireLockedSession(sessionId, client);
  ensureOwner(session, sellerId);
  if (session.sessionStatus !== SESSION_STATUSES.DRAFT) {
    throw new AppError(409, statusErrorMessage);
  }
  return session;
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

export async function updateDraftSession(sellerId, sessionId, patch) {
  return withTransaction(async (client) => {
    const session = await requireOwnedDraftSession(
      sellerId,
      sessionId,
      'Only draft sessions can be updated',
      client,
    );

    if (patch.startTime !== undefined || patch.endTime !== undefined) {
      const { validRange, startsInFuture } =
        await repository.getSessionPatchTimeChecks(sessionId, patch, client);
      if (!validRange) {
        throw new AppError(400, 'End time must be after start time');
      }
      if (patch.startTime !== undefined && !startsInFuture) {
        throw new AppError(400, 'Start time must be in the future');
      }
    }

    if (
      patch.sessionType !== undefined &&
      patch.sessionType !== session.sessionType &&
      (await repository.hasAnyListing(sessionId, client))
    ) {
      throw new AppError(
        409,
        'Session type cannot be changed while listings exist',
      );
    }

    if (
      patch.depositAmount !== undefined &&
      (await repository.hasListingAtOrBelowDeposit(
        sessionId,
        patch.depositAmount,
        client,
      ))
    ) {
      throw new AppError(
        409,
        'Deposit amount must be less than every existing listing starting price',
      );
    }

    return repository.updateDraftSession(sessionId, patch, client);
  });
}

export async function deleteDraftSession(sellerId, sessionId) {
  await withTransaction(async (client) => {
    await requireOwnedDraftSession(
      sellerId,
      sessionId,
      'Only draft sessions can be deleted',
      client,
    );

    if (await repository.hasSessionLogHistory(sessionId, client)) {
      throw new AppError(
        409,
        'Draft sessions with audit history cannot be deleted',
      );
    }

    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> LOT.
    const listings = await repository.lockSessionListings(sessionId, client);
    if (listings.length > 0) {
      const lotIds = listings.map(({ lotId }) => lotId);
      await repository.lockLots(lotIds, client);
      await repository.deleteSessionListings(sessionId, client);
      await repository.releaseLots(lotIds, client);
    }

    await repository.deleteSession(sessionId, client);
  });
}

export async function updateDraftListing(
  sellerId,
  sessionId,
  listingId,
  patch,
) {
  return withTransaction(async (client) => {
    const session = await requireOwnedDraftSession(
      sellerId,
      sessionId,
      'Listings can only be updated while the session is in draft',
      client,
    );

    const listing = await repository.lockSessionListing(
      sessionId,
      listingId,
      client,
    );
    if (!listing) {
      throw new AppError(404, 'Listing not found in this session');
    }
    if (listing.listingStatus !== 'SCHEDULED') {
      throw new AppError(409, 'Only scheduled draft listings can be updated');
    }

    if (
      patch.startingPrice !== undefined &&
      !(await repository.isPriceGreaterThanDeposit(
        patch.startingPrice,
        session.depositAmount,
        client,
      ))
    ) {
      throw new AppError(
        400,
        'Starting price must be greater than the deposit amount',
      );
    }

    return repository.updateDraftListing(sessionId, listingId, patch, client);
  });
}

export async function deleteDraftListing(sellerId, sessionId, listingId) {
  await withTransaction(async (client) => {
    await requireOwnedDraftSession(
      sellerId,
      sessionId,
      'Listings can only be removed while the session is in draft',
      client,
    );

    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> LOT.
    const listing = await repository.lockSessionListing(
      sessionId,
      listingId,
      client,
    );
    if (!listing) {
      throw new AppError(404, 'Listing not found in this session');
    }
    if (listing.listingStatus !== 'SCHEDULED') {
      throw new AppError(409, 'Only scheduled draft listings can be removed');
    }

    await repository.lockLot(listing.lotId, client);
    await repository.deleteListing(sessionId, listingId, client);
    await repository.releaseLots([listing.lotId], client);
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
  const session = await getSession(user.userRole, user.userId, sessionId);
  if (session.sessionStatus === SESSION_STATUSES.DRAFT) {
    session.returnReason = await repository.findLatestSessionAuditDescription(
      session.sessionId,
      SESSION_AUDIT_ACTIONS.RETURN_SESSION_TO_DRAFT,
    );
  }
  return session;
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

export async function returnAuctionSession(adminId, sessionId, reason) {
  const trimmedReason = requireReason(reason, 'Return reason is required');
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    if (session.sessionStatus !== SESSION_STATUSES.PENDING_APPROVAL) {
      throw new AppError(
        409,
        'Only sessions pending approval can be returned to draft',
      );
    }
    const updated = await repository.updateSessionStatus(
      sessionId,
      SESSION_STATUSES.DRAFT,
      client,
    );
    await insertSessionAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: SESSION_AUDIT_ACTIONS.RETURN_SESSION_TO_DRAFT,
        actionDescription: trimmedReason,
        adminId,
        sessionId,
        previousSessionStatus: session.sessionStatus,
        newSessionStatus: SESSION_STATUSES.DRAFT,
      },
      client,
    );
    return updated;
  });
}

export async function joinSessionMonitoring(adminId, sessionId) {
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    if (!MONITORABLE_SESSION_STATUSES.includes(session.sessionStatus)) {
      throw new AppError(
        409,
        'Only scheduled, live, or suspended sessions can be monitored',
      );
    }
    await repository.upsertMonitor(adminId, sessionId, client);
    return { adminId: String(adminId), sessionId: session.sessionId };
  });
}

export async function leaveSessionMonitoring(adminId, sessionId) {
  if (!(await repository.sessionExists(sessionId))) {
    throw new AppError(404, 'Auction session not found');
  }
  await repository.deleteMonitor(adminId, sessionId);
}

export async function suspendAuctionSession(adminId, sessionId, reason) {
  const trimmedReason = requireReason(reason, 'Suspension reason is required');
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    if (session.sessionStatus !== SESSION_STATUSES.LIVE) {
      throw new AppError(409, 'Only live sessions can be suspended');
    }
    if (!session.endsInFuture) {
      throw new AppError(409, 'Session has already passed its end time');
    }
    // Listings remain LIVE; bidding checks session_status = 'LIVE' directly.
    const updated = await repository.updateSessionStatus(
      sessionId,
      SESSION_STATUSES.SUSPENDED,
      client,
    );
    await repository.upsertMonitor(adminId, sessionId, client);
    await insertSessionAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: SESSION_AUDIT_ACTIONS.SUSPEND_SESSION,
        actionDescription: trimmedReason,
        adminId,
        sessionId,
        previousSessionStatus: session.sessionStatus,
        newSessionStatus: SESSION_STATUSES.SUSPENDED,
      },
      client,
    );
    return updated;
  }).then(publishCommittedSession);
}

export async function resumeAuctionSession(
  adminId,
  sessionId,
  { newEndTime, reason } = {},
) {
  const trimmedReason = normalizeOptionalReason(reason);
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    if (session.sessionStatus !== SESSION_STATUSES.SUSPENDED) {
      throw new AppError(409, 'Only suspended sessions can be resumed');
    }
    if (newEndTime === undefined) {
      if (!session.endsInFuture) {
        throw new AppError(
          409,
          'Session end time has already passed; provide a new end time to resume',
        );
      }
    } else {
      await ensureValidEndTimeExtension(sessionId, newEndTime, client);
    }

    const updated = await repository.updateSessionStatusAndEndTime(
      sessionId,
      SESSION_STATUSES.LIVE,
      newEndTime ?? null,
      client,
    );
    await repository.upsertMonitor(adminId, sessionId, client);

    const actionDescription =
      newEndTime !== undefined
        ? formatEndTimeChangeDescription(
            session.endTime,
            updated.endTime,
            trimmedReason,
          )
        : trimmedReason;

    await insertSessionAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: SESSION_AUDIT_ACTIONS.RESUME_SESSION,
        actionDescription,
        adminId,
        sessionId,
        previousSessionStatus: session.sessionStatus,
        newSessionStatus: SESSION_STATUSES.LIVE,
      },
      client,
    );
    return updated;
  }).then(publishCommittedSession);
}

export async function extendAuctionSession(
  adminId,
  sessionId,
  { newEndTime, reason } = {},
) {
  const trimmedReason = requireReason(reason, 'Extension reason is required');
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    if (!LIVE_INCIDENT_SESSION_STATUSES.includes(session.sessionStatus)) {
      throw new AppError(
        409,
        'Only live or suspended sessions can be extended',
      );
    }
    if (
      session.sessionStatus === SESSION_STATUSES.LIVE &&
      !session.endsInFuture
    ) {
      throw new AppError(409, 'Session has already passed its end time');
    }

    await ensureValidEndTimeExtension(sessionId, newEndTime, client);

    const updated = await repository.updateSessionEndTime(
      sessionId,
      newEndTime,
      client,
    );
    await repository.upsertMonitor(adminId, sessionId, client);
    await insertSessionAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: SESSION_AUDIT_ACTIONS.EXTEND_SESSION,
        actionDescription: formatEndTimeChangeDescription(
          session.endTime,
          updated.endTime,
          trimmedReason,
        ),
        adminId,
        sessionId,
        previousSessionStatus: session.sessionStatus,
        newSessionStatus: session.sessionStatus,
      },
      client,
    );
    return updated;
  }).then(publishCommittedSession);
}

export async function cancelAuctionSession(adminId, sessionId, reason) {
  const trimmedReason = requireReason(
    reason,
    'Cancellation reason is required',
  );
  return withTransaction(async (client) => {
    const session = await requireLockedSession(sessionId, client);
    if (!MONITORABLE_SESSION_STATUSES.includes(session.sessionStatus)) {
      throw new AppError(
        409,
        'Session cannot be cancelled in its current state',
      );
    }
    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> LOT -> PARTICIPATES_IN.
    const listings = await repository.lockSessionListings(sessionId, client);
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
    if (LIVE_INCIDENT_SESSION_STATUSES.includes(session.sessionStatus)) {
      await repository.upsertMonitor(adminId, sessionId, client);
    }
    await insertSessionAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: SESSION_AUDIT_ACTIONS.CANCEL_SESSION,
        actionDescription: trimmedReason,
        adminId,
        sessionId,
        previousSessionStatus: session.sessionStatus,
        newSessionStatus: SESSION_STATUSES.CANCELLED,
      },
      client,
    );
    return updated;
  }).then(publishCommittedSession);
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
  }).then(publishOpenedSessions);
}

// for Phase 7 SYSTEM jobs; closes one ended LIVE session atomically.
export async function closeSession(
  sessionId,
  { actorType = AUDIT_ACTOR_TYPES.SYSTEM } = {},
) {
  if (actorType !== AUDIT_ACTOR_TYPES.SYSTEM) {
    throw new TypeError('closeSession must run with actorType SYSTEM');
  }

  return withTransaction(async (client) => {
    // Lock order: AUCTION_SESSION -> AUCTION_LISTING -> LOT -> PARTICIPATES_IN.
    const session = await requireLockedSession(sessionId, client);
    if (session.sessionStatus !== SESSION_STATUSES.LIVE) {
      throw new AppError(409, 'Only live sessions can be closed');
    }
    if (session.endsInFuture) {
      throw new AppError(409, 'Session has not reached its end time yet');
    }

    const listings = await repository.lockSessionListings(sessionId, client);
    const liveListings = listings.filter(
      ({ listingStatus }) => listingStatus === LISTING_STATUSES.LIVE,
    );

    const winningBids = await repository.findWinningBidsForListings(
      liveListings.map(({ listingId }) => listingId),
      client,
    );
    const winningBidByListingId = new Map(
      winningBids.map((bid) => [bid.listingId, bid]),
    );

    const wonListings = [];
    const unsoldListings = [];
    for (const listing of liveListings) {
      const winner = winningBidByListingId.get(listing.listingId);
      if (winner) {
        wonListings.push(winner);
      } else {
        unsoldListings.push(listing);
      }
    }

    if (unsoldListings.length > 0) {
      const unsoldLotIds = unsoldListings.map(({ lotId }) => lotId);
      await repository.lockLots(unsoldLotIds, client);
      await repository.markListingsUnsold(
        unsoldListings.map(({ listingId }) => listingId),
        client,
      );
      await repository.releaseLots(unsoldLotIds, client);
    }

    if (wonListings.length > 0) {
      await repository.markListingsPendingApproval(wonListings, client);
    }

    await repository.lockSessionParticipations(sessionId, client);
    const winningBidderIds = [
      ...new Set(wonListings.map(({ winnerBidderId }) => winnerBidderId)),
    ];
    await repository.markNonWinnerDepositsEligible(
      sessionId,
      winningBidderIds,
      client,
    );

    const updated = await repository.updateSessionStatus(
      sessionId,
      SESSION_STATUSES.CLOSED,
      client,
    );

    await insertSessionAuditLog(
      {
        actorType,
        actionType: SESSION_AUDIT_ACTIONS.CLOSE_SESSION,
        sessionId,
        previousSessionStatus: session.sessionStatus,
        newSessionStatus: SESSION_STATUSES.CLOSED,
      },
      client,
    );

    return updated;
  }).then(publishCommittedSession);
}
