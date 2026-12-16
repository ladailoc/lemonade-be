import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const DEFAULT_DEV_JWT_SECRET = 'local-dev-jwt-secret-change-me-32-bytes';

const EnvSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DIRECT_URL: z.string().optional(),
    DATABASE_URL_TEST: z.string().optional(),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),
    PAYMENT_MODE: z.string().default('SANDBOX'),
    ENABLE_PAYMENT_SIMULATOR: z
      .enum(['true', 'false'])
      .default('true')
      .transform((val) => val === 'true'),
    SIMULATOR_API_KEY: z.string().min(8).default('local-dev-sim-key-change-me'),
    CRON_SECRET: z.string().min(8).default('local-dev-cron-key-change-me'),
    JWT_SECRET: z.string().min(1).default(DEFAULT_DEV_JWT_SECRET),
    ADMIN_SEED_EMAIL: z.string().trim().email().default('admin-demo@lemonade.local'),
    ADMIN_SEED_PASSWORD: z.string().min(8).default('AdminDemo@2026!'),
    SUPABASE_URL: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().url().optional(),
    ),
    SUPABASE_SERVICE_ROLE_KEY: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().min(1).optional(),
    ),
    SUPABASE_STORAGE_BUCKET: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().min(1).default('lemonade-assets'),
    ),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (data.SIMULATOR_API_KEY === 'local-dev-sim-key-change-me') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SIMULATOR_API_KEY'],
          message: 'SIMULATOR_API_KEY must be explicitly configured in production',
        });
      }
      if (data.CRON_SECRET === 'local-dev-cron-key-change-me') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CRON_SECRET'],
          message: 'CRON_SECRET must be explicitly configured in production',
        });
      }
      if (
        Buffer.byteLength(data.JWT_SECRET, 'utf8') < 32 ||
        data.JWT_SECRET === DEFAULT_DEV_JWT_SECRET ||
        data.JWT_SECRET === 'replace-with-random-32-plus-byte-secret'
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET must be at least 32 random bytes in production',
        });
      }
      if (data.ADMIN_SEED_PASSWORD === 'replace-with-strong-admin-password') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ADMIN_SEED_PASSWORD'],
          message: 'ADMIN_SEED_PASSWORD must be explicitly configured in production',
        });
      }
    }
  });

export interface AppEnv {
  PORT: number;
  NODE_ENV: 'development' | 'test' | 'production';
  DATABASE_URL: string;
  DIRECT_URL?: string;
  DATABASE_URL_TEST?: string;
  CORS_ORIGINS: string[];
  PAYMENT_MODE: string;
  ENABLE_PAYMENT_SIMULATOR: boolean;
  SIMULATOR_API_KEY: string;
  CRON_SECRET: string;
  JWT_SECRET: string;
  ADMIN_SEED_EMAIL: string;
  ADMIN_SEED_PASSWORD: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_STORAGE_BUCKET: string;
}

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = EnvSchema.parse(raw);
  const corsOrigins = parsed.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  return {
    PORT: parsed.PORT,
    NODE_ENV: parsed.NODE_ENV,
    DATABASE_URL: parsed.DATABASE_URL,
    DIRECT_URL: parsed.DIRECT_URL,
    DATABASE_URL_TEST: parsed.DATABASE_URL_TEST,
    CORS_ORIGINS: corsOrigins,
    PAYMENT_MODE: parsed.PAYMENT_MODE.toUpperCase(),
    ENABLE_PAYMENT_SIMULATOR: parsed.ENABLE_PAYMENT_SIMULATOR,
    SIMULATOR_API_KEY: parsed.SIMULATOR_API_KEY,
    CRON_SECRET: parsed.CRON_SECRET,
    JWT_SECRET: parsed.JWT_SECRET,
    ADMIN_SEED_EMAIL: parsed.ADMIN_SEED_EMAIL.toLowerCase(),
    ADMIN_SEED_PASSWORD: parsed.ADMIN_SEED_PASSWORD,
    SUPABASE_URL: parsed.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: parsed.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_STORAGE_BUCKET: parsed.SUPABASE_STORAGE_BUCKET,
  };
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
