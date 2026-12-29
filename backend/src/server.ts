import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { pool } from './db/pool.js';
import { ensureRedisConnected, redis } from './cache/redis.js';
import { attachRequestId, errorHandler } from './security/middleware.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { userRouter } from './routes/user.js';
import { adminRouter } from './routes/admin.js';
import { expireOutdatedAds } from './services/adsService.js';
import { cleanupExpiredTempMedia } from './services/mediaService.js';

const app = express();

app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(compression());
app.use(
  cors({
    origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',').map((s) => s.trim()),
    credentials: true,
  })
);
app.use(attachRequestId);
app.use(express.json({ limit: '16mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Routes
app.use('/api', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/user', userRouter);
app.use('/api/admin', adminRouter);

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API manzili topilmadi' });
});

app.use(errorHandler);

async function bootstrap() {
  try {
    await runMigrations();
  } catch (err) {
    console.error('[Startup] PostgreSQL migratsiya xatoligi:', err instanceof Error ? err.message : err);
    process.exit(1);
  }

  const redisOk = await ensureRedisConnected();
  console.log(redisOk ? '[Startup] Redis ulandi.' : '[Startup] Redis hozircha mavjud emas (fallback rejim).');

  // Lightweight background maintenance inside API if running single-node
  const maintInterval = setInterval(() => {
    expireOutdatedAds().catch(() => undefined);
    cleanupExpiredTempMedia().catch(() => undefined);
  }, 5 * 60 * 1000);
  maintInterval.unref();

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    console.log(`[CineFinder AI API] Port ${env.PORT} da ishlamoqda (${env.NODE_ENV}).`);
  });

  if (process.env.RUN_EMBEDDED_WORKER === 'true') {
    import('./workers/worker.js').catch((err) => {
      console.error('[Startup] Embedded worker xatoligi:', err instanceof Error ? err.message : err);
    });
  }
  if (process.env.RUN_EMBEDDED_BOT === 'true') {
    import('./bot.js').catch((err) => {
      console.error('[Startup] Embedded bot xatoligi:', err instanceof Error ? err.message : err);
    });
  }

  const shutdown = async (signal: string) => {
    console.log(`[Shutdown] ${signal} qabul qilindi, xizmatlar yopilmoqda...`);
    clearInterval(maintInterval);
    server.close(async () => {
      await Promise.allSettled([pool.end(), redis.quit()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void bootstrap();
