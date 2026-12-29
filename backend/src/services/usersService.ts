import { query } from '../db/pool.js';
import { cacheDel } from '../cache/redis.js';

export interface ListUsersParams {
  search?: string;
  filter?: 'all' | 'premium' | 'free' | 'blocked';
  limit?: number;
  offset?: number;
}

export async function listUsers(params: ListUsersParams) {
  const limit = Math.min(Math.max(params.limit ?? 30, 1), 100);
  const offset = Math.max(params.offset ?? 0, 0);
  const conditions: string[] = ['TRUE'];
  const values: unknown[] = [];

  if (params.search && params.search.trim()) {
    values.push(`%${params.search.trim().toLowerCase()}%`);
    const idx = values.length;
    conditions.push(
      `(LOWER(COALESCE(u.username, '')) LIKE $${idx}
        OR LOWER(u.first_name || ' ' || u.last_name) LIKE $${idx}
        OR u.telegram_id::text LIKE $${idx})`
    );
  }

  if (params.filter === 'premium') {
    conditions.push(`u.is_premium = TRUE AND (u.premium_expires_at IS NULL OR u.premium_expires_at > NOW())`);
  } else if (params.filter === 'free') {
    conditions.push(`(u.is_premium = FALSE OR (u.premium_expires_at IS NOT NULL AND u.premium_expires_at <= NOW()))`);
  } else if (params.filter === 'blocked') {
    conditions.push(`u.is_blocked = TRUE`);
  }

  const whereSql = conditions.join(' AND ');
  const [rowsRes, countRes] = await Promise.all([
    query(
      `SELECT
         u.id::text,
         u.telegram_id::text,
         u.username,
         u.first_name,
         u.last_name,
         u.is_blocked,
         u.blocked_reason,
         u.is_premium,
         u.premium_expires_at,
         u.daily_limit,
         CASE WHEN u.daily_reset_date < CURRENT_DATE THEN 0 ELSE u.daily_used END AS daily_used,
         u.extra_credits,
         u.created_at,
         u.last_active_at,
         (SELECT COUNT(*)::int FROM movie_searches ms WHERE ms.user_id = u.id) AS total_searches
       FROM users u
       WHERE ${whereSql}
       ORDER BY u.last_active_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    ),
    query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM users u WHERE ${whereSql}`, values),
  ]);

  return {
    items: rowsRes.rows.map((r) => {
      const remainingDaily = Math.max(0, Number(r.daily_limit) - Number(r.daily_used));
      return {
        ...r,
        remaining_daily: remainingDaily,
        total_remaining: remainingDaily + Number(r.extra_credits),
      };
    }),
    total: Number(countRes.rows[0]?.total ?? 0),
    limit,
    offset,
  };
}

export async function addUserExtraCredits(userId: string, amount: number) {
  const safeAmount = Math.trunc(amount);
  if (safeAmount === 0 || Math.abs(safeAmount) > 1000) {
    throw new Error('Qo‘shimcha qidiruv miqdori 1 dan 1000 gacha bo‘lishi kerak.');
  }
  const res = await query(
    `UPDATE users
     SET extra_credits = GREATEST(0, extra_credits + $2)
     WHERE id = $1::bigint
     RETURNING id::text, telegram_id::text, username, extra_credits, daily_limit, daily_used`,
    [userId, safeAmount]
  );
  if (!res.rows[0]) throw new Error('Foydalanuvchi topilmadi');
  await cacheDel('stats:dashboard:daily');
  await cacheDel('stats:dashboard:monthly');
  return res.rows[0];
}

export async function setUserBlocked(userId: string, blocked: boolean, reason?: string) {
  const res = await query(
    `UPDATE users
     SET is_blocked = $2,
         blocked_reason = $3
     WHERE id = $1::bigint
     RETURNING id::text, telegram_id::text, username, is_blocked, blocked_reason`,
    [userId, blocked, blocked ? reason?.trim() || 'Admin tomonidan bloklangan' : null]
  );
  if (!res.rows[0]) throw new Error('Foydalanuvchi topilmadi');
  await cacheDel('stats:dashboard:daily');
  await cacheDel('stats:dashboard:weekly');
  await cacheDel('stats:dashboard:monthly');
  await cacheDel('stats:dashboard:all');
  return res.rows[0];
}

export async function getUserSearchHistory(userId: string, limit = 50) {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const res = await query(
    `SELECT id::text, search_type, query_summary, movie_title, movie_year, poster_url, confidence, status, ai_provider, ai_latency_ms, error_message, created_at
     FROM movie_searches
     WHERE user_id = $1::bigint
     ORDER BY created_at DESC
     LIMIT $2`,
    [userId, safeLimit]
  );
  return res.rows;
}

export async function getUserProfile(dbUserId: string) {
  const res = await query(
    `SELECT id::text, telegram_id::text, username, first_name, last_name, is_blocked, is_premium, premium_expires_at,
            daily_limit,
            CASE WHEN daily_reset_date < CURRENT_DATE THEN 0 ELSE daily_used END AS daily_used,
            extra_credits, created_at, last_active_at
     FROM users
     WHERE id = $1::bigint`,
    [dbUserId]
  );
  const row = res.rows[0];
  if (!row) return null;
  const remainingDaily = Math.max(0, Number(row.daily_limit) - Number(row.daily_used));
  return {
    ...row,
    remaining_daily: remainingDaily,
    total_remaining: remainingDaily + Number(row.extra_credits),
  };
}
