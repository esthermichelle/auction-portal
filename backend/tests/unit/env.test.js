import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const BASE_ENV = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/auction_portal',
};

describe('parseEnv', () => {
  it('applies sensible security defaults in development and test', () => {
    const devConfig = parseEnv(BASE_ENV);
    const testConfig = parseEnv({ ...BASE_ENV, NODE_ENV: 'test' });

    for (const config of [devConfig, testConfig]) {
      expect(config.port).toBe(8000);
      expect(config.corsOrigins).toEqual([
        'http://localhost:5173',
        'http://localhost:3000',
      ]);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.corsOrigins)).toBe(true);
      expect(config.sessionIdleTimeoutMinutes).toBe(30);
      expect(config.sessionAbsoluteTimeoutHours).toBe(8);
      expect(config.downPaymentDueDays).toBe(3);
      expect(config.finalBalanceDueDays).toBe(7);
      expect(config.trustProxy).toBe(false);
    }
  });

  it('parses, trims, and deduplicates comma-separated CORS_ORIGINS', () => {
    const config = parseEnv({
      ...BASE_ENV,
      CORS_ORIGINS:
        ' https://portal.gov.eg , http://localhost:5173,https://portal.gov.eg ',
    });

    expect(config.corsOrigins).toEqual([
      'https://portal.gov.eg',
      'http://localhost:5173',
    ]);
  });

  it('requires CORS_ORIGINS in production', () => {
    expect(() =>
      parseEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
      }),
    ).toThrow(/CORS_ORIGINS/);

    expect(() =>
      parseEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
        CORS_ORIGINS: '   ',
      }),
    ).toThrow(/CORS_ORIGINS/);

    const prodConfig = parseEnv({
      ...BASE_ENV,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://auctions.gov.eg',
      PUBLIC_API_URL: 'https://api.auctions.gov.eg',
    });
    expect(prodConfig.corsOrigins).toEqual(['https://auctions.gov.eg']);
  });

  it.each([
    '*',
    'null',
    'ftp://auctions.gov.eg',
    'javascript:alert(1)',
    'https://auctions.gov.eg/',
    'https://auctions.gov.eg/api',
    'https://auctions.gov.eg?x=1',
    'not-a-valid-origin',
    'https://auctions.gov.eg,',
  ])('rejects invalid CORS_ORIGINS value %s', (badOrigin) => {
    expect(() =>
      parseEnv({
        ...BASE_ENV,
        CORS_ORIGINS: badOrigin,
      }),
    ).toThrow(/CORS_ORIGINS/);
  });

  it('parses TRUST_PROXY booleans and non-negative hop counts accurately', () => {
    expect(parseEnv({ ...BASE_ENV, TRUST_PROXY: 'false' }).trustProxy).toBe(
      false,
    );
    expect(parseEnv({ ...BASE_ENV, TRUST_PROXY: 'FALSE' }).trustProxy).toBe(
      false,
    );
    expect(parseEnv({ ...BASE_ENV, TRUST_PROXY: 'true' }).trustProxy).toBe(
      true,
    );
    expect(parseEnv({ ...BASE_ENV, TRUST_PROXY: 'TRUE' }).trustProxy).toBe(
      true,
    );
    expect(parseEnv({ ...BASE_ENV, TRUST_PROXY: '0' }).trustProxy).toBe(0);
    expect(parseEnv({ ...BASE_ENV, TRUST_PROXY: '1' }).trustProxy).toBe(1);
    expect(parseEnv({ ...BASE_ENV, TRUST_PROXY: '2' }).trustProxy).toBe(2);
  });

  it.each(['-1', '1.5', 'yes', 'no', ''])(
    'rejects invalid TRUST_PROXY value %s',
    (badTrustProxy) => {
      expect(() =>
        parseEnv({
          ...BASE_ENV,
          TRUST_PROXY: badTrustProxy,
        }),
      ).toThrow(/TRUST_PROXY/);
    },
  );

  it('validates session timeout integers and rejects idle timeout exceeding absolute timeout', () => {
    const custom = parseEnv({
      ...BASE_ENV,
      SESSION_IDLE_TIMEOUT_MINUTES: '15',
      SESSION_ABSOLUTE_TIMEOUT_HOURS: '4',
    });
    expect(custom.sessionIdleTimeoutMinutes).toBe(15);
    expect(custom.sessionAbsoluteTimeoutHours).toBe(4);

    expect(() =>
      parseEnv({ ...BASE_ENV, SESSION_IDLE_TIMEOUT_MINUTES: '0' }),
    ).toThrow(/SESSION_IDLE_TIMEOUT_MINUTES/);

    expect(() =>
      parseEnv({ ...BASE_ENV, SESSION_IDLE_TIMEOUT_MINUTES: '-5' }),
    ).toThrow(/SESSION_IDLE_TIMEOUT_MINUTES/);

    expect(() =>
      parseEnv({ ...BASE_ENV, SESSION_IDLE_TIMEOUT_MINUTES: '12.5' }),
    ).toThrow(/SESSION_IDLE_TIMEOUT_MINUTES/);

    expect(() =>
      parseEnv({ ...BASE_ENV, SESSION_ABSOLUTE_TIMEOUT_HOURS: '0' }),
    ).toThrow(/SESSION_ABSOLUTE_TIMEOUT_HOURS/);

    expect(() =>
      parseEnv({
        ...BASE_ENV,
        SESSION_IDLE_TIMEOUT_MINUTES: '120',
        SESSION_ABSOLUTE_TIMEOUT_HOURS: '1',
      }),
    ).toThrow(/SESSION_ABSOLUTE_TIMEOUT_HOURS/);
  });

  it('validates installment due-day integers and requires final balance due days > down payment due days', () => {
    const custom = parseEnv({
      ...BASE_ENV,
      DOWN_PAYMENT_DUE_DAYS: '2',
      FINAL_BALANCE_DUE_DAYS: '10',
    });
    expect(custom.downPaymentDueDays).toBe(2);
    expect(custom.finalBalanceDueDays).toBe(10);

    expect(() =>
      parseEnv({ ...BASE_ENV, DOWN_PAYMENT_DUE_DAYS: '0' }),
    ).toThrow(/DOWN_PAYMENT_DUE_DAYS/);

    expect(() =>
      parseEnv({ ...BASE_ENV, DOWN_PAYMENT_DUE_DAYS: '-2' }),
    ).toThrow(/DOWN_PAYMENT_DUE_DAYS/);

    expect(() =>
      parseEnv({ ...BASE_ENV, FINAL_BALANCE_DUE_DAYS: '2.5' }),
    ).toThrow(/FINAL_BALANCE_DUE_DAYS/);

    expect(() =>
      parseEnv({
        ...BASE_ENV,
        DOWN_PAYMENT_DUE_DAYS: '5',
        FINAL_BALANCE_DUE_DAYS: '5',
      }),
    ).toThrow(/FINAL_BALANCE_DUE_DAYS/);

    expect(() =>
      parseEnv({
        ...BASE_ENV,
        DOWN_PAYMENT_DUE_DAYS: '8',
        FINAL_BALANCE_DUE_DAYS: '7',
      }),
    ).toThrow(/FINAL_BALANCE_DUE_DAYS/);
  });

  it('enables background jobs by default except under NODE_ENV=test', () => {
    expect(parseEnv(BASE_ENV).jobsEnabled).toBe(true);
    expect(
      parseEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://a.test',
        PUBLIC_API_URL: 'https://api.a.test',
      }).jobsEnabled,
    ).toBe(true);
    expect(parseEnv({ ...BASE_ENV, NODE_ENV: 'test' }).jobsEnabled).toBe(false);
    expect(parseEnv(BASE_ENV).jobsIntervalSeconds).toBe(30);
  });

  it('lets JOBS_ENABLED override the default in either direction', () => {
    expect(parseEnv({ ...BASE_ENV, JOBS_ENABLED: 'false' }).jobsEnabled).toBe(
      false,
    );
    expect(
      parseEnv({ ...BASE_ENV, NODE_ENV: 'test', JOBS_ENABLED: 'true' })
        .jobsEnabled,
    ).toBe(true);
  });

  it('rejects invalid JOBS_ENABLED and out-of-range JOBS_INTERVAL_SECONDS', () => {
    expect(() => parseEnv({ ...BASE_ENV, JOBS_ENABLED: 'yes' })).toThrow(
      /JOBS_ENABLED/,
    );
    expect(() => parseEnv({ ...BASE_ENV, JOBS_INTERVAL_SECONDS: '1' })).toThrow(
      /JOBS_INTERVAL_SECONDS/,
    );
    expect(
      parseEnv({ ...BASE_ENV, JOBS_INTERVAL_SECONDS: '60' })
        .jobsIntervalSeconds,
    ).toBe(60);
  });
});

describe('upload settings', () => {
  it('defaults the uploads folder and public URL outside production', () => {
    const config = parseEnv({ ...BASE_ENV, PORT: '8123' });
    expect(config.uploadsDir).toMatch(/[\\/]backend[\\/]uploads$/);
    expect(config.publicApiUrl).toBe('http://localhost:8123');
  });

  it('trims a trailing slash and rejects bad PUBLIC_API_URL values', () => {
    expect(
      parseEnv({ ...BASE_ENV, PUBLIC_API_URL: 'https://api.portal.gov.eg/' })
        .publicApiUrl,
    ).toBe('https://api.portal.gov.eg');
    for (const bad of ['not a url', 'ftp://x.eg', 'https://x.eg/?a=1']) {
      expect(() => parseEnv({ ...BASE_ENV, PUBLIC_API_URL: bad })).toThrow(
        /PUBLIC_API_URL/,
      );
    }
  });

  it('requires PUBLIC_API_URL in production', () => {
    expect(() =>
      parseEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://auctions.gov.eg',
      }),
    ).toThrow(/PUBLIC_API_URL is required/);
  });
});
