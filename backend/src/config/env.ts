import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1).default('postgresql://cinefinder:cinefinder_secret@127.0.0.1:5432/cinefinder_ai'),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
  CORS_ORIGIN: z.string().default('*'),
  ADMIN_TELEGRAM_ID: z.string().regex(/^\d+$/, 'ADMIN_TELEGRAM_ID raqam bo‘lishi kerak').optional().or(z.literal('')),
  ADMIN_TELEGRAM_USERNAME: z.string().default('zoirbek7'),
  TELEGRAM_BOT_TOKEN: z.string().optional().or(z.literal('')),
  TELEGRAM_BOT_USERNAME: z.string().default('CineFinderAIBot'),
  TELEGRAM_INIT_DATA_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(86400),
  // Strictly server-side dev/test bypass disabled unless explicitly enabled outside production
  ALLOW_TEST_AUTH_SIGNATURE: z.enum(['true', 'false']).default('false'),
  GEMINI_API_KEY: z.string().optional().or(z.literal('')),
  GEMINI_MODEL: z.string().default('gemini-3.6-flash'),
  GEMINI_FALLBACK_MODELS: z.string().default('gemini-3.8-flash,gemini-3.5-flash-lite,gemini-2.5-flash-lite'),
  GEMINI_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(2),
  GEMINI_DAILY_QUOTA_LIMIT: z.coerce.number().int().positive().default(1500),
  // Optional fallback provider ONLY enabled when explicitly configured with real endpoint & key
  FALLBACK_AI_NAME: z.string().optional().or(z.literal('')),
  FALLBACK_AI_API_KEY: z.string().optional().or(z.literal('')),
  FALLBACK_AI_BASE_URL: z.string().optional().or(z.literal('')),
  FALLBACK_AI_MODEL: z.string().optional().or(z.literal('')),
  FALLBACK_AI_SUPPORTS_IMAGE: z.enum(['true', 'false']).default('false'),
  FALLBACK_AI_SUPPORTS_VIDEO: z.enum(['true', 'false']).default('false'),
  TMDB_API_KEY: z.string().optional().or(z.literal('')),
  PAYMENT_PROVIDER_NAME: z.string().optional().or(z.literal('')),
  UPLOAD_DIR: z.string().default('/tmp/cinefinder_uploads'),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(25),
  MEDIA_TTL_MINUTES: z.coerce.number().int().positive().default(30),
  PUBLIC_APP_URL: z.string().default(''),
  BROADCAST_RATE_PER_SECOND: z.coerce.number().int().positive().max(30).default(20),
});

export type AppEnv = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Muhit o‘zgaruvchilari noto‘g‘ri sozlangan:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env: AppEnv = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
export const adminTelegramId = env.ADMIN_TELEGRAM_ID ? env.ADMIN_TELEGRAM_ID.trim() : null;
export const botTokenConfigured = Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.trim().length > 10);
export const geminiConfigured = Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 10);
export const geminiFallbackModels: string[] = Array.from(
  new Set(
    env.GEMINI_FALLBACK_MODELS.split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== env.GEMINI_MODEL.trim())
  )
);
export const tmdbConfigured = Boolean(env.TMDB_API_KEY && env.TMDB_API_KEY.trim().length > 10);
export const fallbackAiConfigured = Boolean(
  env.FALLBACK_AI_API_KEY && env.FALLBACK_AI_BASE_URL && env.FALLBACK_AI_MODEL
);
