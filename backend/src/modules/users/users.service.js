import {
  AUDIT_ACTOR_TYPES,
  BIDDER_TYPES,
  USER_ACCOUNT_STATUSES,
  USER_AUDIT_ACTIONS,
  USER_ROLES,
  VERIFICATION_STATUSES,
} from '../../config/constants.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import {
  buildPaginationMeta,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
} from '../../utils/common.schema.js';
import * as auditService from '../audit/audit.service.js';
import * as authRepository from '../auth/auth.repository.js';
import { assertPasswordPolicy, hashPassword } from '../auth/password.utils.js';
import * as usersRepository from './users.repository.js';

const STATUS_TRANSITIONS = Object.freeze({
  [`${USER_ACCOUNT_STATUSES.ACTIVE}->${USER_ACCOUNT_STATUSES.SUSPENDED}`]: {
    actionType: USER_AUDIT_ACTIONS.SUSPEND_USER,
    revokeSessions: true,
  },
  [`${USER_ACCOUNT_STATUSES.ACTIVE}->${USER_ACCOUNT_STATUSES.BANNED}`]: {
    actionType: USER_AUDIT_ACTIONS.BAN_USER,
    revokeSessions: true,
  },
  [`${USER_ACCOUNT_STATUSES.SUSPENDED}->${USER_ACCOUNT_STATUSES.ACTIVE}`]: {
    actionType: USER_AUDIT_ACTIONS.REACTIVATE_USER,
    revokeSessions: false,
  },
  [`${USER_ACCOUNT_STATUSES.SUSPENDED}->${USER_ACCOUNT_STATUSES.BANNED}`]: {
    actionType: USER_AUDIT_ACTIONS.BAN_USER,
    revokeSessions: true,
  },
  [`${USER_ACCOUNT_STATUSES.BANNED}->${USER_ACCOUNT_STATUSES.ACTIVE}`]: {
    actionType: USER_AUDIT_ACTIONS.RESTORE_BANNED_USER,
    revokeSessions: false,
  },
  [`${USER_ACCOUNT_STATUSES.DEFAULTED}->${USER_ACCOUNT_STATUSES.ACTIVE}`]: {
    actionType: USER_AUDIT_ACTIONS.RESTORE_DEFAULTED_USER,
    revokeSessions: false,
  },
});

function canResubmitVerification(bidderState) {
  if (bidderState.verificationStatus !== VERIFICATION_STATUSES.VERIFIED) {
    return true;
  }

  return (
    bidderState.bidderType === BIDDER_TYPES.DEALER &&
    bidderState.isTaxCardExpired
  );
}

function mapUniqueConflictError(err) {
  const constraint = err?.constraint ?? '';

  if (constraint.includes('email')) {
    return new AppError(409, 'Email is already in use');
  }

  if (constraint.includes('national_id')) {
    return new AppError(409, 'National ID is already in use');
  }

  return new AppError(
    409,
    'A user with the provided unique details already exists',
  );
}

async function createUserWithStaffSubtype({
  input,
  actorAdminId,
  userRole,
  actionType,
  subtypeFields,
  insertSubtype,
}) {
  const normalizedEmail = input.email.trim().toLowerCase();

  assertPasswordPolicy(input.password, {
    email: normalizedEmail,
    username: input.username,
  });

  // Hash before opening a transaction
  const passwordHash = await hashPassword(input.password);

  try {
    return await withTransaction(async (client) => {
      const baseUser = await authRepository.insertUser(
        {
          userRole,
          email: normalizedEmail,
          username: input.username,
          passwordHash,
          accountStatus: USER_ACCOUNT_STATUSES.ACTIVE,
        },
        client,
      );

      await insertSubtype(baseUser.userId, client);

      await auditService.insertUserAuditLog(
        {
          actorType: AUDIT_ACTOR_TYPES.ADMIN,
          actionType,
          adminId: actorAdminId,
          actionDescription: input.reason ?? null,
          targetUserId: baseUser.userId,
          previousAccountStatus: null,
          newAccountStatus: USER_ACCOUNT_STATUSES.ACTIVE,
        },
        client,
      );

      return {
        ...baseUser,
        ...subtypeFields,
      };
    });
  } catch (err) {
    if (err?.code === '23505') {
      throw mapUniqueConflictError(err);
    }
    throw err;
  }
}

export async function getMyProfile(userId) {
  const user = await usersRepository.findUserById(userId);
  if (!user) {
    throw new AppError(404, 'User not found');
  }

  if (user.accountStatus === USER_ACCOUNT_STATUSES.DEFAULTED) {
    user.defaultReason = await usersRepository.findLatestUserAuditDescription(
      userId,
      USER_AUDIT_ACTIONS.AUTO_DEFAULT_BIDDER,
    );
  }

  if (
    user.userRole === USER_ROLES.BIDDER &&
    user.verificationStatus === VERIFICATION_STATUSES.REJECTED
  ) {
    user.rejectionReason = await usersRepository.findLatestUserAuditDescription(
      userId,
      USER_AUDIT_ACTIONS.REJECT_BIDDER_VERIFICATION,
    );
  }

  return user;
}

export async function getUserById(userId) {
  const user = await usersRepository.findUserById(userId);
  if (!user) {
    throw new AppError(404, 'User not found');
  }

  return user;
}

export async function createAdmin(input, actorAdminId) {
  const subtypeFields = {
    fname: input.fname,
    minit: input.minit ?? null,
    lname: input.lname,
    nationalId: input.nationalId,
    department: input.department,
  };

  return createUserWithStaffSubtype({
    input,
    actorAdminId,
    userRole: USER_ROLES.ADMIN,
    actionType: USER_AUDIT_ACTIONS.CREATE_ADMIN,
    subtypeFields,
    insertSubtype: (userId, client) =>
      authRepository.insertAdmin({ userId, ...subtypeFields }, client),
  });
}

export async function createSeller(input, actorAdminId) {
  const subtypeFields = {
    fname: input.fname,
    minit: input.minit ?? null,
    lname: input.lname,
    nationalId: input.nationalId,
    department: input.department,
    employeeCode: input.employeeCode,
  };

  return createUserWithStaffSubtype({
    input,
    actorAdminId,
    userRole: USER_ROLES.SELLER,
    actionType: USER_AUDIT_ACTIONS.CREATE_SELLER,
    subtypeFields,
    insertSubtype: (userId, client) =>
      usersRepository.insertSeller({ userId, ...subtypeFields }, client),
  });
}

export async function updateUserStatus(
  { userId, accountStatus, reason },
  actorAdminId,
) {
  return withTransaction(async (client) => {
    const target = await usersRepository.lockUserById(userId, client);
    if (!target) {
      throw new AppError(404, 'User not found');
    }

    if (target.userRole === USER_ROLES.ADMIN) {
      throw new AppError(403, 'Admin account status cannot be modified');
    }

    const transition =
      STATUS_TRANSITIONS[`${target.accountStatus}->${accountStatus}`];
    if (!transition) {
      throw new AppError(
        409,
        `Cannot transition account status from ${target.accountStatus} to ${accountStatus}`,
      );
    }

    await usersRepository.updateUserAccountStatus(
      userId,
      accountStatus,
      client,
    );

    if (transition.revokeSessions) {
      await authRepository.deleteSessionsByUserId(userId, client);
    }

    await auditService.insertUserAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: transition.actionType,
        adminId: actorAdminId,
        actionDescription: reason,
        targetUserId: userId,
        previousAccountStatus: target.accountStatus,
        newAccountStatus: accountStatus,
      },
      client,
    );

    return usersRepository.findUserById(userId, client);
  });
}

/**
 * SYSTEM job (Phase 7): flips one VERIFIED Dealer whose tax card date has
 * passed (UTC) to EXPIRED and writes EXPIRE_DEALER_TAX_CARD. Locks and
 * re-checks inside the transaction, so a repeat or concurrent run is a no-op.
 */
export async function expireDealerTaxCard(userId) {
  return withTransaction(async (client) => {
    // Same lock order as updateBidderVerification: USERS row, then BIDDER.
    const target = await usersRepository.lockUserById(userId, client);
    if (!target || target.userRole !== USER_ROLES.BIDDER) {
      return { expired: false };
    }

    const bidderState = await usersRepository.findBidderVerificationState(
      userId,
      client,
    );
    if (
      bidderState?.bidderType !== BIDDER_TYPES.DEALER ||
      bidderState.verificationStatus !== VERIFICATION_STATUSES.VERIFIED ||
      !bidderState.isTaxCardExpired
    ) {
      return { expired: false };
    }

    await usersRepository.updateBidderVerificationStatus(
      userId,
      VERIFICATION_STATUSES.EXPIRED,
      client,
    );

    await auditService.insertUserAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.SYSTEM,
        actionType: USER_AUDIT_ACTIONS.EXPIRE_DEALER_TAX_CARD,
        adminId: null,
        actionDescription: `Dealer tax card expired on ${bidderState.taxCardExpiryDate}; verification VERIFIED -> EXPIRED`,
        targetUserId: userId,
        previousAccountStatus: null,
        newAccountStatus: null,
      },
      client,
    );

    return { expired: true, userId };
  });
}

export async function updateBidderVerification(
  { userId, verificationStatus, reason },
  actorAdminId,
) {
  return withTransaction(async (client) => {
    const target = await usersRepository.lockUserById(userId, client);
    if (!target) {
      throw new AppError(404, 'User not found');
    }

    if (target.userRole !== USER_ROLES.BIDDER) {
      throw new AppError(400, 'Verification only applies to bidder accounts');
    }

    const bidderState = await usersRepository.findBidderVerificationState(
      userId,
      client,
    );

    let actionType;
    if (verificationStatus === VERIFICATION_STATUSES.VERIFIED) {
      if (bidderState.verificationStatus !== VERIFICATION_STATUSES.PENDING) {
        throw new AppError(
          409,
          `Cannot approve bidder verification from status ${bidderState.verificationStatus}`,
        );
      }

      if (
        bidderState.bidderType === BIDDER_TYPES.DEALER &&
        bidderState.isTaxCardExpired
      ) {
        throw new AppError(
          409,
          'Cannot verify dealer with an expired tax card',
        );
      }

      actionType = USER_AUDIT_ACTIONS.APPROVE_BIDDER_VERIFICATION;
    } else {
      const canReject =
        bidderState.verificationStatus === VERIFICATION_STATUSES.PENDING ||
        bidderState.verificationStatus === VERIFICATION_STATUSES.VERIFIED;
      if (!canReject) {
        throw new AppError(
          409,
          `Cannot reject bidder verification from status ${bidderState.verificationStatus}`,
        );
      }

      actionType = USER_AUDIT_ACTIONS.REJECT_BIDDER_VERIFICATION;
    }

    await usersRepository.updateBidderVerificationStatus(
      userId,
      verificationStatus,
      client,
    );

    await auditService.insertUserAuditLog(
      {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType,
        adminId: actorAdminId,
        actionDescription: reason ?? null,
        targetUserId: userId,
        previousAccountStatus: null,
        newAccountStatus: null,
      },
      client,
    );

    return usersRepository.findUserById(userId, client);
  });
}

export async function resubmitMyVerification(userId, input) {
  try {
    return await withTransaction(async (client) => {
      const target = await usersRepository.lockUserById(userId, client);
      if (!target) {
        throw new AppError(404, 'User not found');
      }

      const bidderState = await usersRepository.findBidderVerificationState(
        userId,
        client,
      );
      if (!bidderState) {
        throw new AppError(400, 'Verification only applies to bidder accounts');
      }

      if (input.bidderType !== bidderState.bidderType) {
        throw new AppError(400, 'Bidder type does not match your account');
      }

      if (!canResubmitVerification(bidderState)) {
        throw new AppError(
          409,
          'Verified bidder with valid documents cannot modify verification details',
        );
      }

      if (input.bidderType === BIDDER_TYPES.INDIVIDUAL) {
        await usersRepository.updateIndividualBidderDetails(
          {
            userId,
            fname: input.fname,
            minit: input.minit ?? null,
            lname: input.lname,
            nationalId: input.nationalId,
          },
          client,
        );
      } else {
        await usersRepository.updateDealerBidderDetails(
          {
            userId,
            companyName: input.companyName,
            commercialRegisterNo: input.commercialRegisterNo,
            taxRegisterNo: input.taxRegisterNo,
            taxCardExpiryDate: input.taxCardExpiryDate,
          },
          client,
        );
      }

      await usersRepository.updateBidderVerificationStatus(
        userId,
        VERIFICATION_STATUSES.PENDING,
        client,
      );

      return usersRepository.findUserById(userId, client);
    });
  } catch (err) {
    // Return a generic 409 on self-service unique collisions so bidders cannot
    // probe whether another bidder's National ID or register numbers exist.
    if (err?.code === '23505') {
      throw new AppError(
        409,
        'Unable to update verification details with the provided information',
      );
    }
    throw err;
  }
}

export async function listUsers({
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
  userRole = null,
  accountStatus = null,
  verificationStatus = null,
  bidderType = null,
  search = null,
} = {}) {
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { items, totalItems } = await usersRepository.findUsers(
    { userRole, accountStatus, verificationStatus, bidderType, search },
    { limit, offset },
  );

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}
