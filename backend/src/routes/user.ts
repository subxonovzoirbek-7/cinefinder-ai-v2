import { Router } from 'express';
import { z } from 'zod';
import { createRateLimiter, requireAuth } from '../security/middleware.js';
import { getUserProfile, getUserSearchHistory } from '../services/usersService.js';
import { getPublicActiveAd, recordAdClick, createAdCampaign } from '../services/adsService.js';
import { createPaymentRequest, getPricingPlans } from '../services/paymentsService.js';
import { createSupportTicket } from '../services/ticketsService.js';
import { performUserMovieSearch } from '../services/aiService.js';
import { getGlobalSettings } from '../services/settingsService.js';
import { env } from '../config/env.js';

export const userRouter = Router();

userRouter.use(requireAuth);
userRouter.use(createRateLimiter({ windowSeconds: 60, maxRequests: 60, keyPrefix: 'user_api' }));

userRouter.get('/profile', async (req, res, next) => {
  try {
    const [profile, settings] = await Promise.all([
      getUserProfile(req.auth!.dbUserId),
      getGlobalSettings(),
    ]);
    res.json({
      user: profile,
      maintenanceMode: settings.maintenance_mode,
      adminContact: `@${env.ADMIN_TELEGRAM_USERNAME.replace(/^@/, '')}`,
    });
  } catch (err) {
    next(err);
  }
});

// Active ad endpoint — strictly returns null if global ads_enabled is OFF or no approved unexpired ad exists
userRouter.get('/ads/active', async (_req, res, next) => {
  try {
    const ad = await getPublicActiveAd();
    res.json({ ad });
  } catch (err) {
    next(err);
  }
});

userRouter.post('/ads/:id/click', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    if (!/^\d+$/.test(id)) {
      res.status(400).json({ error: 'Noto‘g‘ri reklama ID' });
      return;
    }
    await recordAdClick(id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

userRouter.get('/plans', async (_req, res, next) => {
  try {
    const plans = await getPricingPlans();
    res.json({ plans });
  } catch (err) {
    next(err);
  }
});

userRouter.get('/searches', async (req, res, next) => {
  try {
    const history = await getUserSearchHistory(req.auth!.dbUserId, 20);
    res.json({ items: history });
  } catch (err) {
    next(err);
  }
});

const searchSchema = z.object({
  modality: z.enum(['image', 'video', 'text']),
  description: z.string().min(2).max(1500),
  mediaBase64: z.string().max(15_000_000).optional(),
  mimeType: z.string().max(64).optional(),
});

userRouter.post(
  '/search',
  createRateLimiter({ windowSeconds: 60, maxRequests: 15, keyPrefix: 'movie_search' }),
  async (req, res, next) => {
    try {
      const parsed = searchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Qidiruv ma’lumotlari noto‘g‘ri kiritilgan.' });
        return;
      }
      const result = await performUserMovieSearch({
        dbUserId: req.auth!.dbUserId,
        ...parsed.data,
      });
      if (!result.ok) {
        res.status(result.code === 'quota_exceeded' ? 429 : 400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

const paymentSchema = z.object({
  planCode: z.enum(['credits_5', 'credits_10', 'premium_monthly']),
  receiptNote: z.string().max(500).optional(),
});

userRouter.post('/payments', async (req, res, next) => {
  try {
    const parsed = paymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Tarif ma’lumoti noto‘g‘ri' });
      return;
    }
    const payment = await createPaymentRequest({
      userId: req.auth!.dbUserId,
      planCode: parsed.data.planCode,
      receiptNote: parsed.data.receiptNote,
    });
    res.status(201).json({
      payment,
      messageUz: 'To‘lov so‘rovingiz qabul qilindi. Admin (@zoirbek7) tasdiqlagach hisobingizga qo‘shiladi.',
    });
  } catch (err) {
    next(err);
  }
});

const ticketSchema = z.object({
  category: z.enum(['support', 'ad_inquiry', 'payment']).default('support'),
  subject: z.string().min(2).max(200).optional(),
  messageText: z.string().min(3).max(2000),
});

userRouter.post('/tickets', async (req, res, next) => {
  try {
    const parsed = ticketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Xabar matni kamida 3 ta belgidan iborat bo‘lishi kerak.' });
      return;
    }
    const tg = req.auth!.telegramUser;
    const created = await createSupportTicket({
      userId: req.auth!.dbUserId,
      telegramId: tg.id,
      username: tg.username,
      fullName: `${tg.first_name} ${tg.last_name ?? ''}`.trim(),
      category: parsed.data.category,
      subject: parsed.data.subject,
      messageText: parsed.data.messageText,
    });
    res.status(201).json({
      ticket: created,
      messageUz: 'Murojaatingiz yuborildi. Admin javobini Telegram bot orqali olasiz.',
    });
  } catch (err) {
    next(err);
  }
});

const adOrderSchema = z.object({
  partnerName: z.string().min(2).max(160),
  contactInfo: z.string().max(160).optional(),
  title: z.string().min(2).max(180),
  bodyText: z.string().min(5).max(2000),
  mediaType: z.enum(['none', 'image', 'video']).default('none'),
  mediaUrl: z.string().url().optional().or(z.literal('')),
  targetUrl: z.string().url().optional().or(z.literal('')),
});

userRouter.post('/ads/order', async (req, res, next) => {
  try {
    const parsed = adOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Reklama buyurtma ma’lumotlari to‘liq emas.' });
      return;
    }
    const tg = req.auth!.telegramUser;
    const ad = await createAdCampaign({
      ...parsed.data,
      partnerTelegramId: tg.id,
      partnerUsername: tg.username ?? null,
      mediaUrl: parsed.data.mediaUrl || null,
      targetUrl: parsed.data.targetUrl || null,
    });
    res.status(201).json({
      ad,
      messageUz: 'Reklama buyurtmangiz adminga yuborildi. Tasdiqlangach ko‘rsatiladi.',
    });
  } catch (err) {
    next(err);
  }
});
