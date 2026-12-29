import { Queue } from 'bullmq';
import { env } from '../config/env.js';

function parseRedisConnection(url: string) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    password: parsed.password || undefined,
    db: parsed.pathname ? Number(parsed.pathname.replace('/', '') || 0) : 0,
    maxRetriesPerRequest: null as null,
  };
}

export const bullConnection = parseRedisConnection(env.REDIS_URL);

export const broadcastQueue = new Queue('cinefinder-broadcast', {
  connection: bullConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: { age: 86400, count: 200 },
    removeOnFail: { age: 604800, count: 500 },
  },
});

export const movieSearchQueue = new Queue('cinefinder-movie-search', {
  connection: bullConnection,
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: 'exponential', delay: 1500 },
    removeOnComplete: { age: 3600, count: 500 },
    removeOnFail: { age: 86400, count: 500 },
  },
});

export const maintenanceQueue = new Queue('cinefinder-maintenance', {
  connection: bullConnection,
  defaultJobOptions: {
    attempts: 2,
    removeOnComplete: { age: 3600, count: 100 },
    removeOnFail: { age: 86400, count: 100 },
  },
});

export async function getQueueMetrics() {
  try {
    const [bCounts, sCounts, mCounts] = await Promise.all([
      broadcastQueue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed'),
      movieSearchQueue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed'),
      maintenanceQueue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed'),
    ]);
    return {
      ok: true,
      broadcast: bCounts,
      movieSearch: sCounts,
      maintenance: mCounts,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Navbat holatini olib bo‘lmadi',
      broadcast: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 },
      movieSearch: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 },
      maintenance: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 },
    };
  }
}
