import { query, withTransaction } from '../db/pool.js';
import { cacheDel } from '../cache/redis.js';
import { env } from '../config/env.js';

/**
 * Pluggable payment provider adapter interface.
 * No payment provider is activated automatically — connect Click/Payme/Uzum/etc.
 * only after explicit configuration and approval.
 */
export interface PaymentProviderAdapter {
  name: string;
  configured: boolean;
  createCheckoutUrl(input: { paymentId: string; amountUzs: number; description: string }): Promise<{ url: string }>;
}

export function getPaymentProviderStatus() {
  return {
    providerName: env.PAYMENT_PROVIDER_NAME || null,
    configured: Boolean(env.PAYMENT_PROVIDER_NAME && env.PAYMENT_PROVIDER_NAME.trim().length > 0),
    mode: env.PAYMENT_PROVIDER_NAME ? 'provider_configured_pending_webhook' : 'manual_admin_approval',
    noteUz: env.PAYMENT_PROVIDER_NAME
      ? `${env.PAYMENT_PROVIDER_NAME} provayderi belgilangan. Webhook tekshiruvi alohida tasdiqlangach avtomatik to‘lov faollashadi.`
      : 'To‘lov provayderi (masalan, Click/Payme) hali ulanmagan. Hozirda barcha to‘lovlar admin tomonidan qo‘lda tasdiqlanadi va bazada yuritiladi.',
  };
}

export async function getPricingPlans() {
  const res = await query(
    `SELECT code, title_uz, description_uz, price_uzs, plan_type, credits_amount, daily_limit, duration_days, sort_order
     FROM pricing_plans
     WHERE is_active = TRUE
     ORDER BY sort_order ASC`
  );
  return res.rows;
}

export async function createPaymentRequest(input: {
  userId: string;
  planCode: string;
  receiptNote?: string;
}) {
  const planRes = await query<{ code: string; price_uzs: number; plan_type: string }>(
    `SELECT code, price_uzs, plan_type FROM pricing_plans WHERE code = $1 AND is_active = TRUE`,
    [input.planCode]
  );
  const plan = planRes.rows[0];
  if (!plan || plan.plan_type === 'free') {
    throw new Error('Tanlangan tarif mavjud emas yoki to‘lov talab qilmaydi.');
  }

  const res = await query(
    `INSERT INTO payments (user_id, plan_code, amount_uzs, provider, receipt_note, status)
     VALUES ($1::bigint, $2, $3, $4, $5, 'pending')
     RETURNING *`,
    [
      input.userId,
      plan.code,
      plan.price_uzs,
      env.PAYMENT_PROVIDER_NAME || 'manual',
      input.receiptNote?.trim() || null,
    ]
  );
  return res.rows[0];
}

export async function listPayments(status?: string, limit = 50) {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const values: unknown[] = [];
  let whereSql = 'TRUE';
  if (status && ['pending', 'approved', 'rejected', 'cancelled'].includes(status)) {
    values.push(status);
    whereSql = `p.status = $1`;
  }
  const res = await query(
    `SELECT
       p.id::text,
       p.user_id::text,
       p.plan_code,
       p.amount_uzs,
       p.provider,
       p.receipt_note,
       p.status,
       p.reviewed_by::text,
       p.reviewed_at,
       p.rejection_reason,
       p.created_at,
       pp.title_uz AS plan_title,
       pp.plan_type,
       pp.credits_amount,
       pp.duration_days,
       u.telegram_id::text,
       u.username,
       u.first_name,
       u.is_premium,
       u.premium_expires_at
     FROM payments p
     JOIN pricing_plans pp ON pp.code = p.plan_code
     JOIN users u ON u.id = p.user_id
     WHERE ${whereSql}
     ORDER BY (p.status = 'pending') DESC, p.created_at DESC
     LIMIT $${values.length + 1}`,
    [...values, safeLimit]
  );
  return res.rows;
}

export async function approvePayment(paymentId: string, adminTelegramId: string) {
  const result = await withTransaction(async (client) => {
    const payRes = await client.query<{
      id: string;
      user_id: string;
      plan_code: string;
      status: string;
      plan_type: string;
      credits_amount: number;
      daily_limit: number;
      duration_days: number;
      amount_uzs: number;
      telegram_id: string;
    }>(
      `SELECT p.id::text, p.user_id::text, p.plan_code, p.status, p.amount_uzs,
              pp.plan_type, pp.credits_amount, pp.daily_limit, pp.duration_days,
              u.telegram_id::text
       FROM payments p
       JOIN pricing_plans pp ON pp.code = p.plan_code
       JOIN users u ON u.id = p.user_id
       WHERE p.id = $1::bigint
       FOR UPDATE`,
      [paymentId]
    );
    const pay = payRes.rows[0];
    if (!pay) throw new Error('To‘lov topilmadi');
    if (pay.status !== 'pending') {
      throw new Error(`Bu to‘lov allaqachon "${pay.status}" holatida`);
    }

    await client.query(
      `UPDATE payments
       SET status = 'approved', reviewed_by = $2::bigint, reviewed_at = NOW()
       WHERE id = $1::bigint`,
      [paymentId, adminTelegramId]
    );

    if (pay.plan_type === 'credits') {
      await client.query(
        `UPDATE users SET extra_credits = extra_credits + $2 WHERE id = $1::bigint`,
        [pay.user_id, pay.credits_amount]
      );
    } else if (pay.plan_type === 'premium') {
      await client.query(
        `UPDATE users
         SET is_premium = TRUE,
             daily_limit = GREATEST(daily_limit, $2),
             premium_expires_at = GREATEST(COALESCE(premium_expires_at, NOW()), NOW()) + make_interval(days => $3::int)
         WHERE id = $1::bigint`,
        [pay.user_id, pay.daily_limit || 55, pay.duration_days || 30]
      );
    }

    return pay;
  });

  await Promise.all([
    cacheDel('stats:dashboard:daily'),
    cacheDel('stats:dashboard:weekly'),
    cacheDel('stats:dashboard:monthly'),
    cacheDel('stats:dashboard:all'),
  ]);
  return result;
}

export async function rejectPayment(paymentId: string, adminTelegramId: string, reason?: string) {
  const res = await query(
    `UPDATE payments
     SET status = 'rejected',
         reviewed_by = $2::bigint,
         reviewed_at = NOW(),
         rejection_reason = $3
     WHERE id = $1::bigint AND status = 'pending'
     RETURNING id::text, user_id::text, status, rejection_reason`,
    [paymentId, adminTelegramId, reason?.trim() || 'Admin tomonidan rad etildi']
  );
  if (!res.rows[0]) {
    throw new Error('Kutilayotgan to‘lov topilmadi');
  }
  return res.rows[0];
}

export async function grantPremiumToUser(userId: string, days = 30) {
  const safeDays = Math.min(Math.max(Math.trunc(days), 1), 365);
  const res = await query(
    `UPDATE users
     SET is_premium = TRUE,
         daily_limit = 55,
         premium_expires_at = GREATEST(COALESCE(premium_expires_at, NOW()), NOW()) + make_interval(days => $2::int)
     WHERE id = $1::bigint
     RETURNING id::text, telegram_id::text, username, is_premium, premium_expires_at, daily_limit`,
    [userId, safeDays]
  );
  if (!res.rows[0]) throw new Error('Foydalanuvchi topilmadi');
  await cacheDel('stats:dashboard:monthly');
  await cacheDel('stats:dashboard:all');
  return res.rows[0];
}

export async function revokePremiumFromUser(userId: string) {
  const res = await query(
    `UPDATE users
     SET is_premium = FALSE,
         premium_expires_at = NULL,
         daily_limit = COALESCE((SELECT (value_json)::int FROM global_settings WHERE key = 'free_daily_limit'), 5)
     WHERE id = $1::bigint
     RETURNING id::text, telegram_id::text, username, is_premium, premium_expires_at, daily_limit`,
    [userId]
  );
  if (!res.rows[0]) throw new Error('Foydalanuvchi topilmadi');
  await cacheDel('stats:dashboard:monthly');
  await cacheDel('stats:dashboard:all');
  return res.rows[0];
}
