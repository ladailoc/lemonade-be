import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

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
