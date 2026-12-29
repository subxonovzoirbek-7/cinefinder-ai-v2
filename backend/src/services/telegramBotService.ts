import { botTokenConfigured, env } from '../config/env.js';

export const BOT_START_MESSAGE = `🎬 CineFinder AI'ga xush kelibsiz!

Xohlagan kinongizni bizning botimizda topishingiz mumkin! 😊

Kino skrinshoti, videosi yoki voqeasini yuboring — sun’iy intellekt sizga kinoni topishga yordam beradi.`;

export interface InlineButton {
  text: string;
  url: string;
}

export interface TelegramSendResult {
  ok: boolean;
  messageId?: number;
  statusCode?: number;
  error?: string;
  retryAfterSeconds?: number;
}

function getApiBase(): string {
  return `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}`;
}

export async function callTelegramApi<T = unknown>(
  method: string,
  payload: Record<string, unknown>,
  timeoutMs = 15_000
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } }> {
  if (!botTokenConfigured) {
    return {
      ok: false,
      error_code: 503,
      description: 'TELEGRAM_BOT_TOKEN serverda sozlanmagan',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getApiBase()}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = (await res.json()) as {
      ok: boolean;
      result?: T;
      description?: string;
      error_code?: number;
      parameters?: { retry_after?: number };
    };
    return data;
  } catch (err) {
    return {
      ok: false,
      error_code: 500,
      description: err instanceof Error ? err.message : 'Telegram API ulanish xatoligi',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function buildReplyMarkup(buttons?: InlineButton[]) {
  if (!buttons || buttons.length === 0) return undefined;
  const rows = buttons
    .filter((b) => b.text.trim() && /^https?:\/\//i.test(b.url.trim()))
    .map((b) => [{ text: b.text.trim(), url: b.url.trim() }]);
  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

export async function sendTelegramMessage(input: {
  chatId: string | number;
  text: string;
  parseMode?: 'HTML' | 'MarkdownV2';
  buttons?: InlineButton[];
}): Promise<TelegramSendResult> {
  const payload: Record<string, unknown> = {
    chat_id: input.chatId,
    text: input.text,
    disable_web_page_preview: false,
  };
  if (input.parseMode) payload.parse_mode = input.parseMode;
  const markup = buildReplyMarkup(input.buttons);
  if (markup) payload.reply_markup = markup;

  const res = await callTelegramApi<{ message_id: number }>('sendMessage', payload);
  if (res.ok && res.result) {
    return { ok: true, messageId: res.result.message_id };
  }
  return {
    ok: false,
    statusCode: res.error_code,
    error: res.description || 'Xabar yuborilmadi',
    retryAfterSeconds: res.parameters?.retry_after,
  };
}

export async function sendTelegramPhoto(input: {
  chatId: string | number;
  photoUrl: string;
  caption?: string;
  parseMode?: 'HTML';
  buttons?: InlineButton[];
}): Promise<TelegramSendResult> {
  const payload: Record<string, unknown> = {
    chat_id: input.chatId,
    photo: input.photoUrl,
  };
  if (input.caption) payload.caption = input.caption;
  if (input.parseMode) payload.parse_mode = input.parseMode;
  const markup = buildReplyMarkup(input.buttons);
  if (markup) payload.reply_markup = markup;

  const res = await callTelegramApi<{ message_id: number }>('sendPhoto', payload);
  if (res.ok && res.result) {
    return { ok: true, messageId: res.result.message_id };
  }
  return {
    ok: false,
    statusCode: res.error_code,
    error: res.description || 'Rasm yuborilmadi',
    retryAfterSeconds: res.parameters?.retry_after,
  };
}

export async function sendTelegramVideo(input: {
  chatId: string | number;
  videoUrl: string;
  caption?: string;
  parseMode?: 'HTML';
  buttons?: InlineButton[];
}): Promise<TelegramSendResult> {
  const payload: Record<string, unknown> = {
    chat_id: input.chatId,
    video: input.videoUrl,
  };
  if (input.caption) payload.caption = input.caption;
  if (input.parseMode) payload.parse_mode = input.parseMode;
  const markup = buildReplyMarkup(input.buttons);
  if (markup) payload.reply_markup = markup;

  const res = await callTelegramApi<{ message_id: number }>('sendVideo', payload);
  if (res.ok && res.result) {
    return { ok: true, messageId: res.result.message_id };
  }
  return {
    ok: false,
    statusCode: res.error_code,
    error: res.description || 'Video yuborilmadi',
    retryAfterSeconds: res.parameters?.retry_after,
  };
}

export async function getBotIdentity() {
  if (!botTokenConfigured) {
    return { ok: false, configured: false, error: 'TELEGRAM_BOT_TOKEN sozlanmagan' };
  }
  const res = await callTelegramApi<{ id: number; username: string; first_name: string }>('getMe', {});
  return {
    ok: res.ok,
    configured: true,
    bot: res.result ?? null,
    error: res.ok ? null : res.description,
  };
}

export async function downloadTelegramFileAsBase64(
  fileId: string,
  maxBytes = 10 * 1024 * 1024
): Promise<{ ok: boolean; base64?: string; mimeType?: string; sizeBytes?: number; error?: string }> {
  if (!botTokenConfigured) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN sozlanmagan' };
  }
  const info = await callTelegramApi<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId });
  if (!info.ok || !info.result?.file_path) {
    return { ok: false, error: info.description || 'Fayl ma’lumoti olinmadi' };
  }
  if (info.result.file_size && info.result.file_size > maxBytes) {
    return { ok: false, error: `Fayl hajmi juda katta (maks ${Math.round(maxBytes / (1024 * 1024))} MB).` };
  }

  const filePath = info.result.file_path;
  const url = `https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${filePath}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return { ok: false, error: `Faylni yuklab bo‘lmadi (${res.status})` };
    }
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > maxBytes) {
      return { ok: false, error: `Fayl hajmi juda katta (maks ${Math.round(maxBytes / (1024 * 1024))} MB).` };
    }
    const lower = filePath.toLowerCase();
    const mimeType = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : lower.endsWith('.mp4')
          ? 'video/mp4'
          : lower.endsWith('.webm')
            ? 'video/webm'
            : lower.endsWith('.mov')
              ? 'video/quicktime'
              : 'image/jpeg';
    return {
      ok: true,
      base64: Buffer.from(arrayBuf).toString('base64'),
      mimeType,
      sizeBytes: arrayBuf.byteLength,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Fayl yuklash xatosi' };
  } finally {
    clearTimeout(timeout);
  }
}
