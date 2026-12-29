import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_VIDEO_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

export async function ensureUploadDir(): Promise<string> {
  await fs.mkdir(env.UPLOAD_DIR, { recursive: true });
  return env.UPLOAD_DIR;
}

export function validateMediaUpload(mimeType: string, sizeBytes: number): {
  ok: boolean;
  mediaType?: 'image' | 'video';
  error?: string;
} {
  const maxBytes = env.MAX_UPLOAD_MB * 1024 * 1024;
  if (sizeBytes > maxBytes) {
    return { ok: false, error: `Fayl hajmi ${env.MAX_UPLOAD_MB} MB dan oshmasligi kerak.` };
  }
  if (ALLOWED_IMAGE_MIME.has(mimeType)) {
    return { ok: true, mediaType: 'image' };
  }
  if (ALLOWED_VIDEO_MIME.has(mimeType)) {
    return { ok: true, mediaType: 'video' };
  }
  return { ok: false, error: 'Qo‘llab-quvvatlanmaydigan fayl formati. Faqat rasm (JPG/PNG/WebP) yoki video (MP4/WebM).' };
}

export async function saveTempMedia(buffer: Buffer, originalName: string): Promise<{ filename: string; fullPath: string }> {
  const dir = await ensureUploadDir();
  const ext = path.extname(originalName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10) || '.bin';
  const filename = `${Date.now()}-${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(dir, filename);
  await fs.writeFile(fullPath, buffer);
  return { filename, fullPath };
}

export async function cleanupExpiredTempMedia(): Promise<{ deletedCount: number; freedBytes: number }> {
  const dir = await ensureUploadDir();
  const maxAgeMs = env.MEDIA_TTL_MINUTES * 60 * 1000;
  const now = Date.now();
  let deletedCount = 0;
  let freedBytes = 0;

  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(dir, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (now - stat.mtimeMs > maxAgeMs) {
          await fs.unlink(fullPath);
          deletedCount += 1;
          freedBytes += stat.size;
        }
      } catch {
        // Skip files already deleted
      }
    }
  } catch {
    // Ignore missing directory
  }

  return { deletedCount, freedBytes };
}
