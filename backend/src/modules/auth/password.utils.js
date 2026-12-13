import crypto from 'node:crypto';
import fs from 'node:fs';
import argon2 from 'argon2';
import { AppError } from '../../errors/AppError.js';

export const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB (OWASP minimum)
  timeCost: 2,
  parallelism: 1,
});

const BLOCKLIST_PATH = new URL(
  './data/common-passwords-10k.txt',
  import.meta.url,
);

const COMMON_PASSWORDS = new Set(
  fs
    .readFileSync(BLOCKLIST_PATH, 'utf8')
    .split('\n')
    .map((line) => line.replace(/\r$/, '').toLowerCase())
    .filter((line) => line.length > 0),
);

// Computed once at startup using the exact same ARGON2_OPTIONS so timing never drifts
const DUMMY_PASSWORD_HASH = await argon2.hash(
  crypto.randomBytes(32).toString('hex'),
  ARGON2_OPTIONS,
);

export async function hashPassword(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(storedHash, password) {
  try {
    return await argon2.verify(storedHash, password);
  } catch {
    return false;
  }
}

export async function verifyDummyPassword(password) {
  try {
    await argon2.verify(DUMMY_PASSWORD_HASH, password);
  } catch {
    //ignore errors
  }
  return false;
}

export function assertPasswordPolicy(
  password,
  { email = '', username = '' } = {},
) {
  if (
    typeof password !== 'string' ||
    password.length < 12 ||
    password.length > 128
  ) {
    throw new AppError(400, 'Password must be between 12 and 128 characters');
  }

  const lowerPassword = password.toLowerCase();
  //reject common 10k passwords
  if (COMMON_PASSWORDS.has(lowerPassword)) {
    throw new AppError(
      400,
      'Password is too common. Please choose a stronger password.',
    );
  }

  //reject password containing email
  const emailLocalPart = email.trim().toLowerCase().split('@')[0];
  if (emailLocalPart && lowerPassword.includes(emailLocalPart)) {
    throw new AppError(400, 'Password cannot contain your email address');
  }

  //reject password containing username
  const normalizedUsername = username.trim().toLowerCase();
  if (normalizedUsername && lowerPassword.includes(normalizedUsername)) {
    throw new AppError(400, 'Password cannot contain your username');
  }
}
