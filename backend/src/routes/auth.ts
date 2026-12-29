import { Router } from 'express';
import { requireAuth } from '../security/middleware.js';
import { getUserProfile } from '../services/usersService.js';
import { env } from '../config/env.js';

export const authRouter = Router();

/**
 * Verifies Telegram Mini App `initData` strictly on the server.
 * Only returns `role: "admin"` when verified user ID matches server ADMIN_TELEGRAM_ID.
 */
authRouter.post('/session', requireAuth, async (req, res, next) => {
  try {
    const profile = await getUserProfile(req.auth!.dbUserId);
    res.json({
      authenticated: true,
      role: req.auth!.isAdmin ? 'admin' : 'user',
      user: profile,
      botUsername: env.TELEGRAM_BOT_USERNAME,
      adminContact: `@${env.ADMIN_TELEGRAM_USERNAME.replace(/^@/, '')}`,
    });
  } catch (err) {
    next(err);
  }
});
