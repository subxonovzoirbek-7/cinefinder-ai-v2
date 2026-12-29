import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { checkDbHealth } from '../db/pool.js';
import { checkRedisHealth } from '../cache/redis.js';
import { getQueueMetrics } from '../queue/queues.js';
import { botTokenConfigured, geminiConfigured, fallbackAiConfigured, env } from '../config/env.js';

const execFileAsync = promisify(execFile);

async function getDiskUsage(): Promise<{ totalGb: number; usedGb: number; freeGb: number; usedPercent: number } | null> {
  try {
    const { stdout } = await execFileAsync('df', ['-k', '/']);
    const lines = stdout.trim().split('\n');
    if (lines.length < 2) return null;
    const cols = lines[1].trim().split(/\s+/);
    const totalKb = Number(cols[1]);
    const usedKb = Number(cols[2]);
    const freeKb = Number(cols[3]);
    if (!Number.isFinite(totalKb) || totalKb <= 0) return null;
    return {
      totalGb: Number((totalKb / (1024 * 1024)).toFixed(2)),
      usedGb: Number((usedKb / (1024 * 1024)).toFixed(2)),
      freeGb: Number((freeKb / (1024 * 1024)).toFixed(2)),
      usedPercent: Number(((usedKb / totalKb) * 100).toFixed(1)),
    };
  } catch {
    return null;
  }
}

export async function getSystemHealthSnapshot() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const load = os.loadavg();
  const cpuCount = os.cpus().length || 1;

  const [db, redis, queues, disk] = await Promise.all([
    checkDbHealth(),
    checkRedisHealth(),
    getQueueMetrics(),
    getDiskUsage(),
  ]);

  return {
    timestamp: new Date().toISOString(),
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(process.uptime()),
    cpu: {
      cores: cpuCount,
      loadAvg1m: Number(load[0].toFixed(2)),
      loadAvg5m: Number(load[1].toFixed(2)),
      loadAvg15m: Number(load[2].toFixed(2)),
      usagePercentApprox: Number(Math.min(100, (load[0] / cpuCount) * 100).toFixed(1)),
    },
    memory: {
      totalMb: Math.round(totalMem / (1024 * 1024)),
      usedMb: Math.round(usedMem / (1024 * 1024)),
      freeMb: Math.round(freeMem / (1024 * 1024)),
      usedPercent: Number(((usedMem / totalMem) * 100).toFixed(1)),
      processRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    },
    disk,
    services: {
      database: db,
      redis,
      queues,
      telegramBot: { configured: botTokenConfigured, username: env.TELEGRAM_BOT_USERNAME },
      geminiAi: { configured: geminiConfigured, model: env.GEMINI_MODEL },
      fallbackAi: { configured: fallbackAiConfigured, name: env.FALLBACK_AI_NAME || null },
      paymentProvider: {
        configured: Boolean(env.PAYMENT_PROVIDER_NAME),
        name: env.PAYMENT_PROVIDER_NAME || null,
      },
    },
  };
}
