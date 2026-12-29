import { Router } from 'express';
import { z } from 'zod';
import { createRateLimiter, requireAdmin } from '../security/middleware.js';
import { getRecentAuditLogs, logAdminAction } from '../security/audit.js';
import { getDashboardStats, type StatsPeriod } from '../services/statsService.js';
import {
  addUserExtraCredits,
  getUserSearchHistory,
  listUsers,
  setUserBlocked,
} from '../services/usersService.js';
import { getMoviesAnalytics } from '../services/moviesService.js';
import {
  approvePayment,
  getPaymentProviderStatus,
  getPricingPlans,
  grantPremiumToUser,
  listPayments,
  rejectPayment,
  revokePremiumFromUser,
} from '../services/paymentsService.js';
import {
  approveAdCampaign,
  createAdCampaign,
  listAdCampaigns,
  rejectAdCampaign,
  updateAdCampaign,
} from '../services/adsService.js';
import { closeTicket, getTicketWithMessages, listTickets, replyToTicket } from '../services/ticketsService.js';
import {
  cancelBroadcast,
  countBroadcastTargets,
  createAndQueueBroadcast,
  listBroadcasts,
  type BroadcastSegment,
} from '../services/broadcastService.js';
import { getGlobalSettings, setGlobalSetting } from '../services/settingsService.js';
import { getAiMonitoringOverview, runGeminiHealthCheck } from '../services/aiService.js';
import { getSystemHealthSnapshot } from '../services/systemMonitor.js';
import { getBotIdentity } from '../services/telegramBotService.js';
import { cleanupExpiredTempMedia } from '../services/mediaService.js';

export const adminRouter = Router();

// CRITICAL SECURITY: Every single admin endpoint requires valid HMAC-verified Telegram initData
// AND exact match against server-configured ADMIN_TELEGRAM_ID.
adminRouter.use(requireAdmin);
adminRouter.use(createRateLimiter({ windowSeconds: 60, maxRequests: 120, keyPrefix: 'admin_api' }));

const numericId = (val: unknown): string | null => {
  const s = String(val ?? '');
  return /^\d+$/.test(s) ? s : null;
};

/* ---------------- 1. BOSH SAHIFA — STATISTIKA ---------------- */
adminRouter.get('/dashboard', async (req, res, next) => {
  try {
    const rawPeriod = String(req.query.period || 'monthly');
    const period: StatsPeriod = ['daily', 'weekly', 'monthly', 'all'].includes(rawPeriod)
      ? (rawPeriod as StatsPeriod)
      : 'monthly';
    const [stats, settings] = await Promise.all([getDashboardStats(period), getGlobalSettings()]);
    res.json({ ...stats, adsEnabled: settings.ads_enabled, maintenanceMode: settings.maintenance_mode });
  } catch (err) {
    next(err);
  }
});

/* ---------------- 2. FOYDALANUVCHILAR ---------------- */
adminRouter.get('/users', async (req, res, next) => {
  try {
    const filterRaw = String(req.query.filter || 'all');
    const filter = ['all', 'premium', 'free', 'blocked'].includes(filterRaw)
      ? (filterRaw as 'all' | 'premium' | 'free' | 'blocked')
      : 'all';
    const data = await listUsers({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      filter,
      limit: Number(req.query.limit || 30),
      offset: Number(req.query.offset || 0),
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/users/:id/history', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Noto‘g‘ri foydalanuvchi ID' });
      return;
    }
    const items = await getUserSearchHistory(id, 50);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/users/:id/credits', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    const parsed = z.object({ amount: z.number().int().min(-500).max(1000) }).safeParse(req.body);
    if (!id || !parsed.success || parsed.data.amount === 0) {
      res.status(400).json({ error: 'Miqdor noto‘g‘ri kiritilgan' });
      return;
    }
    const updated = await addUserExtraCredits(id, parsed.data.amount);
    await logAdminAction(req, 'user.add_credits', 'user', id, { amount: parsed.data.amount });
    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/users/:id/block', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    const parsed = z.object({ blocked: z.boolean(), reason: z.string().max(300).optional() }).safeParse(req.body);
    if (!id || !parsed.success) {
      res.status(400).json({ error: 'Bloklash ma’lumoti noto‘g‘ri' });
      return;
    }
    const updated = await setUserBlocked(id, parsed.data.blocked, parsed.data.reason);
    await logAdminAction(req, parsed.data.blocked ? 'user.block' : 'user.unblock', 'user', id, {
      reason: parsed.data.reason ?? null,
    });
    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/users/:id/premium', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    const parsed = z
      .object({ action: z.enum(['grant', 'revoke']), days: z.number().int().min(1).max(365).optional() })
      .safeParse(req.body);
    if (!id || !parsed.success) {
      res.status(400).json({ error: 'Premium ma’lumoti noto‘g‘ri' });
      return;
    }
    const updated =
      parsed.data.action === 'grant'
        ? await grantPremiumToUser(id, parsed.data.days ?? 30)
        : await revokePremiumFromUser(id);
    await logAdminAction(req, `user.premium_${parsed.data.action}`, 'user', id, { days: parsed.data.days ?? 30 });
    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

/* ---------------- 3. KINO QIDIRUVLARI ---------------- */
adminRouter.get('/movies', async (req, res, next) => {
  try {
    const typeRaw = String(req.query.searchType || 'all');
    const statusRaw = String(req.query.status || 'all');
    const daysRaw = Number(req.query.days || 0);
    const data = await getMoviesAnalytics({
      searchType: ['all', 'image', 'video', 'text'].includes(typeRaw)
        ? (typeRaw as 'all' | 'image' | 'video' | 'text')
        : 'all',
      status: ['all', 'found', 'not_found', 'failed'].includes(statusRaw)
        ? (statusRaw as 'all' | 'found' | 'not_found' | 'failed')
        : 'all',
      days: Number.isFinite(daysRaw) && daysRaw > 0 ? daysRaw : undefined,
      limit: Number(req.query.limit || 30),
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

/* ---------------- 4. PREMIUM VA TO'LOVLAR ---------------- */
adminRouter.get('/payments', async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const [payments, plans, provider] = await Promise.all([
      listPayments(status),
      getPricingPlans(),
      Promise.resolve(getPaymentProviderStatus()),
    ]);
    res.json({ items: payments, plans, provider });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/payments/:id/approve', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Noto‘g‘ri to‘lov ID' });
      return;
    }
    const result = await approvePayment(id, req.auth!.telegramUser.id);
    await logAdminAction(req, 'payment.approve', 'payment', id, {
      userId: result.user_id,
      planCode: result.plan_code,
      amountUzs: result.amount_uzs,
    });
    res.json({ ok: true, payment: result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Tasdiqlab bo‘lmadi' });
  }
});

adminRouter.post('/payments/:id/reject', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    const parsed = z.object({ reason: z.string().max(300).optional() }).safeParse(req.body);
    if (!id) {
      res.status(400).json({ error: 'Noto‘g‘ri to‘lov ID' });
      return;
    }
    const result = await rejectPayment(id, req.auth!.telegramUser.id, parsed.success ? parsed.data.reason : undefined);
    await logAdminAction(req, 'payment.reject', 'payment', id, { reason: parsed.success ? parsed.data.reason : null });
    res.json({ ok: true, payment: result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Rad etib bo‘lmadi' });
  }
});

/* ---------------- 5. KELGAN MUROJAATLAR ---------------- */
adminRouter.get('/tickets', async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const items = await listTickets(status);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/tickets/:id', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Noto‘g‘ri murojaat ID' });
      return;
    }
    const data = await getTicketWithMessages(id, true);
    if (!data) {
      res.status(404).json({ error: 'Murojaat topilmadi' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/tickets/:id/reply', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    const parsed = z.object({ messageText: z.string().min(1).max(2000) }).safeParse(req.body);
    if (!id || !parsed.success) {
      res.status(400).json({ error: 'Javob matni bo‘sh bo‘lishi mumkin emas' });
      return;
    }
    const result = await replyToTicket(id, req.auth!.telegramUser.id, parsed.data.messageText);
    await logAdminAction(req, 'ticket.reply', 'ticket', id, { delivered: result.telegramDelivery.ok });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/tickets/:id/close', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Noto‘g‘ri murojaat ID' });
      return;
    }
    const ticket = await closeTicket(id);
    await logAdminAction(req, 'ticket.close', 'ticket', id);
    res.json({ ticket });
  } catch (err) {
    next(err);
  }
});

/* ---------------- 6. XABARNOMALAR (BROADCAST) ---------------- */
adminRouter.get('/broadcasts', async (_req, res, next) => {
  try {
    const [items, allCount, premiumCount, freeCount] = await Promise.all([
      listBroadcasts(30),
      countBroadcastTargets('all'),
      countBroadcastTargets('premium'),
      countBroadcastTargets('free'),
    ]);
    res.json({
      items,
      audienceCounts: { all: allCount, premium: premiumCount, free: freeCount },
    });
  } catch (err) {
    next(err);
  }
});

const broadcastSchema = z.object({
  targetSegment: z.enum(['all', 'premium', 'free']),
  messageText: z.string().min(1).max(4000),
  mediaType: z.enum(['none', 'image', 'video']).default('none'),
  mediaUrl: z.string().url().optional().or(z.literal('')),
  buttons: z
    .array(
      z.object({
        text: z.string().min(1).max(64),
        url: z.string().url(),
      })
    )
    .max(5)
    .optional(),
});

adminRouter.post('/broadcasts/preview', async (req, res, next) => {
  try {
    const rawSeg = String(req.body?.targetSegment || 'all');
    const seg: BroadcastSegment = ['all', 'premium', 'free'].includes(rawSeg) ? (rawSeg as BroadcastSegment) : 'all';
    const count = await countBroadcastTargets(seg);
    res.json({ targetSegment: seg, recipientCount: count });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/broadcasts', async (req, res, next) => {
  try {
    const parsed = broadcastSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Xabarnoma ma’lumotlari noto‘g‘ri', details: parsed.error.flatten() });
      return;
    }
    const created = await createAndQueueBroadcast({
      adminTelegramId: req.auth!.telegramUser.id,
      targetSegment: parsed.data.targetSegment,
      messageText: parsed.data.messageText,
      mediaType: parsed.data.mediaType,
      mediaUrl: parsed.data.mediaUrl || null,
      buttons: parsed.data.buttons ?? [],
    });
    await logAdminAction(req, 'broadcast.create', 'broadcast', created?.id ?? null, {
      segment: parsed.data.targetSegment,
      totalTargets: created?.total_targets ?? 0,
    });
    res.status(201).json({ broadcast: created });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/broadcasts/:id/cancel', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Noto‘g‘ri xabarnoma ID' });
      return;
    }
    const cancelled = await cancelBroadcast(id);
    await logAdminAction(req, 'broadcast.cancel', 'broadcast', id);
    res.json({ broadcast: cancelled });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Bekor qilib bo‘lmadi' });
  }
});

/* ---------------- 7. REKLAMA BOSHQARUVI ---------------- */
adminRouter.get('/ads', async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const [data, settings] = await Promise.all([listAdCampaigns(status), getGlobalSettings()]);
    res.json({ ...data, adsEnabled: settings.ads_enabled });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/ads/toggle', async (req, res, next) => {
  try {
    const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'enabled qiymati boolean bo‘lishi kerak' });
      return;
    }
    const updated = await setGlobalSetting('ads_enabled', parsed.data.enabled, req.auth!.telegramUser.id);
    await logAdminAction(req, parsed.data.enabled ? 'ads.global_on' : 'ads.global_off', 'global_settings', 'ads_enabled');
    res.json({ adsEnabled: updated.ads_enabled, settings: updated });
  } catch (err) {
    next(err);
  }
});

const createAdminAdSchema = z.object({
  partnerName: z.string().min(2).max(160),
  partnerUsername: z.string().max(64).optional(),
  contactInfo: z.string().max(160).optional(),
  title: z.string().min(2).max(180),
  bodyText: z.string().min(3).max(2000),
  mediaType: z.enum(['none', 'image', 'video']).default('none'),
  mediaUrl: z.string().url().optional().or(z.literal('')),
  targetUrl: z.string().url().optional().or(z.literal('')),
  priceUzs: z.number().int().min(0).default(0),
  startsAt: z.string().optional().nullable(),
  endsAt: z.string().optional().nullable(),
});

adminRouter.post('/ads', async (req, res, next) => {
  try {
    const parsed = createAdminAdSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Reklama ma’lumotlari noto‘g‘ri' });
      return;
    }
    const ad = await createAdCampaign({
      ...parsed.data,
      mediaUrl: parsed.data.mediaUrl || null,
      targetUrl: parsed.data.targetUrl || null,
    });
    await logAdminAction(req, 'ads.create', 'ad_campaign', ad.id);
    res.status(201).json({ ad });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/ads/:id/approve', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    const parsed = z
      .object({
        priceUzs: z.number().int().min(0).optional(),
        startsAt: z.string().nullable().optional(),
        endsAt: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!id || !parsed.success) {
      res.status(400).json({ error: 'Tasdiqlash ma’lumoti noto‘g‘ri' });
      return;
    }
    const ad = await approveAdCampaign(id, req.auth!.telegramUser.id, parsed.data);
    await logAdminAction(req, 'ads.approve', 'ad_campaign', id, parsed.data);
    res.json({ ad });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Tasdiqlab bo‘lmadi' });
  }
});

adminRouter.post('/ads/:id/reject', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    const parsed = z.object({ reason: z.string().max(300).optional() }).safeParse(req.body);
    if (!id) {
      res.status(400).json({ error: 'Noto‘g‘ri reklama ID' });
      return;
    }
    const ad = await rejectAdCampaign(id, req.auth!.telegramUser.id, parsed.success ? parsed.data.reason : undefined);
    await logAdminAction(req, 'ads.reject', 'ad_campaign', id);
    res.json({ ad });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Rad etib bo‘lmadi' });
  }
});

adminRouter.patch('/ads/:id', async (req, res, next) => {
  try {
    const id = numericId(req.params.id);
    const parsed = z
      .object({
        priceUzs: z.number().int().min(0).optional(),
        startsAt: z.string().nullable().optional(),
        endsAt: z.string().nullable().optional(),
        status: z.enum(['paused', 'approved']).optional(),
      })
      .safeParse(req.body);
    if (!id || !parsed.success) {
      res.status(400).json({ error: 'Yangilash ma’lumoti noto‘g‘ri' });
      return;
    }
    const ad = await updateAdCampaign(id, parsed.data);
    await logAdminAction(req, 'ads.update', 'ad_campaign', id, parsed.data);
    res.json({ ad });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Yangilab bo‘lmadi' });
  }
});

/* ---------------- 8. SOZLAMALAR, AI VA SERVER MONITORING ---------------- */
adminRouter.get('/settings', async (_req, res, next) => {
  try {
    const [settings, ai, system, auditLogs, bot] = await Promise.all([
      getGlobalSettings(),
      getAiMonitoringOverview(),
      getSystemHealthSnapshot(),
      getRecentAuditLogs(40),
      getBotIdentity(),
    ]);
    res.json({ settings, ai, system, auditLogs, bot });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/settings', async (req, res, next) => {
  try {
    const parsed = z
      .object({
        ads_enabled: z.boolean().optional(),
        maintenance_mode: z.boolean().optional(),
        free_daily_limit: z.number().int().min(1).max(100).optional(),
        premium_daily_limit: z.number().int().min(5).max(500).optional(),
        ai_daily_warn_threshold: z.number().min(0.1).max(1).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Sozlamalar qiymati noto‘g‘ri' });
      return;
    }
    let settings = await getGlobalSettings();
    for (const [k, v] of Object.entries(parsed.data)) {
      if (v !== undefined) {
        settings = await setGlobalSetting(k as keyof Omit<typeof settings, 'updated_at'>, v, req.auth!.telegramUser.id);
        await logAdminAction(req, 'settings.update', 'global_settings', k, { value: v });
      }
    }
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/ai/healthcheck', async (req, res, next) => {
  try {
    const result = await runGeminiHealthCheck();
    await logAdminAction(req, 'ai.healthcheck', 'ai_provider', 'gemini', { ok: result.ok, status: result.status });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/maintenance/cleanup-media', async (req, res, next) => {
  try {
    const result = await cleanupExpiredTempMedia();
    await logAdminAction(req, 'maintenance.cleanup_media', 'media', null, result);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
