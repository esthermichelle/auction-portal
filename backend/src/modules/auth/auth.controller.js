import { env } from '../../config/env.js';
import * as authService from './auth.service.js';
import { clearSessionCookie, setSessionCookie } from './session.utils.js';

function getAppConfig(req) {
  return req.app?.locals?.config ?? env;
}

function endAuthenticatedSession(res, nodeEnv) {
  clearSessionCookie(res, { nodeEnv });
  res.set('Clear-Site-Data', '"cookies", "storage"');
  res.status(204).end();
}

export async function register(req, res) {
  const config = getAppConfig(req); //default env
  const { user, cookieValue, csrfToken } = await authService.registerBidder(
    req.validated.body,
    { absoluteTimeoutHours: config.sessionAbsoluteTimeoutHours },
  );

  setSessionCookie(res, cookieValue, { nodeEnv: config.nodeEnv });
  res.status(201).json({ user, csrfToken });
}

export async function login(req, res) {
  const config = getAppConfig(req);
  const { user, cookieValue, csrfToken } = await authService.login(
    req.validated.body,
    { absoluteTimeoutHours: config.sessionAbsoluteTimeoutHours },
  );

  setSessionCookie(res, cookieValue, { nodeEnv: config.nodeEnv });
  res.status(200).json({ user, csrfToken });
}

export function me(req, res) {
  res.status(200).json({
    user: req.user,
    csrfToken: req.session.csrfToken,
  });
}

export async function logout(req, res) {
  const config = getAppConfig(req);
  await authService.logout(req.session.sessionId);
  endAuthenticatedSession(res, config.nodeEnv);
}

export async function logoutAll(req, res) {
  const config = getAppConfig(req);
  await authService.logoutAll(req.user.userId);
  endAuthenticatedSession(res, config.nodeEnv);
}

export async function changePassword(req, res) {
  const config = getAppConfig(req);
  const { cookieValue, csrfToken } = await authService.changePassword(
    {
      userId: req.user.userId,
      ...req.validated.body,
    },
    { absoluteTimeoutHours: config.sessionAbsoluteTimeoutHours },
  );

  setSessionCookie(res, cookieValue, { nodeEnv: config.nodeEnv });
  res.status(200).json({ message: 'Password updated', csrfToken });
}
