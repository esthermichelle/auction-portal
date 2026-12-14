import {
  AUDIT_ACTOR_TYPES,
  USER_ACCOUNT_STATUSES,
  USER_AUDIT_ACTIONS,
  USER_ROLES,
} from '../../config/constants.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import * as auditService from '../audit/audit.service.js';
import * as authRepository from '../auth/auth.repository.js';
import { assertPasswordPolicy, hashPassword } from '../auth/password.utils.js';
import * as usersRepository from './users.repository.js';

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

// TODO: Add listUsers(query) for GET /api/users once directory requirements are confirmed with the frontend team.
