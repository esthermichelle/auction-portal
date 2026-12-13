import dotenv from 'dotenv';
import { z } from 'zod';

const envFile = process.env.NODE_ENV === 'test' ? '.env.test' : '.env';
dotenv.config({ path: envFile });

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
  JWT_SECRET: z.string().trim().min(1).optional(),
});

const PLACEHOLDER_JWT_SECRET = 'change-me-to-a-long-random-secret';
const TEST_JWT_SECRET = 'test-jwt-secret';

/**
 * Resolve and validate JWT_SECRET for the given environment.
 * Required everywhere except NODE_ENV=test (where the .env.test value,
 * or the .env.test.example default, is used). In production the secret
 * must additionally not be the .env.example placeholder and must be at
 * least 32 characters long.
 */
export function resolveJwtSecret(nodeEnv, jwtSecretValue) {
  const value =
    typeof jwtSecretValue === 'string' ? jwtSecretValue.trim() : '';

  if (nodeEnv === 'test') {
    return value || TEST_JWT_SECRET;
  }

  if (!value) {
    throw new Error(
      'JWT_SECRET is required: set a real secret in the environment (see backend/.env.example)',
    );
  }

  if (nodeEnv === 'production') {
    if (value === PLACEHOLDER_JWT_SECRET) {
      throw new Error(
        'JWT_SECRET must not be the placeholder value from .env.example in production',
      );
    }
    if (value.length < 32) {
      throw new Error(
        'JWT_SECRET must be at least 32 characters in production',
      );
    }
  }

  return value;
}

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

const jwtSecret = resolveJwtSecret(
  parsed.data.NODE_ENV,
  parsed.data.JWT_SECRET,
);

//freeze makes it read only
export const env = Object.freeze({
  nodeEnv: parsed.data.NODE_ENV,
  port: parsed.data.PORT,
  databaseUrl: parsed.data.DATABASE_URL,
  jwtSecret,
});
