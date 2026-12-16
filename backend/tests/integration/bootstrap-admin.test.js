import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin } from '../../scripts/create-admin.js';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';

function validAdminInput(overrides = {}) {
  return {
    email: 'Root.Admin@Gov.Eg',
    username: 'root_admin',
    password: 'Gov Portal Bootstrap Secret 2026!',
    fname: 'Khaled',
    minit: 'A',
    lname: 'Mansour',
    nationalId: '28501011234567',
    department: 'General Authority for Governmental Services',
    ...overrides,
  };
}

describe('Offline admin bootstrap script (scripts/create-admin.js)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('creates users + admin + SYSTEM audit_log + user_log atomically and allows Admin login', async () => {
    const input = validAdminInput();
    const created = await bootstrapAdmin(input);

    expect(created).toEqual({
      userId: expect.any(String),
      email: 'root.admin@gov.eg',
      username: 'root_admin',
      userRole: 'ADMIN',
      accountStatus: 'ACTIVE',
      logId: expect.any(String),
    });

    const userRow = await pool.query(
      `SELECT user_role, email, password, account_status FROM users WHERE user_id = $1`,
      [created.userId],
    );
    expect(userRow.rows[0].user_role).toBe('ADMIN');
    expect(userRow.rows[0].email).toBe('root.admin@gov.eg');
    expect(userRow.rows[0].account_status).toBe('ACTIVE');
    expect(userRow.rows[0].password).toMatch(/^\$argon2id\$/);

    const adminRow = await pool.query(
      `SELECT fname, minit, lname, national_id, department FROM admin WHERE user_id = $1`,
      [created.userId],
    );
    expect(adminRow.rows[0]).toEqual({
      fname: 'Khaled',
      minit: 'A',
      lname: 'Mansour',
      national_id: '28501011234567',
      department: 'General Authority for Governmental Services',
    });

    const auditRow = await pool.query(
      `SELECT a.log_type, a.actor_type, a.action_type, a.admin_id,
              ul.previous_account_status, ul.new_account_status, ul.target_user_id
       FROM audit_log a
       INNER JOIN user_log ul ON ul.log_id = a.log_id
       WHERE a.log_id = $1`,
      [created.logId],
    );
    expect(auditRow.rows[0]).toEqual({
      log_type: 'USER',
      actor_type: 'SYSTEM',
      action_type: 'BOOTSTRAP_ADMIN',
      admin_id: null,
      previous_account_status: null,
      new_account_status: 'ACTIVE',
      target_user_id: created.userId,
    });

    // Bootstrapped admin can sign in immediately through POST /api/auth/login
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'root.admin@gov.eg',
      password: input.password,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user).toEqual({
      userId: created.userId,
      email: 'root.admin@gov.eg',
      username: 'root_admin',
      userRole: 'ADMIN',
      accountStatus: 'ACTIVE',
    });
  });

  it('enforces password policy and rolls back atomically on unique conflict with zero orphans', async () => {
    await expect(
      bootstrapAdmin(validAdminInput({ password: 'QWERTY123456' })),
    ).rejects.toThrow();

    await expect(
      bootstrapAdmin(validAdminInput({ nationalId: 'invalid' })),
    ).rejects.toThrow();

    const beforeSeed = await pool.query(`SELECT COUNT(*)::int AS c FROM users`);
    expect(beforeSeed.rows[0].c).toBe(0);

    await bootstrapAdmin(validAdminInput());

    // Duplicate nationalId with a new email must roll back users, admin, audit_log, and user_log
    await expect(
      bootstrapAdmin(
        validAdminInput({
          email: 'second.admin@gov.eg',
          username: 'second_admin',
        }),
      ),
    ).rejects.toMatchObject({ code: '23505' });

    const counts = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users) AS users,
        (SELECT COUNT(*)::int FROM admin) AS admins,
        (SELECT COUNT(*)::int FROM audit_log) AS audit_logs,
        (SELECT COUNT(*)::int FROM user_log) AS user_logs
    `);
    expect(counts.rows[0]).toEqual({
      users: 1,
      admins: 1,
      audit_logs: 1,
      user_logs: 1,
    });
  });
});
