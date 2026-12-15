import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import {
  extractCookiePair,
  loginUser,
  registerIndividual,
} from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';

describe('Auth logout, logout-all, and change-password integration', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('POST /api/auth/logout enforces CSRF, revokes only the current device, and sends cleanup headers', async () => {
    const device1 = await registerIndividual();
    const device2 = await loginUser(
      device1.payload.email,
      device1.payload.password,
    );

    const noCsrfRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [device1.cookie]);
    expect(noCsrfRes.status).toBe(403);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [device1.cookie])
      .set('X-CSRF-Token', device1.csrfToken);

    expect(logoutRes.status).toBe(204);
    expect(logoutRes.headers['cache-control']).toBe('no-store');
    expect(logoutRes.headers['clear-site-data']).toBe('"cookies", "storage"');
    expect(logoutRes.headers['set-cookie']?.[0]).toContain('sid=;');

    const d1Me = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [device1.cookie]);
    expect(d1Me.status).toBe(401);

    const d2Me = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [device2.cookie]);
    expect(d2Me.status).toBe(200);
    expect(d2Me.body.user.userId).toBe(device1.user.userId);
  });

  it('POST /api/auth/logout-all revokes all sessions for the user without affecting other users', async () => {
    const userA1 = await registerIndividual();
    const userA2 = await loginUser(
      userA1.payload.email,
      userA1.payload.password,
    );
    const userB = await registerIndividual({
      email: 'other.user@example.test',
      username: 'other_user',
      nationalId: '29601019999999',
    });

    const res = await request(app)
      .post('/api/auth/logout-all')
      .set('Cookie', [userA1.cookie])
      .set('X-CSRF-Token', userA1.csrfToken);

    expect(res.status).toBe(204);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['clear-site-data']).toBe('"cookies", "storage"');
    expect(res.headers['set-cookie']?.[0]).toContain('sid=;');

    const a1Me = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [userA1.cookie]);
    const a2Me = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [userA2.cookie]);
    const bMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [userB.cookie]);

    expect(a1Me.status).toBe(401);
    expect(a2Me.status).toBe(401);
    expect(bMe.status).toBe(200);
  });

  it('POST /api/auth/change-password rejects missing CSRF, wrong current password, reuse, and weak passwords', async () => {
    const device1 = await registerIndividual();
    const newPassword = 'Brand New Secure Passphrase 2027!';

    const noCsrf = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', [device1.cookie])
      .send({
        currentPassword: device1.payload.password,
        newPassword,
      });
    expect(noCsrf.status).toBe(403);

    const wrongCurrent = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', [device1.cookie])
      .set('X-CSRF-Token', device1.csrfToken)
      .send({
        currentPassword: 'Not The Current Password 123',
        newPassword,
      });
    expect(wrongCurrent.status).toBe(401);
    expect(wrongCurrent.body).toEqual({
      error: 'Current password is incorrect',
    });

    const samePass = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', [device1.cookie])
      .set('X-CSRF-Token', device1.csrfToken)
      .send({
        currentPassword: device1.payload.password,
        newPassword: device1.payload.password,
      });
    expect(samePass.status).toBe(400);

    const weakPass = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', [device1.cookie])
      .set('X-CSRF-Token', device1.csrfToken)
      .send({
        currentPassword: device1.payload.password,
        newPassword: 'QWERTY123456',
      });
    expect(weakPass.status).toBe(400);
  });

  it('POST /api/auth/change-password rotates the session, revokes old sessions, and updates credentials', async () => {
    const device1 = await registerIndividual();
    const device2 = await loginUser(
      device1.payload.email,
      device1.payload.password,
    );
    const newPassword = 'Brand New Secure Passphrase 2027!';

    const changeRes = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', [device1.cookie])
      .set('X-CSRF-Token', device1.csrfToken)
      .send({
        currentPassword: device1.payload.password,
        newPassword,
      });

    expect(changeRes.status).toBe(200);
    expect(changeRes.headers['cache-control']).toBe('no-store');
    expect(changeRes.body).toEqual({
      message: 'Password updated',
      csrfToken: expect.any(String),
    });
    expect(changeRes.body.csrfToken).not.toBe(device1.csrfToken);

    const rotatedCookie = extractCookiePair(changeRes.headers['set-cookie']);
    expect(rotatedCookie).toBeTruthy();
    expect(rotatedCookie).not.toBe(device1.cookie);

    const d1Me = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [device1.cookie]);
    const d2Me = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [device2.cookie]);
    expect(d1Me.status).toBe(401);
    expect(d2Me.status).toBe(401);

    const rotatedMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [rotatedCookie]);
    expect(rotatedMe.status).toBe(200);
    expect(rotatedMe.body.csrfToken).toBe(changeRes.body.csrfToken);

    const oldLogin = await request(app).post('/api/auth/login').send({
      email: device1.payload.email,
      password: device1.payload.password,
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/auth/login').send({
      email: device1.payload.email,
      password: newPassword,
    });
    expect(newLogin.status).toBe(200);
  });

  it('DEFAULTED accounts keep read-only access (me, logout, logout-all) but cannot change their password', async () => {
    const device1 = await registerIndividual();
    const device2 = await loginUser(
      device1.payload.email,
      device1.payload.password,
    );
    const device3 = await loginUser(
      device1.payload.email,
      device1.payload.password,
    );
    const userId = device1.user.userId;

    await pool.query(
      `UPDATE users SET account_status = 'DEFAULTED' WHERE user_id = $1`,
      [userId],
    );

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [device1.cookie]);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.accountStatus).toBe('DEFAULTED');

    const passwordBefore = await pool.query(
      `SELECT password FROM users WHERE user_id = $1`,
      [userId],
    );
    const changeRes = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', [device1.cookie])
      .set('X-CSRF-Token', device1.csrfToken)
      .send({
        currentPassword: device1.payload.password,
        newPassword: 'Brand New Secure Passphrase 2027!',
      });
    expect(changeRes.status).toBe(403);
    expect(changeRes.body).toEqual({
      error: 'Account is not active. Please contact support.',
    });

    // The blocked change-password must not touch the hash or any session.
    const passwordAfter = await pool.query(
      `SELECT password FROM users WHERE user_id = $1`,
      [userId],
    );
    expect(passwordAfter.rows[0].password).toBe(
      passwordBefore.rows[0].password,
    );
    const sessionsAfterChange = await pool.query(
      `SELECT COUNT(*)::int AS c FROM user_sessions WHERE user_id = $1`,
      [userId],
    );
    expect(sessionsAfterChange.rows[0].c).toBe(3);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [device1.cookie])
      .set('X-CSRF-Token', device1.csrfToken);
    expect(logoutRes.status).toBe(204);

    const logoutAllRes = await request(app)
      .post('/api/auth/logout-all')
      .set('Cookie', [device2.cookie])
      .set('X-CSRF-Token', device2.csrfToken);
    expect(logoutAllRes.status).toBe(204);

    const device3Me = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [device3.cookie]);
    expect(device3Me.status).toBe(401);
  });
});
