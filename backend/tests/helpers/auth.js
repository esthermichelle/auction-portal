import request from 'supertest';
import { expect } from 'vitest';
import { app as defaultApp } from '../../src/app.js';
import { createSession } from '../../src/modules/auth/auth.repository.js';
import { generateSessionTokens } from '../../src/modules/auth/session.utils.js';

export function extractCookiePair(setCookieHeaders, cookieName = 'sid') {
  const header = (setCookieHeaders || []).find((value) =>
    value.startsWith(`${cookieName}=`),
  );
  return header ? header.split(';')[0] : null;
}

export function validIndividualPayload(overrides = {}) {
  return {
    email: 'Ahmed.Bidder@Example.Test',
    username: 'ahmed_bidder',
    password: 'Strong Unique Passphrase 2026!',
    bidderType: 'INDIVIDUAL',
    fname: 'Ahmed',
    minit: 'M',
    lname: 'Hassan',
    nationalId: '29501011234567',
    ...overrides,
  };
}

export function validDealerPayload(overrides = {}) {
  return {
    email: 'Dealer.Corp@Example.Test',
    username: 'nile_motors',
    password: 'Another Strong Passphrase 2026!',
    bidderType: 'DEALER',
    companyName: 'Nile Auto Trading LLC',
    commercialRegisterNo: 'CR-2026-001',
    taxRegisterNo: 'TR-2026-001',
    taxCardExpiryDate: '2030-12-31',
    ...overrides,
  };
}

export async function registerIndividual(
  overrides = {},
  targetApp = defaultApp,
) {
  const payload = validIndividualPayload(overrides);
  const res = await request(targetApp).post('/api/auth/register').send(payload);
  expect(res.status).toBe(201);

  return {
    payload,
    user: res.body.user,
    csrfToken: res.body.csrfToken,
    cookie: extractCookiePair(res.headers['set-cookie']),
  };
}

export async function loginUser(email, password, targetApp = defaultApp) {
  const res = await request(targetApp)
    .post('/api/auth/login')
    .send({ email, password });
  expect(res.status).toBe(200);

  return {
    user: res.body.user,
    csrfToken: res.body.csrfToken,
    cookie: extractCookiePair(res.headers['set-cookie']),
  };
}

export async function seedSessionForUser(userId, absoluteTimeoutHours = 8) {
  const tokens = generateSessionTokens();
  await createSession({
    sessionId: tokens.sessionId,
    secretHash: tokens.secretHash,
    csrfToken: tokens.csrfToken,
    userId,
    absoluteTimeoutHours,
  });
  return tokens;
}
