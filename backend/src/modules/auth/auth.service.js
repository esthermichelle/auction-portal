import { env } from '../../config/env.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import * as authRepository from './auth.repository.js';
import {
  assertPasswordPolicy,
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from './password.utils.js';
import { canHaveSession, generateSessionTokens } from './session.utils.js';

function persistSession(tokens, userId, absoluteTimeoutHours, client) {
  return authRepository.createSession(
    {
      sessionId: tokens.sessionId,
      secretHash: tokens.secretHash,
      csrfToken: tokens.csrfToken,
      userId,
      absoluteTimeoutHours,
    },
    client,
  );
}

async function insertBidderProfile(client, userId, input) {
  await authRepository.insertBidder(
    {
      userId,
      bidderType: input.bidderType,
      verificationStatus: 'PENDING',
    },
    client,
  );

  if (input.bidderType === 'INDIVIDUAL') {
    await authRepository.insertIndividualBidder(
      {
        userId,
        fname: input.fname,
        minit: input.minit ?? null,
        lname: input.lname,
        nationalId: input.nationalId,
      },
      client,
    );
    return;
  }

  await authRepository.insertDealerBidder(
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

/**
 * Registers an INDIVIDUAL or DEALER bidder across the user/bidder subtype
 * tables and opens an initial session in one atomic transaction.
 */
export async function registerBidder(
  input,
  { absoluteTimeoutHours = env.sessionAbsoluteTimeoutHours } = {},
) {
  const normalizedEmail = input.email.trim().toLowerCase();

  //apply valid password policies
  assertPasswordPolicy(input.password, {
    email: normalizedEmail,
    username: input.username,
  });

  // Hash before opening a transaction so DB connections are not held during Argon2id.
  const passwordHash = await hashPassword(input.password);
  const tokens = generateSessionTokens();

  try {
    const user = await withTransaction(async (client) => {
      const baseUser = await authRepository.insertUser(
        {
          userRole: 'BIDDER',
          email: normalizedEmail,
          username: input.username,
          passwordHash,
          accountStatus: 'ACTIVE',
        },
        client,
      );

      await insertBidderProfile(client, baseUser.userId, input);
      await persistSession(
        tokens,
        baseUser.userId,
        absoluteTimeoutHours,
        client,
      );

      const registeredUser = {
        ...baseUser,
        bidderType: input.bidderType,
        verificationStatus: 'PENDING',
      };

      if (input.bidderType === 'DEALER') {
        registeredUser.taxCardExpiryDate = input.taxCardExpiryDate;
      }

      return registeredUser;
    });

    return {
      user,
      cookieValue: tokens.cookieValue,
      csrfToken: tokens.csrfToken,
    };
  } catch (err) {
    // Return one generic 409 on any unique violation so callers cannot probe
    // which field (email, national ID, register number) already exists.
    if (err?.code === '23505') {
      throw new AppError(
        409,
        'Unable to complete registration with the provided details',
      );
    }
    throw err;
  }
}

export async function login(
  { email, password },
  { absoluteTimeoutHours = env.sessionAbsoluteTimeoutHours } = {},
) {
  const normalizedEmail = email.trim().toLowerCase();
  const found = await authRepository.findUserForLoginByEmail(normalizedEmail);

  // to prevent timing-based email enumeration.
  const passwordMatches = found
    ? await verifyPassword(found.passwordHash, password)
    : await verifyDummyPassword(password);

  if (!found || !passwordMatches) {
    console.warn('[auth] Failed login attempt');
    throw new AppError(401, 'Invalid email or password');
  }

  // Check account status only after the password matches so status is never leaked.
  // DEFAULTED accounts keep a read-only login session; SUSPENDED and BANNED do not.
  if (!canHaveSession(found.user.accountStatus)) {
    console.warn('[auth] Login rejected for inactive account');
    throw new AppError(403, 'Account is not active. Please contact support.');
  }

  const tokens = generateSessionTokens();
  await persistSession(tokens, found.user.userId, absoluteTimeoutHours);

  return {
    user: found.user,
    cookieValue: tokens.cookieValue,
    csrfToken: tokens.csrfToken,
  };
}

export async function logout(sessionId) {
  await authRepository.deleteSessionById(sessionId);
}

export async function logoutAll(userId) {
  await authRepository.deleteSessionsByUserId(userId);
}

/**
 * Verifies the current password, updates the hash, revokes all existing
 * sessions for the user, and rotates into a brand-new session atomically.
 */
export async function changePassword(
  { userId, currentPassword, newPassword },
  { absoluteTimeoutHours = env.sessionAbsoluteTimeoutHours } = {},
) {
  const userRecord = await authRepository.findUserPasswordById(userId);
  if (!userRecord) {
    throw new AppError(401, 'Authentication required');
  }

  const currentMatches = await verifyPassword(
    userRecord.passwordHash,
    currentPassword,
  );
  if (!currentMatches) {
    throw new AppError(401, 'Current password is incorrect');
  }

  if (newPassword === currentPassword) {
    throw new AppError(
      400,
      'New password must be different from current password',
    );
  }

  assertPasswordPolicy(newPassword, {
    email: userRecord.email,
    username: userRecord.username,
  });

  const newPasswordHash = await hashPassword(newPassword);
  const tokens = generateSessionTokens();

  await withTransaction(async (client) => {
    await authRepository.updateUserPassword(userId, newPasswordHash, client);
    await authRepository.deleteSessionsByUserId(userId, client);
    await persistSession(tokens, userId, absoluteTimeoutHours, client);
  });

  return {
    cookieValue: tokens.cookieValue,
    csrfToken: tokens.csrfToken,
  };
}
