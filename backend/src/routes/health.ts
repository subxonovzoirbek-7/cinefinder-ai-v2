import { Router } from 'express';
import { checkDbHealth } from '../db/pool.js';
import { checkRedisHealth } from '../cache/redis.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'cinefinder-ai-api',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

healthRouter.get('/health/ready', async (_req, res) => {
  const [db, redis] = await Promise.all([checkDbHealth(), checkRedisHealth()]);
  const ready = db.ok && redis.ok;
  res.status(ready ? 200 : 503).json({
    ok: ready,
    database: db,
    redis,
  });
});
