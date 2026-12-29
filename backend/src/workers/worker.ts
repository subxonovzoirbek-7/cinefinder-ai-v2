import { Worker } from 'bullmq';
import { bullConnection, maintenanceQueue } from '../queue/queues.js';
import { processBroadcastJob } from '../services/broadcastService.js';
import { expireOutdatedAds } from '../services/adsService.js';
import { cleanupExpiredTempMedia } from '../services/mediaService.js';
import { ensureRedisConnected } from '../cache/redis.js';
import { pool } from '../db/pool.js';

async function startWorkers() {
  await ensureRedisConnected();
  console.log('[Worker] CineFinder AI navbat ishchisi ishga tushmoqda...');

  const broadcastWorker = new Worker(
    'cinefinder-broadcast',
    async (job) => {
      const { broadcastId } = job.data as { broadcastId: string };
      console.log(`[Worker] Xabarnoma #${broadcastId} yuborilmoqda...`);
      await processBroadcastJob(broadcastId);
      console.log(`[Worker] Xabarnoma #${broadcastId} yakunlandi.`);
    },
    { connection: bullConnection, concurrency: 2 }
  );

  const maintenanceWorker = new Worker(
    'cinefinder-maintenance',
    async (job) => {
      if (job.name === 'expire-ads') {
        const expired = await expireOutdatedAds();
        if (expired > 0) console.log(`[Worker] ${expired} ta muddati tugagan reklama to‘xtatildi.`);
      }
      if (job.name === 'cleanup-media') {
        const res = await cleanupExpiredTempMedia();
        if (res.deletedCount > 0) console.log(`[Worker] ${res.deletedCount} ta vaqtinchalik fayl tozalandi.`);
      }
    },
    { connection: bullConnection, concurrency: 1 }
  );

  // Schedule repeatable jobs
  await maintenanceQueue.add('expire-ads', {}, { repeat: { every: 60_000 }, jobId: 'repeat-expire-ads' });
  await maintenanceQueue.add('cleanup-media', {}, { repeat: { every: 10 * 60_000 }, jobId: 'repeat-cleanup-media' });

  broadcastWorker.on('failed', (job, err) => {
    console.error(`[Worker] Broadcast job ${job?.id} xatolik:`, err.message);
  });

  const shutdown = async () => {
    console.log('[Worker] To‘xtatilmoqda...');
    await Promise.allSettled([broadcastWorker.close(), maintenanceWorker.close(), pool.end()]);
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

void startWorkers();
