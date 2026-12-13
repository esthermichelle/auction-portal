import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { pool, withTransaction } from '../src/db/pool.js';
import {
  insertAdmin,
  insertBootstrapAdminAuditLog,
  insertUser,
} from '../src/modules/auth/auth.repository.js';
import {
  emailField,
  middleInitialField,
  nationalIdField,
  newPasswordField,
  personNameField,
  usernameField,
} from '../src/modules/auth/auth.schema.js';
import {
  assertPasswordPolicy,
  hashPassword,
} from '../src/modules/auth/password.utils.js';

const bootstrapAdminSchema = z.object({
  email: emailField,
  username: usernameField,
  password: newPasswordField,
  fname: personNameField,
  minit: middleInitialField,
  lname: personNameField,
  nationalId: nationalIdField,
  department: z.string().trim().min(1).max(150),
});

export async function bootstrapAdmin(rawInput) {
  const input = bootstrapAdminSchema.parse(rawInput);

  assertPasswordPolicy(input.password, {
    email: input.email,
    username: input.username,
  });

  const passwordHash = await hashPassword(input.password);

  return withTransaction(async (client) => {
    const baseUser = await insertUser(
      {
        userRole: 'ADMIN',
        email: input.email,
        username: input.username,
        passwordHash,
        accountStatus: 'ACTIVE',
      },
      client,
    );

    await insertAdmin(
      {
        userId: baseUser.userId,
        fname: input.fname,
        minit: input.minit,
        lname: input.lname,
        nationalId: input.nationalId,
        department: input.department,
      },
      client,
    );

    const { logId } = await insertBootstrapAdminAuditLog(
      { targetUserId: baseUser.userId },
      client,
    );

    return {
      ...baseUser,
      logId,
    };
  });
}

function readCliInput() {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      username: { type: 'string' },
      password: { type: 'string' },
      fname: { type: 'string' },
      minit: { type: 'string' },
      lname: { type: 'string' },
      'national-id': { type: 'string' },
      department: { type: 'string' },
    },
  });

  return {
    email: values.email ?? process.env.ADMIN_EMAIL,
    username: values.username ?? process.env.ADMIN_USERNAME,
    password: values.password ?? process.env.ADMIN_PASSWORD,
    fname: values.fname ?? process.env.ADMIN_FNAME,
    minit: values.minit ?? process.env.ADMIN_MINIT,
    lname: values.lname ?? process.env.ADMIN_LNAME,
    nationalId: values['national-id'] ?? process.env.ADMIN_NATIONAL_ID,
    department: values.department ?? process.env.ADMIN_DEPARTMENT,
  };
}

const isDirectEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntrypoint) {
  try {
    const created = await bootstrapAdmin(readCliInput());
    console.log(
      `Bootstrapped ADMIN user_id=${created.userId} (${created.email}), audit log_id=${created.logId}`,
    );
  } catch (err) {
    console.error('Failed to bootstrap admin account:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
