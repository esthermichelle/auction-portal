import argon2 from 'argon2';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/modules/auth/auth.repository.js', () => ({
  findUserForLoginByEmail: vi.fn(),
}));

import * as authRepository from '../../src/modules/auth/auth.repository.js';
import { login } from '../../src/modules/auth/auth.service.js';

describe('authService.login timing anti-enumeration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs a real dummy argon2.verify when the email is not found and throws neutral 401', async () => {
    authRepository.findUserForLoginByEmail.mockResolvedValue(null);
    const verifySpy = vi.spyOn(argon2, 'verify');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(
      login({
        email: 'Unknown@Example.Test',
        password: 'SomeValidPassword123',
      }),
    ).rejects.toMatchObject({
      statusCode: 401,
      message: 'Invalid email or password',
    });

    expect(authRepository.findUserForLoginByEmail).toHaveBeenCalledWith(
      'unknown@example.test',
    );
    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(verifySpy).toHaveBeenCalledWith(
      expect.stringMatching(/^\$argon2id\$/),
      'SomeValidPassword123',
    );
    expect(warnSpy).toHaveBeenCalled();
  });
});
