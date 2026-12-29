import { query } from '../db/pool.js';
import { broadcastQueue } from '../queue/queues.js';
import { botTokenConfigured, env } from '../config/env.js';
import {
  sendTelegramMessage,
  sendTelegramPhoto,
  sendTelegramVideo,
  type InlineButton,
  type TelegramSendResult,
} from './telegramBotService.js';

export type BroadcastSegment = 'all' | 'premium' | 'free';

function segmentCondition(segment: BroadcastSegment): string {
  if (segment === 'premium') {
    return `is_blocked = FALSE AND is_premium = TRUE AND (premium_expires_at IS NULL OR premium_expires_at > NOW())`;
  }
  if (segment === 'free') {
    return `is_blocked = FALSE AND (is_premium = FALSE OR (premium_expires_at IS NOT NULL AND premium_expires_at <= NOW()))`;
  }
  return `is_blocked = FALSE`;
}

export async function countBroadcastTargets(segment: BroadcastSegment): Promise<number> {
  const res = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM users WHERE ${segmentCondition(segment)}`
  );
  return Number(res.rows[0]?.count ?? 0);
}

export async function createAndQueueBroadcast(input: {
  adminTelegramId: string;
  targetSegment: BroadcastSegment;
  messageText: string;
  mediaType?: 'none' | 'image' | 'video';
  mediaUrl?: string | null;
  buttons?: InlineButton[];
}) {
  const targetCond = segmentCondition(input.targetSegment);
  const targetsRes = await query<{ id: string; telegram_id: string }>(
    `SELECT id::text, telegram_id::text FROM users WHERE ${targetCond}`
  );
  const totalTargets = targetsRes.rows.length;

  const insertRes = await query<{ id: string }>(
    `INSERT INTO broadcasts (created_by, target_segment, message_text, media_type, media_url, buttons_json, status, total_targets)
     VALUES ($1::bigint, $2, $3, $4, $5, $6::jsonb, $7, $8)
     RETURNING id::text`,
    [
      input.adminTelegramId,
      input.targetSegment,
      input.messageText.trim(),
      input.mediaType ?? 'none',
      input.mediaUrl?.trim() || null,
      JSON.stringify(input.buttons ?? []),
      totalTargets === 0 ? 'completed' : 'queued',
      totalTargets,
    ]
  );
  const broadcastId = insertRes.rows[0].id;

  if (totalTargets === 0) {
    await query(`UPDATE broadcasts SET finished_at = NOW() WHERE id = $1::bigint`, [broadcastId]);
    return getBroadcastById(broadcastId);
  }

  // Batch insert recipients safely in chunks
  const chunkSize = 500;
  for (let i = 0; i < targetsRes.rows.length; i += chunkSize) {
    const slice = targetsRes.rows.slice(i, i + chunkSize);
    const values: unknown[] = [];
    const tuples = slice.map((u, idx) => {
      const base = idx * 3;
      values.push(broadcastId, u.id, u.telegram_id);
      return `($${base + 1}::bigint, $${base + 2}::bigint, $${base + 3}::bigint, 'pending')`;
    });
    await query(
      `INSERT INTO broadcast_recipients (broadcast_id, user_id, telegram_id, status)
       VALUES ${tuples.join(',')}
       ON CONFLICT (broadcast_id, user_id) DO NOTHING`,
      values
    );
  }

  // Enqueue onto BullMQ worker so HTTP request finishes instantly
  await broadcastQueue.add('send-broadcast', { broadcastId }, { jobId: `broadcast-${broadcastId}` });

  return getBroadcastById(broadcastId);
}

/**
 * Executed by BullMQ worker process with rate-limiting & retry handling.
 */
export async function processBroadcastJob(broadcastId: string): Promise<void> {
  const bRes = await query<{
    id: string;
    message_text: string;
    media_type: 'none' | 'image' | 'video';
    media_url: string | null;
    buttons_json: InlineButton[];
    status: string;
  }>(`SELECT * FROM broadcasts WHERE id = $1::bigint`, [broadcastId]);

  const broadcast = bRes.rows[0];
  if (!broadcast || broadcast.status === 'cancelled') return;

  await query(
    `UPDATE broadcasts SET status = 'sending', started_at = COALESCE(started_at, NOW()) WHERE id = $1::bigint`,
    [broadcastId]
  );

  if (!botTokenConfigured) {
    await query(
      `UPDATE broadcasts
       SET status = 'failed',
           error_summary = 'TELEGRAM_BOT_TOKEN serverda sozlanmagan — xabar yuborib bo‘lmadi.',
           finished_at = NOW()
       WHERE id = $1::bigint`,
      [broadcastId]
    );
    return;
  }

  const delayMs = Math.max(40, Math.floor(1000 / env.BROADCAST_RATE_PER_SECOND));
  let sentCount = 0;
  let deliveredCount = 0;
  let failedCount = 0;

  while (true) {
    // Allow live cancellation mid-broadcast
    const statusCheck = await query<{ status: string }>(`SELECT status FROM broadcasts WHERE id = $1::bigint`, [
      broadcastId,
    ]);
    if (statusCheck.rows[0]?.status === 'cancelled') {
      break;
    }

    const batch = await query<{ id: string; telegram_id: string }>(
      `SELECT id::text, telegram_id::text
       FROM broadcast_recipients
       WHERE broadcast_id = $1::bigint AND status = 'pending'
       ORDER BY id ASC
       LIMIT 100`,
      [broadcastId]
    );
    if (batch.rows.length === 0) break;

    for (const recipient of batch.rows) {
      let result: TelegramSendResult;
      if (broadcast.media_type === 'image' && broadcast.media_url) {
        result = await sendTelegramPhoto({
          chatId: recipient.telegram_id,
          photoUrl: broadcast.media_url,
          caption: broadcast.message_text,
          parseMode: 'HTML',
          buttons: broadcast.buttons_json,
        });
      } else if (broadcast.media_type === 'video' && broadcast.media_url) {
        result = await sendTelegramVideo({
          chatId: recipient.telegram_id,
          videoUrl: broadcast.media_url,
          caption: broadcast.message_text,
          parseMode: 'HTML',
          buttons: broadcast.buttons_json,
        });
      } else {
        result = await sendTelegramMessage({
          chatId: recipient.telegram_id,
          text: broadcast.message_text,
          parseMode: 'HTML',
          buttons: broadcast.buttons_json,
        });
      }

      // Respect Telegram 429 flood-wait
      if (!result.ok && result.retryAfterSeconds && result.retryAfterSeconds > 0) {
        await new Promise((r) => setTimeout(r, (result.retryAfterSeconds! + 1) * 1000));
        result = await sendTelegramMessage({
          chatId: recipient.telegram_id,
          text: broadcast.message_text,
          parseMode: 'HTML',
          buttons: broadcast.buttons_json,
        });
      }

      sentCount += 1;
      if (result.ok) {
        deliveredCount += 1;
        await query(
          `UPDATE broadcast_recipients SET status = 'sent', attempts = attempts + 1, sent_at = NOW() WHERE id = $1::bigint`,
          [recipient.id]
        );
      } else {
        failedCount += 1;
        await query(
          `UPDATE broadcast_recipients SET status = 'failed', attempts = attempts + 1, error_message = $2 WHERE id = $1::bigint`,
          [recipient.id, result.error || 'Yetkazilmadi']
        );
      }

      // Update live counters periodically
      if (sentCount % 5 === 0) {
        await query(
          `UPDATE broadcasts SET sent_count = $2, delivered_count = $3, failed_count = $4 WHERE id = $1::bigint`,
          [broadcastId, sentCount, deliveredCount, failedCount]
        );
      }

      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  // Final authoritative count from recipients table
  const summaryRes = await query<{ sent: string; delivered: string; failed: string }>(
    `SELECT
       COUNT(*) FILTER (WHERE status IN ('sent', 'failed'))::text AS sent,
       COUNT(*) FILTER (WHERE status = 'sent')::text AS delivered,
       COUNT(*) FILTER (WHERE status = 'failed')::text AS failed
     FROM broadcast_recipients WHERE broadcast_id = $1::bigint`,
    [broadcastId]
  );
  const sum = summaryRes.rows[0];
  await query(
    `UPDATE broadcasts
     SET status = CASE WHEN status = 'cancelled' THEN 'cancelled' ELSE 'completed' END,
         sent_count = $2,
         delivered_count = $3,
         failed_count = $4,
         finished_at = NOW()
     WHERE id = $1::bigint`,
    [broadcastId, Number(sum.sent), Number(sum.delivered), Number(sum.failed)]
  );
}

export async function listBroadcasts(limit = 30) {
  const res = await query(
    `SELECT id::text, created_by::text, target_segment, message_text, media_type, media_url, buttons_json,
            status, total_targets, sent_count, delivered_count, failed_count, error_summary, started_at, finished_at, created_at
     FROM broadcasts
     ORDER BY created_at DESC
     LIMIT $1`,
    [Math.min(Math.max(limit, 1), 100)]
  );
  return res.rows;
}

export async function getBroadcastById(id: string) {
  const res = await query(
    `SELECT id::text, created_by::text, target_segment, message_text, media_type, media_url, buttons_json,
            status, total_targets, sent_count, delivered_count, failed_count, error_summary, started_at, finished_at, created_at
     FROM broadcasts WHERE id = $1::bigint`,
    [id]
  );
  return res.rows[0] || null;
}

export async function cancelBroadcast(id: string) {
  const res = await query(
    `UPDATE broadcasts SET status = 'cancelled', finished_at = NOW()
     WHERE id = $1::bigint AND status IN ('queued', 'sending')
     RETURNING id::text, status`,
    [id]
  );
  if (!res.rows[0]) throw new Error('Faol xabarnoma topilmadi');
  return res.rows[0];
}
