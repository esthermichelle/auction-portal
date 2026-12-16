import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

// pass-through middleware used when rate limiting is disabled (e.g., default test
// runs)
function disabledLimiter(_req, _res, next) {
  next();
}

// Formats 429 responses to match our JSON { error } contract and sets a whole-second
// Retry-After header (clamped to >= 1s so near-boundary resets never send 0).
function rateLimitHandler(req, res, _next, options) {
  const resetMs = req.rateLimit?.resetTime?.getTime();
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil(((resetMs ?? Date.now() + options.windowMs) - Date.now()) / 1000),
  );

  res.set('Retry-After', String(retryAfterSeconds));
  res.status(429).json({
    error:
      typeof options.message === 'string'
        ? options.message
        : 'Too many requests. Please try again later.',
  });
}

// Applies shared options, and called with passed options
function makeLimiter(options) {
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: rateLimitHandler,
    ...options,
  });
}

// normalizes IPs and Emails and puts them in key format Ip:Email
function create_IpEmail_Key(req) {
  const ipKey = ipKeyGenerator(req.ip || '127.0.0.1'); //normalizes IP addresses
  const normalizedEmail =
    typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
  return `${ipKey}:${normalizedEmail}`;
}

// Keys authenticated endpoints by userId so throttling one account doesn't affect
// other users sharing an office/NAT IP; falls back to IP if req.user is missing.
function create_userId_key(req) {
  return `user:${req.user.userId}`;
}

export function createRateLimiters({ enabled = true, overrides = {} } = {}) {
  //if limiting disabled
  if (!enabled) {
    return {
      register: disabledLimiter,
      loginIp: disabledLimiter,
      loginAccount: disabledLimiter,
      changePassword: disabledLimiter,
      placeBid: disabledLimiter,
    };
  }
  //enabled
  return {
    //fo register endpoint
    register: makeLimiter({
      windowMs: ONE_HOUR_MS,
      limit: 10,
      message: 'Too many registration attempts. Please try again later.',
      //where tests pass custom options to override those ubove
      ...overrides.register,
    }),
    // "loginIp" & "loginAccount" are for login endpoint
    // loginIp => limiting per IP => limit: 20
    // loginAccount => key on (IP, email) => to stop targeting one email => limit: 5
    loginIp: makeLimiter({
      windowMs: FIFTEEN_MINUTES_MS,
      limit: 20,
      message: 'Too many login attempts. Please try again later.',
      ...overrides.loginIp,
    }),
    loginAccount: makeLimiter({
      windowMs: FIFTEEN_MINUTES_MS,
      limit: 5,
      skipSuccessfulRequests: true,
      message:
        'Too many failed login attempts for this account. Please try again later.',
      keyGenerator: create_IpEmail_Key,
      ...overrides.loginAccount,
    }),
    placeBid: makeLimiter({
      windowMs: 60 * 1000,
      limit: 30,
      message: 'Too many bid attempts. Please try again later.',
      keyGenerator: create_userId_key,
      ...overrides.placeBid,
    }),
    changePassword: makeLimiter({
      windowMs: FIFTEEN_MINUTES_MS,
      limit: 5,
      message: 'Too many password change attempts. Please try again later.',
      keyGenerator: create_userId_key,
      ...overrides.changePassword,
    }),
  };
}
