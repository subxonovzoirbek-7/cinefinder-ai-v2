import { query } from '../db/pool.js';
import { cacheDel, cacheGet, cacheSet } from '../cache/redis.js';
import { areAdsGloballyEnabled } from './settingsService.js';

export interface CreateAdInput {
  partnerName: string;
  partnerTelegramId?: string | null;
  partnerUsername?: string | null;
  contactInfo?: string | null;
  title: string;
  bodyText: string;
  mediaType?: 'none' | 'image' | 'video';
  mediaUrl?: string | null;
  targetUrl?: string | null;
  priceUzs?: number;
  startsAt?: string | null;
  endsAt?: string | null;
}

export async function expireOutdatedAds(): Promise<number> {
  const res = await query(
    `UPDATE ad_campaigns
     SET status = 'expired', updated_at = NOW()
     WHERE status = 'approved' AND ends_at IS NOT NULL AND ends_at <= NOW()`
  );
  const count = res.rowCount ?? 0;
  if (count > 0) {
    await cacheDel('ads:active_public');
  }
  return count;
}

export async function getPublicActiveAd() {
  // CRITICAL: Check global ON/OFF switch FIRST. If OFF -> NEVER show ads anywhere.
  const enabled = await areAdsGloballyEnabled();
  if (!enabled) {
    return null;
  }

  const cached = await cacheGet<Record<string, unknown> | { empty: true }>('ads:active_public');
  if (cached) {
    return 'empty' in cached ? null : cached;
  }

  await expireOutdatedAds();

  const res = await query(
    `SELECT id::text, title, body_text, media_type, media_url, target_url, partner_name, ends_at
     FROM ad_campaigns
     WHERE status = 'approved'
       AND (starts_at IS NULL OR starts_at <= NOW())
       AND (ends_at IS NULL OR ends_at > NOW())
     ORDER BY RANDOM()
     LIMIT 1`
  );
  const ad = res.rows[0] || null;
  if (ad) {
    await query(`UPDATE ad_campaigns SET impressions = impressions + 1 WHERE id = $1::bigint`, [ad.id]);
    await cacheSet('ads:active_public', ad, 15);
  } else {
    await cacheSet('ads:active_public', { empty: true }, 15);
  }
  return ad;
}

export async function recordAdClick(adId: string) {
  await query(`UPDATE ad_campaigns SET clicks = clicks + 1 WHERE id = $1::bigint`, [adId]);
}

export async function listAdCampaigns(status?: string) {
  await expireOutdatedAds();
  const values: unknown[] = [];
  let whereSql = 'TRUE';
  if (status && ['pending', 'approved', 'rejected', 'expired', 'paused'].includes(status)) {
    values.push(status);
    whereSql = `status = $1`;
  }
  const [rowsRes, revenueRes] = await Promise.all([
    query(
      `SELECT id::text, partner_name, partner_telegram_id::text, partner_username, contact_info,
              title, body_text, media_type, media_url, target_url, price_uzs, status,
              starts_at, ends_at, impressions::text, clicks::text, rejection_reason,
              reviewed_by::text, reviewed_at, created_at, updated_at
       FROM ad_campaigns
       WHERE ${whereSql}
       ORDER BY (status = 'pending') DESC, created_at DESC`,
      values
    ),
    query<{ total_revenue: string; active_count: string; pending_count: string }>(
      `SELECT
         COALESCE(SUM(price_uzs) FILTER (WHERE status IN ('approved', 'expired', 'paused')), 0)::text AS total_revenue,
         COUNT(*) FILTER (WHERE status = 'approved' AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW()))::text AS active_count,
         COUNT(*) FILTER (WHERE status = 'pending')::text AS pending_count
       FROM ad_campaigns`
    ),
  ]);

  return {
    items: rowsRes.rows.map((r) => ({
      ...r,
      impressions: Number(r.impressions),
      clicks: Number(r.clicks),
    })),
    summary: {
      totalRevenueUzs: Number(revenueRes.rows[0]?.total_revenue ?? 0),
      activeCount: Number(revenueRes.rows[0]?.active_count ?? 0),
      pendingCount: Number(revenueRes.rows[0]?.pending_count ?? 0),
    },
  };
}

export async function createAdCampaign(input: CreateAdInput) {
  const res = await query(
    `INSERT INTO ad_campaigns
       (partner_name, partner_telegram_id, partner_username, contact_info, title, body_text, media_type, media_url, target_url, price_uzs, status, starts_at, ends_at)
     VALUES
       ($1, $2::bigint, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', $11::timestamptz, $12::timestamptz)
     RETURNING *`,
    [
      input.partnerName.trim(),
      input.partnerTelegramId || null,
      input.partnerUsername?.replace(/^@/, '') || null,
      input.contactInfo?.trim() || null,
      input.title.trim(),
      input.bodyText.trim(),
      input.mediaType || 'none',
      input.mediaUrl?.trim() || null,
      input.targetUrl?.trim() || null,
      Math.max(0, Math.trunc(input.priceUzs ?? 0)),
      input.startsAt || null,
      input.endsAt || null,
    ]
  );
  await cacheDel('stats:dashboard:monthly');
  return res.rows[0];
}

export async function approveAdCampaign(
  adId: string,
  adminTelegramId: string,
  options: { priceUzs?: number; startsAt?: string | null; endsAt?: string | null }
) {
  const res = await query(
    `UPDATE ad_campaigns
     SET status = 'approved',
         price_uzs = COALESCE($2, price_uzs),
         starts_at = COALESCE($3::timestamptz, NOW()),
         ends_at = COALESCE($4::timestamptz, NOW() + INTERVAL '7 days'),
         reviewed_by = $5::bigint,
         reviewed_at = NOW(),
         rejection_reason = NULL,
         updated_at = NOW()
     WHERE id = $1::bigint
     RETURNING *`,
    [
      adId,
      options.priceUzs !== undefined ? Math.max(0, Math.trunc(options.priceUzs)) : null,
      options.startsAt || null,
      options.endsAt || null,
      adminTelegramId,
    ]
  );
  if (!res.rows[0]) throw new Error('Reklama buyurtmasi topilmadi');
  await cacheDel('ads:active_public');
  await cacheDel('stats:dashboard:monthly');
  return res.rows[0];
}

export async function rejectAdCampaign(adId: string, adminTelegramId: string, reason?: string) {
  const res = await query(
    `UPDATE ad_campaigns
     SET status = 'rejected',
         rejection_reason = $3,
         reviewed_by = $2::bigint,
         reviewed_at = NOW(),
         updated_at = NOW()
     WHERE id = $1::bigint
     RETURNING *`,
    [adId, adminTelegramId, reason?.trim() || 'Admin tomonidan rad etildi']
  );
  if (!res.rows[0]) throw new Error('Reklama buyurtmasi topilmadi');
  await cacheDel('ads:active_public');
  return res.rows[0];
}

export async function updateAdCampaign(
  adId: string,
  patch: { priceUzs?: number; startsAt?: string | null; endsAt?: string | null; status?: 'paused' | 'approved' }
) {
  const res = await query(
    `UPDATE ad_campaigns
     SET price_uzs = COALESCE($2, price_uzs),
         starts_at = COALESCE($3::timestamptz, starts_at),
         ends_at = COALESCE($4::timestamptz, ends_at),
         status = COALESCE($5, status),
         updated_at = NOW()
     WHERE id = $1::bigint
     RETURNING *`,
    [
      adId,
      patch.priceUzs !== undefined ? Math.max(0, Math.trunc(patch.priceUzs)) : null,
      patch.startsAt ?? null,
      patch.endsAt ?? null,
      patch.status ?? null,
    ]
  );
  if (!res.rows[0]) throw new Error('Reklama topilmadi');
  await cacheDel('ads:active_public');
  return res.rows[0];
}
