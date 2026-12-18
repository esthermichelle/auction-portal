import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const envFile = process.env.NODE_ENV === 'test' ? '.env.test' : '.env';
dotenv.config({ path: envFile });

const DEFAULT_DEV_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3000',
];

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1, 'DATABASE_URL is required')
    .refine(
      (value) =>
        value.startsWith('postgres://') || value.startsWith('postgresql://'),
      'DATABASE_URL must start with postgres:// or postgresql://',
    ),
  CORS_ORIGINS: z.string().optional(),
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().positive().default(30),
  SESSION_ABSOLUTE_TIMEOUT_HOURS: z.coerce.number().int().positive().default(8),
  DOWN_PAYMENT_DUE_DAYS: z.coerce.number().int().positive().default(3),
  FINAL_BALANCE_DUE_DAYS: z.coerce.number().int().positive().default(7),
  TRUST_PROXY: z.string().optional(),
  JOBS_ENABLED: z.enum(['true', 'false']).optional(),
  JOBS_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(3600).default(30),
  // Where uploaded item photos are stored and the public URL of this API
  // (photo URLs saved in the DB are built from it).
  UPLOADS_DIR: z.string().trim().min(1).optional(),
  PUBLIC_API_URL: z.string().trim().optional(),
});

const BACKEND_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function parsePublicApiUrl(rawValue, nodeEnv, port) {
  if (!rawValue) {
    if (nodeEnv === 'production') {
      throw new Error(
        'Invalid environment configuration: PUBLIC_API_URL is required in production',
      );
    }
    return `http://localhost:${port}`;
  }

  let url;
  try {
    url = new URL(rawValue);
  } catch {
    url = null;
  }
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Invalid environment configuration: PUBLIC_API_URL must be an http(s):// URL without query or hash',
    );
  }
  return url.href.replace(/\/+$/, '');
}

function parseCorsOrigins(rawValue, nodeEnv) {
  if (!rawValue || rawValue.trim() === '') {
    if (nodeEnv === 'production') {
      throw new Error(
        'Invalid environment configuration: CORS_ORIGINS is required in production',
      );
    }
    return DEFAULT_DEV_CORS_ORIGINS;
  }

  const origins = rawValue.split(',').map((entry) => entry.trim());
  for (const origin of origins) {
    let url;
    try {
      url = new URL(origin);
    } catch {
      throw new Error(
        `Invalid environment configuration: CORS_ORIGINS contains invalid origin "${origin}"`,
      );
    }

    const isHttp = url.protocol === 'http:' || url.protocol === 'https:';
    if (!isHttp || url.origin !== origin) {
      throw new Error(
        `Invalid environment configuration: CORS_ORIGINS must contain exact http(s):// origins (got "${origin}")`,
      );
    }
  }

  return [...new Set(origins)];
}

function parseTrustProxy(rawValue) {
  if (rawValue === undefined) {
    return false;
  }

  const value = rawValue.trim().toLowerCase();
  if (value === 'false') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);

  throw new Error(
    'Invalid environment configuration: TRUST_PROXY must be "true", "false", or a non-negative integer',
  );
}

export function parseEnv(rawEnv) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const {
    NODE_ENV,
    PORT,
    DATABASE_URL,
    CORS_ORIGINS,
    SESSION_IDLE_TIMEOUT_MINUTES,
    SESSION_ABSOLUTE_TIMEOUT_HOURS,
    DOWN_PAYMENT_DUE_DAYS,
    FINAL_BALANCE_DUE_DAYS,
    TRUST_PROXY,
    JOBS_ENABLED,
    JOBS_INTERVAL_SECONDS,
    UPLOADS_DIR,
    PUBLIC_API_URL,
  } = parsed.data;

  if (SESSION_IDLE_TIMEOUT_MINUTES > SESSION_ABSOLUTE_TIMEOUT_HOURS * 60) {
    throw new Error(
      'Invalid environment configuration: SESSION_ABSOLUTE_TIMEOUT_HOURS must be at least SESSION_IDLE_TIMEOUT_MINUTES',
    );
  }

  if (FINAL_BALANCE_DUE_DAYS <= DOWN_PAYMENT_DUE_DAYS) {
    throw new Error(
      'Invalid environment configuration: FINAL_BALANCE_DUE_DAYS must be greater than DOWN_PAYMENT_DUE_DAYS',
    );
  }

  const corsOrigins = parseCorsOrigins(CORS_ORIGINS, NODE_ENV);
  const trustProxy = parseTrustProxy(TRUST_PROXY);

  // Freeze config so runtime code cannot mutate it
  return Object.freeze({
    nodeEnv: NODE_ENV,
    port: PORT,
    databaseUrl: DATABASE_URL,
    corsOrigins: Object.freeze([...corsOrigins]),
    sessionIdleTimeoutMinutes: SESSION_IDLE_TIMEOUT_MINUTES,
    sessionAbsoluteTimeoutHours: SESSION_ABSOLUTE_TIMEOUT_HOURS,
    downPaymentDueDays: DOWN_PAYMENT_DUE_DAYS,
    finalBalanceDueDays: FINAL_BALANCE_DUE_DAYS,
    trustProxy,
    // Background jobs default to on, except under NODE_ENV=test.
    jobsEnabled:
      JOBS_ENABLED === undefined
        ? NODE_ENV !== 'test'
        : JOBS_ENABLED === 'true',
    jobsIntervalSeconds: JOBS_INTERVAL_SECONDS,
    uploadsDir: path.resolve(BACKEND_ROOT, UPLOADS_DIR ?? 'uploads'),
    publicApiUrl: parsePublicApiUrl(PUBLIC_API_URL, NODE_ENV, PORT),
  });
}

export const env = parseEnv(process.env);
