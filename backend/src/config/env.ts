import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const DEV_DEFAULT_JWT_SECRET = 'super_secret_jwt_key_travel_companion_dev_2026';

export const envSchema = z
  .object({
    PORT: z.string().default('5000').transform((val) => parseInt(val, 10)),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    DATABASE_URL: z.string().default('file:./dev.db'),
    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters').default(DEV_DEFAULT_JWT_SECRET),
    JWT_EXPIRES_IN: z.string().default('7d'),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    OPENAI_API_KEY: z.string().optional().default(''),
    AMADEUS_CLIENT_ID: z.string().optional().default(''),
    AMADEUS_CLIENT_SECRET: z.string().optional().default(''),
    AMADEUS_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
    AMADEUS_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(12000),
    AMADEUS_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
    AMADEUS_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(50).max(10000).default(300),
    EXTERNAL_API_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(5000),
    DUFFEL_ACCESS_TOKEN: z.string().optional().default(''),
    STRIPE_SECRET_KEY: z.string().optional().default(''),
    RAZORPAY_KEY_ID: z.string().optional().default(''),
    RAZORPAY_KEY_SECRET: z.string().optional().default('')
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.JWT_SECRET || data.JWT_SECRET === DEV_DEFAULT_JWT_SECRET || data.JWT_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message: 'In production, JWT_SECRET must be explicitly set to a strong secret (>= 32 characters) and cannot use the dev default.'
        });
      }

      const isPostgres =
        data.DATABASE_URL.startsWith('postgres://') || data.DATABASE_URL.startsWith('postgresql://');
      if (!isPostgres) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'In production, DATABASE_URL must be a valid PostgreSQL connection string (postgres:// or postgresql://).'
        });
      }

      if (!data.CORS_ORIGIN || data.CORS_ORIGIN.trim() === '*') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGIN'],
          message: 'In production, CORS_ORIGIN must be explicitly configured and cannot be "*".'
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(rawEnv: NodeJS.ProcessEnv): EnvConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    throw new Error(`Invalid environment variables: ${JSON.stringify(parsed.error.format())}`);
  }
  return parsed.data;
}

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables:', parsedEnv.error.format());
  process.exit(1);
}

export const env: EnvConfig = parsedEnv.data;
