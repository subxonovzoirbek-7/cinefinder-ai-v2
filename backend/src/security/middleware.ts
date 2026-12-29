import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { query } from '../db/pool.js';
import { redis } from '../cache/redis.js';
import { verifyTelegramInitData, type VerifiedTelegramUser } from './telegramAuth.js';

export interface AuthContext {
  telegramUser: VerifiedTelegramUser;
  dbUserId: string;
  isAdmin: boolean;
  isBlocked: boolean;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      auth?: AuthContext;
    }
  }
}

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const id = req.header('x-request-id') || crypto.randomUUID();
  req.requestId = id;
  res.setHeader('x-request-id', id);
  next();
}

function extractInitData(req: Request): string | undefined {
  const headerVal = req.header('x-telegram-init-data');
  if (headerVal) return headerVal;
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('tma ')) {
    return authHeader.slice(4).trim();
  }
  return undefined;
}

async function upsertAndLoadUser(tg: VerifiedTelegramUser) {
  const res = await query<{ id: string; is_blocked: boolean }>(
    `INSERT INTO users (telegram_id, username, first_name, last_name, language_code, daily_limit, last_active_at)
     VALUES ($1::bigint, $2, $3, $4, $5,
       COALESCE((SELECT (value_json)::int FROM global_settings WHERE key = 'free_daily_limit'), 5),
       NOW()
     )
     ON CONFLICT (telegram_id) DO UPDATE SET
       username = EXCLUDED.username,
       first_name = EXCLUDED.first_name,
       last_name = EXCLUDED.last_name,
       language_code = EXCLUDED.language_code,
       last_active_at = NOW(),
       daily_used = CASE WHEN users.daily_reset_date < CURRENT_DATE THEN 0 ELSE users.daily_used END,
       daily_reset_date = CASE WHEN users.daily_reset_date < CURRENT_DATE THEN CURRENT_DATE ELSE users.daily_reset_date END,
       is_premium = CASE
         WHEN users.is_premium = TRUE AND users.premium_expires_at IS NOT NULL AND users.premium_expires_at < NOW() THEN FALSE
         ELSE users.is_premium
       END,
       daily_limit = CASE
         WHEN users.is_premium = TRUE AND users.premium_expires_at IS NOT NULL AND users.premium_expires_at < NOW()
           THEN COALESCE((SELECT (value_json)::int FROM global_settings WHERE key = 'free_daily_limit'), 5)
         ELSE users.daily_limit
       END
     RETURNING id::text, is_blocked`,
    [tg.id, tg.username ?? null, tg.first_name, tg.last_name ?? '', tg.language_code ?? 'uz']
  );
  return res.rows[0];
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const raw = extractInitData(req);
    const verified = verifyTelegramInitData(raw);
    if (!verified.valid || !verified.user) {
      res.status(401).json({
        error: verified.error || 'Avtorizatsiya talab qilinadi',
        code: verified.reason || 'unauthorized',
      });
      return;
    }

    const dbUser = await upsertAndLoadUser(verified.user);
    req.auth = {
      telegramUser: verified.user,
      dbUserId: dbUser.id,
      isAdmin: verified.isAdmin,
      isBlocked: dbUser.is_blocked,
    };

    if (dbUser.is_blocked && !verified.isAdmin) {
      res.status(403).json({
        error: 'Sizning akkauntingiz bloklangan. Savollar uchun @zoirbek7 ga murojaat qiling.',
        code: 'user_blocked',
      });
      return;
    }

    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  await requireAuth(req, res, () => {
    if (!req.auth?.isAdmin) {
      res.status(403).json({
        error: 'Bu bo‘limga kirish faqat loyiha egasi uchun ruxsat etilgan.',
        code: 'forbidden_admin_only',
      });
      return;
    }
    next();
  });
}

// Memory fallback rate-limiter map (used only if Redis is momentarily unavailable)
const memoryHits = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(options: { windowSeconds: number; maxRequests: number; keyPrefix: string }) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const identity = req.auth?.telegramUser.id || req.ip || 'unknown';
    const key = `rl:${options.keyPrefix}:${identity}`;
    try {
      let currentCount = 1;
      if (redis.status === 'ready') {
        const tx = redis.multi();
        tx.incr(key);
        tx.ttl(key);
        const results = await tx.exec();
        currentCount = Number(results?.[0]?.[1] ?? 1);
        const ttl = Number(results?.[1]?.[1] ?? -1);
        if (ttl === -1) {
          await redis.expire(key, options.windowSeconds);
        }
      } else {
        const now = Date.now();
        const existing = memoryHits.get(key);
        if (!existing || existing.resetAt <= now) {
          memoryHits.set(key, { count: 1, resetAt: now + options.windowSeconds * 1000 });
          currentCount = 1;
        } else {
          existing.count += 1;
          currentCount = existing.count;
        }
      }

      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - currentCount)));

      if (currentCount > options.maxRequests) {
        res.status(429).json({
          error: 'Juda ko‘p so‘rov yuborildi. Biroz kutib, qayta urinib ko‘ring.',
          code: 'rate_limited',
        });
        return;
      }
      next();
    } catch {
      next();
    }
  };
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const message = err instanceof Error ? err.message : 'Server ichki xatoligi';
  console.error(`[API Error] requestId=${req.requestId} ${req.method} ${req.originalUrl}:`, message);
  if (res.headersSent) return;
  res.status(500).json({
    error: 'Kutilmagan server xatoligi yuz berdi.',
    requestId: req.requestId,
  });
}
