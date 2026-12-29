import { Redis } from 'ioredis';
import { env } from '../config/env.js';

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  lazyConnect: true,
  retryStrategy(times) {
    return Math.min(times * 200, 3000);
  },
});

redis.on('error', (err) => {
  if (env.NODE_ENV !== 'test') {
    console.error('[Redis] Ulanish xatoligi:', err.message);
  }
});

let connected = false;
export async function ensureRedisConnected(): Promise<boolean> {
  if (connected && redis.status === 'ready') return true;
  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    connected = redis.status === 'ready';
    return connected;
  } catch {
    return false;
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    if (redis.status !== 'ready') return null;
    const raw = await redis.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
  try {
    if (redis.status !== 'ready') return;
    await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch {
    // Cache failures must never crash user requests
  }
}

export async function cacheDel(key: string): Promise<void> {
  try {
    if (redis.status !== 'ready') return;
    await redis.del(key);
  } catch {
    // Ignore
  }
}

export async function checkRedisHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    const ready = await ensureRedisConnected();
    if (!ready) return { ok: false, latencyMs: Date.now() - start, error: 'Redis tayyor emas' };
    const pong = await redis.ping();
    return { ok: pong === 'PONG', latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Redis xatoligi',
    };
  }
}
