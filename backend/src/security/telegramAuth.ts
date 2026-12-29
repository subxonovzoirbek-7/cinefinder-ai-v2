import crypto from 'node:crypto';
import { adminTelegramId, env, isProduction } from '../config/env.js';

export interface VerifiedTelegramUser {
  id: string;
  username?: string;
  first_name: string;
  last_name?: string;
  language_code?: string;
  is_premium?: boolean;
}

export interface InitDataVerificationResult {
  valid: boolean;
  user?: VerifiedTelegramUser;
  authDate?: number;
  isAdmin: boolean;
  error?: string;
  reason?: 'missing' | 'invalid_format' | 'missing_hash' | 'invalid_signature' | 'expired' | 'missing_user' | 'bot_token_missing';
}

/**
 * Verifies Telegram Mini App `initData` using official HMAC-SHA256 algorithm:
 * secret_key = HMAC_SHA256(key="WebAppData", message=bot_token)
 * calculated_hash = HMAC_SHA256(key=secret_key, message=data_check_string)
 */
export function verifyTelegramInitData(
  initDataRaw: string | undefined,
  options?: {
    botToken?: string;
    maxAgeSeconds?: number;
    expectedAdminId?: string | null;
  }
): InitDataVerificationResult {
  if (!initDataRaw || !initDataRaw.trim()) {
    return { valid: false, isAdmin: false, error: 'Telegram initData yuborilmadi', reason: 'missing' };
  }

  const botToken = options?.botToken ?? env.TELEGRAM_BOT_TOKEN;
  const maxAge = options?.maxAgeSeconds ?? env.TELEGRAM_INIT_DATA_MAX_AGE_SECONDS;
  const expectedAdminId = options?.expectedAdminId !== undefined ? options.expectedAdminId : adminTelegramId;

  if (!botToken || botToken.trim().length < 10) {
    return {
      valid: false,
      isAdmin: false,
      error: 'Serverda TELEGRAM_BOT_TOKEN sozlanmagan',
      reason: 'bot_token_missing',
    };
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initDataRaw);
  } catch {
    return { valid: false, isAdmin: false, error: 'initData formati noto‘g‘ri', reason: 'invalid_format' };
  }

  const receivedHash = params.get('hash');
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) {
    return { valid: false, isAdmin: false, error: 'initData imzosi (hash) mavjud emas', reason: 'missing_hash' };
  }

  const entries: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      entries.push(`${key}=${value}`);
    }
  });
  entries.sort((a, b) => a.localeCompare(b));
  const dataCheckString = entries.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const receivedBuf = Buffer.from(receivedHash.toLowerCase(), 'hex');
  const calculatedBuf = Buffer.from(calculatedHash.toLowerCase(), 'hex');

  if (receivedBuf.length !== calculatedBuf.length || !crypto.timingSafeEqual(receivedBuf, calculatedBuf)) {
    return { valid: false, isAdmin: false, error: 'Telegram imzosi tasdiqlanmadi', reason: 'invalid_signature' };
  }

  const authDateRaw = params.get('auth_date');
  const authDate = authDateRaw ? Number(authDateRaw) : 0;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > maxAge) {
    return { valid: false, isAdmin: false, error: 'Sessiya muddati tugagan. Mini Appni qayta oching.', reason: 'expired' };
  }

  const userRaw = params.get('user');
  if (!userRaw) {
    return { valid: false, isAdmin: false, error: 'Foydalanuvchi ma’lumoti topilmadi', reason: 'missing_user' };
  }

  let parsedUser: Record<string, unknown>;
  try {
    parsedUser = JSON.parse(userRaw) as Record<string, unknown>;
  } catch {
    return { valid: false, isAdmin: false, error: 'Foydalanuvchi JSON formati noto‘g‘ri', reason: 'invalid_format' };
  }

  if (parsedUser.id === undefined || parsedUser.id === null) {
    return { valid: false, isAdmin: false, error: 'Telegram ID mavjud emas', reason: 'missing_user' };
  }

  const userIdStr = String(parsedUser.id);
  const user: VerifiedTelegramUser = {
    id: userIdStr,
    username: typeof parsedUser.username === 'string' ? parsedUser.username : undefined,
    first_name: typeof parsedUser.first_name === 'string' ? parsedUser.first_name : '',
    last_name: typeof parsedUser.last_name === 'string' ? parsedUser.last_name : undefined,
    language_code: typeof parsedUser.language_code === 'string' ? parsedUser.language_code : 'uz',
    is_premium: Boolean(parsedUser.is_premium),
  };

  // Strict admin check: NEVER grant automatically; only exact match against server-configured ADMIN_TELEGRAM_ID
  const isAdmin = Boolean(expectedAdminId && userIdStr === expectedAdminId);

  return { valid: true, user, authDate, isAdmin };
}

/**
 * Helper used ONLY in automated tests and local staging scripts to generate valid signed initData.
 * Production code never calls this for bypassing auth.
 */
export function signTelegramInitDataForTest(user: VerifiedTelegramUser, botToken: string, authDate = Math.floor(Date.now() / 1000)): string {
  if (isProduction) {
    throw new Error('Test imzolash funksiyasi production muhitida taqiqlangan.');
  }
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(user));

  const entries: string[] = [];
  params.forEach((value, key) => entries.push(`${key}=${value}`));
  entries.sort((a, b) => a.localeCompare(b));
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(entries.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}
