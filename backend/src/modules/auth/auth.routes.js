import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireActiveAccount } from '../../middlewares/requireActiveAccount.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import { verifyOriginAndContentType } from '../../middlewares/verifyOriginAndContentType.js';
import * as authController from './auth.controller.js';
import {
  changePasswordBodySchema,
  loginBodySchema,
  registerBodySchema,
} from './auth.schema.js';

// Look up per-app limiters from app.locals at request time so tests can pass
// createApp({ rateLimitOverrides }) with isolated counters without wrapping the router.
function applyRateLimiter(name) {
  return (req, res, next) => {
    const limiter = req.app?.locals?.rateLimiters?.[name];
    if (!limiter) {
      return next();
    }
    return limiter(req, res, next);
  };
}

export const authRouter = Router();

//setting 'Cache-Control' header to 'no-store'
//prevents browsers, CDNs, and proxies from saving any copy of the HTTP response
authRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

authRouter.post(
  '/register',
  verifyOriginAndContentType,
  applyRateLimiter('register'),
  validateRequest({ body: registerBodySchema }),
  authController.register,
);

authRouter.post(
  '/login',
  verifyOriginAndContentType,
  applyRateLimiter('loginIp'),
  applyRateLimiter('loginAccount'),
  validateRequest({ body: loginBodySchema }),
  authController.login,
);

//On reload, the frontend calls GET /api/auth/me to get { user, csrfToken }
// since session cookie is HttpOnly (frontend JS can't read it) and csrfToken lives only in JS memory
authRouter.get('/me', authenticate, authController.me);

authRouter.post('/logout', authenticate, verifyCsrf, authController.logout);

authRouter.post(
  '/logout-all',
  authenticate,
  verifyCsrf,
  authController.logoutAll,
);

authRouter.post(
  '/change-password',
  authenticate,
  requireActiveAccount,
  verifyCsrf,
  applyRateLimiter('changePassword'),
  validateRequest({ body: changePasswordBodySchema }),
  authController.changePassword,
);
