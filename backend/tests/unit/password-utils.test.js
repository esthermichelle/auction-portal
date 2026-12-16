import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/errors/AppError.js';
import {
  assertPasswordPolicy,
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from '../../src/modules/auth/password.utils.js';

describe('password.utils', () => {
  it('hashes with OWASP argon2id parameters and preserves whitespace without trimming', async () => {
    const spacedPassword = '  correct horse battery  ';
    const hash = await hashPassword(spacedPassword);

    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(hash, spacedPassword)).toBe(true);
    expect(await verifyPassword(hash, spacedPassword.trim())).toBe(false);
    expect(await verifyPassword(hash, 'wrong-password-1234')).toBe(false);
  });

  it('runs a real argon2id verification on verifyDummyPassword and returns false', async () => {
    expect(await verifyDummyPassword('any-password-value')).toBe(false);
  });

  it('enforces length, offline 10k blocklist, and identity containment rules', () => {
    expect(() =>
      assertPasswordPolicy('  my strong cairo passphrase  ', {
        email: 'ahmed.ali@example.test',
        username: 'cairo_bidder',
      }),
    ).not.toThrow();

    // Too short (< 12) and too long (> 128)
    for (const badLen of ['short123456', 'a'.repeat(129)]) {
      expect(() =>
        assertPasswordPolicy(badLen, {
          email: 'ahmed@example.test',
          username: 'ahmed_u',
        }),
      ).toThrow(AppError);
    }

    // Matches bundled SecLists top-10k list (case-insensitive)
    for (const common of ['123456qwerty', 'QWERTY123456', '1qaz2wsx3edc']) {
      expect(() =>
        assertPasswordPolicy(common, {
          email: 'user@example.test',
          username: 'gooduser',
        }),
      ).toThrow(AppError);
    }

    // Contains email local-part or username (case-insensitive)
    expect(() =>
      assertPasswordPolicy('Super-Ahmed.Ali-2026!', {
        email: 'ahmed.ali@example.test',
        username: 'othername',
      }),
    ).toThrow(AppError);

    expect(() =>
      assertPasswordPolicy('My-CAIRO_BIDDER-Pass!', {
        email: 'someone@example.test',
        username: 'cairo_bidder',
      }),
    ).toThrow(AppError);
  });
});
