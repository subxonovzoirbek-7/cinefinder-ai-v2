import type { Request } from 'express';
import { query } from '../db/pool.js';

export async function logAdminAction(
  req: Request,
  action: string,
  targetType: string,
  targetId?: string | number | null,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  if (!req.auth?.isAdmin) return;
  try {
    await query(
      `INSERT INTO admin_audit_logs (admin_telegram_id, action, target_type, target_id, metadata_json, ip_address, request_id)
       VALUES ($1::bigint, $2, $3, $4, $5::jsonb, $6, $7)`,
      [
        req.auth.telegramUser.id,
        action,
        targetType,
        targetId !== undefined && targetId !== null ? String(targetId) : null,
        JSON.stringify(metadata),
        req.ip || null,
        req.requestId || null,
      ]
    );
  } catch (err) {
    console.error('[Audit] Log yozishda xatolik:', err instanceof Error ? err.message : err);
  }
}

export async function getRecentAuditLogs(limit = 50) {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const res = await query(
    `SELECT id::text, admin_telegram_id::text, action, target_type, target_id, metadata_json, ip_address, request_id, created_at
     FROM admin_audit_logs
     ORDER BY created_at DESC
     LIMIT $1`,
    [safeLimit]
  );
  return res.rows;
}
