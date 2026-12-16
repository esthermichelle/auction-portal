import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import * as authRepository from '../modules/auth/auth.repository.js';
import {
  canHaveSession,
  clearSessionCookie,
  getSessionCookieName,
  parseSessionCookie,
  verifySessionSecret,
} from '../modules/auth/session.utils.js';

const MAX_WRITE_THROTTLE_SECONDS = 300;

//Verifies cookie, enforces server-side idle and absolute timeouts, re-checks live account status

export async function authenticate(req, res, next) {
  const config = req.app?.locals?.config ?? env;
  const cookieName = getSessionCookieName(config.nodeEnv);
  const parsed = parseSessionCookie(req.cookies?.[cookieName]);

  if (!parsed) {
    throw new AppError(401, 'Authentication required');
  }

  // Throttle last_active_at writes to at most once every 5 minutes (or half
  // the idle timeout when shorter) so routine reads avoid unnecessary UPDATEs.
  const writeThrottleIntervalSeconds = Math.min(
    MAX_WRITE_THROTTLE_SECONDS,
    Math.floor((config.sessionIdleTimeoutMinutes * 60) / 2),
  );

  const record = await authRepository.findSessionWithUser(parsed.sessionId, {
    idleTimeoutMinutes: config.sessionIdleTimeoutMinutes,
    writeThrottleIntervalSeconds,
  });

  if (!record || !verifySessionSecret(parsed.secret, record.secretHash)) {
    throw new AppError(401, 'Authentication required');
  }

  if (record.isAbsoluteExpired || record.isIdleExpired) {
    await authRepository.deleteSessionById(record.sessionId);
    clearSessionCookie(res, { nodeEnv: config.nodeEnv });
    throw new AppError(401, 'Session expired');
  }

  // Reject SUSPENDED/BANNED users immediately even if a session row still exists.
  // DEFAULTED users retain read-only sessions; mutation routes guard with requireActiveAccount.
  if (!canHaveSession(record.user.accountStatus)) {
    clearSessionCookie(res, { nodeEnv: config.nodeEnv });
    throw new AppError(403, 'Account is not active. Please contact support.');
  }

  if (record.shouldUpdateLastActive) {
    await authRepository.updateSessionLastActive(record.sessionId);
  }

  req.user = record.user;
  req.session = {
    sessionId: record.sessionId,
    csrfToken: record.csrfToken,
  };

  next();
}
