import { query } from '../db/pool.js';
import { sendTelegramMessage } from './telegramBotService.js';

export async function createSupportTicket(input: {
  userId: string;
  telegramId: string;
  username?: string | null;
  fullName: string;
  category?: 'support' | 'ad_inquiry' | 'payment';
  subject?: string;
  messageText: string;
}) {
  const ticketRes = await query<{ id: string }>(
    `INSERT INTO support_tickets (user_id, telegram_id, username, full_name, category, subject, status, unread_by_admin, last_message_at)
     VALUES ($1::bigint, $2::bigint, $3, $4, $5, $6, 'open', TRUE, NOW())
     RETURNING id::text`,
    [
      input.userId,
      input.telegramId,
      input.username ?? null,
      input.fullName.trim() || 'Foydalanuvchi',
      input.category ?? 'support',
      input.subject?.trim() || 'Yangi murojaat',
    ]
  );
  const ticketId = ticketRes.rows[0].id;

  await query(
    `INSERT INTO ticket_messages (ticket_id, sender_role, sender_telegram_id, message_text, delivery_status)
     VALUES ($1::bigint, 'user', $2::bigint, $3, 'delivered')`,
    [ticketId, input.telegramId, input.messageText.trim()]
  );

  return getTicketWithMessages(ticketId);
}

export async function listTickets(status?: string) {
  const values: unknown[] = [];
  let whereSql = 'TRUE';
  if (status && ['open', 'answered', 'closed'].includes(status)) {
    values.push(status);
    whereSql = `t.status = $1`;
  }
  const res = await query(
    `SELECT
       t.id::text,
       t.user_id::text,
       t.telegram_id::text,
       t.username,
       t.full_name,
       t.category,
       t.subject,
       t.status,
       t.unread_by_admin,
       t.last_message_at,
       t.created_at,
       (SELECT message_text FROM ticket_messages tm WHERE tm.ticket_id = t.id ORDER BY tm.created_at DESC LIMIT 1) AS last_message,
       (SELECT COUNT(*)::int FROM ticket_messages tm WHERE tm.ticket_id = t.id) AS message_count
     FROM support_tickets t
     WHERE ${whereSql}
     ORDER BY t.unread_by_admin DESC, t.last_message_at DESC
     LIMIT 100`,
    values
  );
  return res.rows;
}

export async function getTicketWithMessages(ticketId: string, markRead = false) {
  if (markRead) {
    await query(`UPDATE support_tickets SET unread_by_admin = FALSE WHERE id = $1::bigint`, [ticketId]);
  }
  const [ticketRes, msgsRes] = await Promise.all([
    query(
      `SELECT id::text, user_id::text, telegram_id::text, username, full_name, category, subject, status, unread_by_admin, last_message_at, created_at
       FROM support_tickets WHERE id = $1::bigint`,
      [ticketId]
    ),
    query(
      `SELECT id::text, ticket_id::text, sender_role, sender_telegram_id::text, message_text, telegram_message_id::text, delivery_status, delivery_error, created_at
       FROM ticket_messages WHERE ticket_id = $1::bigint ORDER BY created_at ASC`,
      [ticketId]
    ),
  ]);
  if (!ticketRes.rows[0]) return null;
  return {
    ticket: ticketRes.rows[0],
    messages: msgsRes.rows,
  };
}

export async function replyToTicket(ticketId: string, adminTelegramId: string, replyText: string) {
  const found = await getTicketWithMessages(ticketId);
  if (!found) throw new Error('Murojaat topilmadi');

  const tgResult = await sendTelegramMessage({
    chatId: found.ticket.telegram_id,
    text: `💬 <b>CineFinder AI Admin javobi</b>\n\n${replyText.trim()}`,
    parseMode: 'HTML',
  });

  await query(
    `INSERT INTO ticket_messages (ticket_id, sender_role, sender_telegram_id, message_text, telegram_message_id, delivery_status, delivery_error)
     VALUES ($1::bigint, 'admin', $2::bigint, $3, $4, $5, $6)`,
    [
      ticketId,
      adminTelegramId,
      replyText.trim(),
      tgResult.messageId ?? null,
      tgResult.ok ? 'delivered' : 'failed',
      tgResult.ok ? null : tgResult.error || 'Telegram orqali yetkazib bo‘lmadi',
    ]
  );

  await query(
    `UPDATE support_tickets
     SET status = 'answered', unread_by_admin = FALSE, last_message_at = NOW()
     WHERE id = $1::bigint`,
    [ticketId]
  );

  return {
    ...(await getTicketWithMessages(ticketId)),
    telegramDelivery: tgResult,
  };
}

export async function closeTicket(ticketId: string) {
  const res = await query(
    `UPDATE support_tickets SET status = 'closed', unread_by_admin = FALSE WHERE id = $1::bigint RETURNING id::text, status`,
    [ticketId]
  );
  if (!res.rows[0]) throw new Error('Murojaat topilmadi');
  return res.rows[0];
}
