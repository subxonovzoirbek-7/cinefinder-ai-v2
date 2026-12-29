import { query } from '../db/pool.js';
import { cacheDel, cacheGet, cacheSet, redis } from '../cache/redis.js';

export interface GlobalSettings {
  ads_enabled: boolean;
  maintenance_mode: boolean;
  free_daily_limit: number;
  premium_daily_limit: number;
  ai_daily_warn_threshold: number;
  updated_at?: string;
}

const CACHE_KEY = 'settings:global';

const DEFAULTS: GlobalSettings = {
  ads_enabled: false,
  maintenance_mode: false,
  free_daily_limit: 5,
  premium_daily_limit: 55,
  ai_daily_warn_threshold: 0.8,
};

export async function getGlobalSettings(): Promise<GlobalSettings> {
  const cached = await cacheGet<GlobalSettings>(CACHE_KEY);
  if (cached) return cached;

  const res = await query<{ key: string; value_json: unknown; updated_at: string }>(
    `SELECT key, value_json, updated_at FROM global_settings`
  );
  const out: GlobalSettings = { ...DEFAULTS };
  let latestUpdate: string | undefined;
  for (const row of res.rows) {
    if (row.key === 'ads_enabled') out.ads_enabled = Boolean(row.value_json);
    if (row.key === 'maintenance_mode') out.maintenance_mode = Boolean(row.value_json);
    if (row.key === 'free_daily_limit') out.free_daily_limit = Number(row.value_json) || 5;
    if (row.key === 'premium_daily_limit') out.premium_daily_limit = Number(row.value_json) || 55;
    if (row.key === 'ai_daily_warn_threshold') out.ai_daily_warn_threshold = Number(row.value_json) || 0.8;
    if (!latestUpdate || row.updated_at > latestUpdate) latestUpdate = row.updated_at;
  }
  out.updated_at = latestUpdate;
  await cacheSet(CACHE_KEY, out, 30);
  return out;
}

export async function setGlobalSetting(
  key: keyof Omit<GlobalSettings, 'updated_at'>,
  value: boolean | number,
  adminTelegramId: string
): Promise<GlobalSettings> {
  await query(
    `INSERT INTO global_settings (key, value_json, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3::bigint, NOW())
     ON CONFLICT (key) DO UPDATE SET
       value_json = EXCLUDED.value_json,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()`,
    [key, JSON.stringify(value), adminTelegramId]
  );

  // Immediately invalidate cache and publish real-time update to bot/workers
  await cacheDel(CACHE_KEY);
  await cacheDel('ads:active_public');
  try {
    if (redis.status === 'ready') {
      await redis.publish('cinefinder:settings_changed', JSON.stringify({ key, value, ts: Date.now() }));
    }
  } catch {
    // Non-fatal
  }

  return getGlobalSettings();
}

export async function areAdsGloballyEnabled(): Promise<boolean> {
  const settings = await getGlobalSettings();
  return settings.ads_enabled === true;
}
