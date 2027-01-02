import { botTokenConfigured, env } from './config/env.js';
import { query } from './db/pool.js';
import {
  BOT_START_MESSAGE,
  callTelegramApi,
  downloadTelegramFileAsBase64,
  sendTelegramMessage,
  sendTelegramPhoto,
} from './services/telegramBotService.js';
import { getPublicActiveAd } from './services/adsService.js';
import { hasCachedMovieMedia, performUserMovieSearch } from './services/aiService.js';
import { createSupportTicket } from './services/ticketsService.js';

interface TgPhotoSize {
  file_id: string;
  file_unique_id?: string;
  width?: number;
  height?: number;
}

interface TgUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from: { id: number; username?: string; first_name: string; last_name?: string; language_code?: string };
    chat: { id: number };
    text?: string;
    caption?: string;
    photo?: TgPhotoSize[];
    video?: { file_id: string; file_unique_id?: string };
  };
}

const MAX_CONCURRENT_UPDATES = 5;
const MAX_CONCURRENT_VIDEOS = 1;
const MAX_VIDEO_BYTES = 10 * 1024 * 1024; // 10 MB cap to keep Render Free 512 MB RAM safe
let activeUpdates = 0;
let activeVideos = 0;

function pickOptimalPhoto(photos: TgPhotoSize[]): TgPhotoSize {
  if (photos.length <= 1) return photos[0];
  // Pick the largest photo up to 1024px to cut RAM and AI tokens ~3-4x without losing movie recognition quality
  const sized = photos.filter((p) => typeof p.width === 'number' && typeof p.height === 'number');
  if (sized.length > 0) {
    const mediumCandidates = sized.filter((p) => Math.max(p.width!, p.height!) <= 1024);
    if (mediumCandidates.length > 0) {
      return mediumCandidates[mediumCandidates.length - 1];
    }
  }
  return photos[photos.length - 2];
}

async function ensureDbUser(from: NonNullable<TgUpdate['message']>['from']): Promise<string> {
  const res = await query<{ id: string }>(
    `INSERT INTO users (telegram_id, username, first_name, last_name, language_code, daily_limit, last_active_at)
     VALUES ($1::bigint, $2, $3, $4, $5,
       COALESCE((SELECT (value_json)::int FROM global_settings WHERE key = 'free_daily_limit'), 5),
       NOW()
     )
     ON CONFLICT (telegram_id) DO UPDATE SET
       username = EXCLUDED.username,
       first_name = EXCLUDED.first_name,
       last_name = EXCLUDED.last_name,
       last_active_at = NOW()
     RETURNING id::text`,
    [String(from.id), from.username ?? null, from.first_name, from.last_name ?? '', from.language_code ?? 'uz']
  );
  return res.rows[0].id;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function maybeSendActiveAd(chatId: number) {
  // Strictly respects global ads_enabled ON/OFF switch from DB/Redis!
  const ad = await getPublicActiveAd();
  if (!ad) return;
  const text = `📢 <b>${escapeHtml(String(ad.title))}</b>\n\n${escapeHtml(String(ad.body_text))}`;
  const buttons = ad.target_url ? [{ text: 'Batafsil →', url: String(ad.target_url) }] : undefined;
  await sendTelegramMessage({ chatId, text, parseMode: 'HTML', buttons });
}

async function handleUpdate(update: TgUpdate) {
  const msg = update.message;
  if (!msg || !msg.from) return;

  const dbUserId = await ensureDbUser(msg.from);
  const text = (msg.text || msg.caption || '').trim();

  if (text.startsWith('/start')) {
    const keyboard: Array<Array<Record<string, unknown>>> = [];
    if (env.PUBLIC_APP_URL && env.PUBLIC_APP_URL.startsWith('https://')) {
      keyboard.push([{ text: '🎬 CineFinder AI ilovasini ochish', web_app: { url: env.PUBLIC_APP_URL } }]);
    }
    keyboard.push([{ text: '👨‍💻 Admin bilan bog‘lanish', url: `https://t.me/${env.ADMIN_TELEGRAM_USERNAME.replace(/^@/, '')}` }]);

    const sent = await callTelegramApi('sendMessage', {
      chat_id: msg.chat.id,
      text: BOT_START_MESSAGE,
      reply_markup: { inline_keyboard: keyboard },
    });
    if (!sent.ok) {
      console.error('[Bot] /start yuborish xatoligi:', sent.error_code, sent.description);
    }
    return;
  }

  if (text.startsWith('/admin_murojaat ') || text.startsWith('/murojaat ')) {
    const body = text.replace(/^\/(admin_murojaat|murojaat)\s+/, '').trim();
    if (body.length >= 3) {
      await createSupportTicket({
        userId: dbUserId,
        telegramId: String(msg.from.id),
        username: msg.from.username,
        fullName: `${msg.from.first_name} ${msg.from.last_name ?? ''}`.trim(),
        category: 'support',
        subject: 'Telegram bot murojaati',
        messageText: body,
      });
      await sendTelegramMessage({
        chatId: msg.chat.id,
        text: '✅ Murojaatingiz qabul qilindi. Admin tez orada javob beradi.',
      });
      return;
    }
  }

  if (text.startsWith('/reklama ')) {
    const body = text.replace(/^\/reklama\s+/, '').trim();
    if (body.length >= 5) {
      await createSupportTicket({
        userId: dbUserId,
        telegramId: String(msg.from.id),
        username: msg.from.username,
        fullName: `${msg.from.first_name} ${msg.from.last_name ?? ''}`.trim(),
        category: 'ad_inquiry',
        subject: 'Reklama bo‘yicha murojaat',
        messageText: body,
      });
      await sendTelegramMessage({
        chatId: msg.chat.id,
        text: '✅ Reklama murojaatingiz yuborildi. Shartlar bo‘yicha @zoirbek7 siz bilan bog‘lanadi.',
      });
      return;
    }
  }

  const modality = msg.photo?.length ? 'image' : msg.video ? 'video' : 'text';
  if (!text && modality === 'text') return;

  let mediaBase64: string | undefined;
  let mimeType: string | undefined;
  let cacheHint: string | undefined;
  let holdingVideoSlot = false;

  try {
    if (modality === 'image' && msg.photo?.length) {
      const optimalPhoto = pickOptimalPhoto(msg.photo);
      cacheHint = optimalPhoto.file_unique_id;
      const hit = await hasCachedMovieMedia('image', cacheHint);
      if (!hit) {
        const downloaded = await downloadTelegramFileAsBase64(optimalPhoto.file_id, 6 * 1024 * 1024);
        if (!downloaded.ok) {
          await sendTelegramMessage({ chatId: msg.chat.id, text: `⚠️ ${downloaded.error || 'Rasmni yuklab bo‘lmadi.'}` });
          return;
        }
        mediaBase64 = downloaded.base64;
        mimeType = downloaded.mimeType;
      }
    } else if (modality === 'video' && msg.video) {
      cacheHint = msg.video.file_unique_id;
      const hit = await hasCachedMovieMedia('video', cacheHint);
      if (!hit) {
        if (activeVideos >= MAX_CONCURRENT_VIDEOS) {
          await sendTelegramMessage({
            chatId: msg.chat.id,
            text: '⏳ Hozir boshqa video tahlil qilinmoqda. 10–15 soniyadan keyin qayta yuboring (yoki rasm/matn yuboring).',
          });
          return;
        }
        activeVideos += 1;
        holdingVideoSlot = true;
        const downloaded = await downloadTelegramFileAsBase64(msg.video.file_id, MAX_VIDEO_BYTES);
        if (!downloaded.ok) {
          await sendTelegramMessage({
            chatId: msg.chat.id,
            text: `⚠️ ${downloaded.error || 'Videoni yuklab bo‘lmadi (maks 10 MB).'}`,
          });
          return;
        }
        mediaBase64 = downloaded.base64;
        mimeType = downloaded.mimeType;
      }
    }

    await sendTelegramMessage({ chatId: msg.chat.id, text: '🔎 Sun’iy intellekt kinoni tahlil qilmoqda...' });

    const result = await performUserMovieSearch({
      dbUserId,
      modality,
      description: text || `${modality === 'image' ? 'Rasm' : 'Video'} yuborildi`,
      mediaBase64,
      mimeType,
      cacheHint,
    });

    if (!result.ok) {
      await sendTelegramMessage({
        chatId: msg.chat.id,
        text: `⚠️ ${result.error || 'So‘rov bajarilmadi.'}`,
      });
      return;
    }

    const s = result.search!;
    const formatAlternatives = () => {
      const alts = result.alternatives ?? [];
      if (alts.length === 0) return '';
      const lines = alts.map((a, i) => {
        const y = a.year ? ` (${a.year})` : '';
        const c = a.confidence !== undefined ? ` — ${a.confidence}%` : '';
        return `${i + 1}. <b>${escapeHtml(a.title)}</b>${y}${c}`;
      });
      return `\n\n🔎 <b>O‘xshash variantlar:</b>\n${lines.join('\n')}`;
    };

    if (s.status === 'found') {
      const titleSafe = escapeHtml(String(s.movie_title || ''));
      const origSafe =
        result.originalTitle && result.originalTitle.toLowerCase() !== String(s.movie_title || '').toLowerCase()
          ? `\n🌐 <b>Original nomi:</b> ${escapeHtml(result.originalTitle)}`
          : '';
      const typeLabel =
        result.mediaType === 'tv'
          ? '\n📺 <b>Turi:</b> Serial'
          : result.mediaType === 'anime'
            ? '\n🎌 <b>Turi:</b> Anime'
            : '';
      const confNum = s.confidence !== null && s.confidence !== undefined ? Number(s.confidence) : null;
      const confLine = confNum !== null && Number.isFinite(confNum) ? `\n📊 <b>Aniqlik:</b> ${Math.round(confNum)}%` : '';
      const explanationRaw = result.explanationUz ? result.explanationUz.trim() : '';
      const altSafe = confNum === null || confNum < 90 ? formatAlternatives() : '';
      const header = `🎬 <b>Topilgan kino:</b> ${titleSafe}${s.movie_year ? ` (${s.movie_year})` : ''}${origSafe}${typeLabel}${confLine}`;

      let caption = header;
      if (explanationRaw && caption.length + 2 + escapeHtml(explanationRaw).length <= 1020) {
        caption += `\n\n${escapeHtml(explanationRaw)}`;
      } else if (explanationRaw) {
        const remaining = 1020 - caption.length - 5;
        if (remaining > 20) {
          let clipped = explanationRaw.slice(0, remaining);
          while (clipped.length > 0 && caption.length + 2 + escapeHtml(clipped).length + 3 > 1020) {
            clipped = clipped.slice(0, -10);
          }
          if (clipped.trim()) caption += `\n\n${escapeHtml(clipped.trim())}...`;
        }
      }
      if (altSafe && caption.length + altSafe.length <= 1020) {
        caption += altSafe;
      }

      if (s.poster_url) {
        const photoRes = await sendTelegramPhoto({ chatId: msg.chat.id, photoUrl: String(s.poster_url), caption, parseMode: 'HTML' });
        if (!photoRes.ok) {
          console.error('[Bot] Poster yuborib bo‘lmadi, matn yuborilmoqda:', photoRes.error);
          await sendTelegramMessage({ chatId: msg.chat.id, text: caption, parseMode: 'HTML' });
        }
      } else {
        const msgRes = await sendTelegramMessage({ chatId: msg.chat.id, text: caption, parseMode: 'HTML' });
        if (!msgRes.ok) {
          console.error('[Bot] Natija xabarini yuborish xatoligi:', msgRes.error);
        }
      }
    } else if (s.status === 'not_found') {
      const altSafe = formatAlternatives();
      const explanationSafe = result.explanationUz ? `\n\n${escapeHtml(result.explanationUz)}` : '';
      const msgText = altSafe
        ? `🤔 Aniq tasdiqlay olmadim, lekin quyidagi variantlarga o‘xshaydi:${explanationSafe}${altSafe}\n\nBoshqa kadr yoki batafsilroq tavsif yuborsangiz aniqroq topaman.`
        : '😔 Afsuski, bu kino aniq topilmadi. Boshqa skrinshot, aktyor/yozuv ko‘ringan kadr yoki batafsilroq tavsif yuboring.';
      await sendTelegramMessage({
        chatId: msg.chat.id,
        text: msgText,
        parseMode: 'HTML',
      });
    } else {
      await sendTelegramMessage({
        chatId: msg.chat.id,
        text: `⚠️ Hozircha AI xizmati javob bermadi (${escapeHtml(String(s.error_message || 'xatolik'))}). Limitingiz qaytarildi.`,
        parseMode: 'HTML',
      });
    }

    await maybeSendActiveAd(msg.chat.id);
  } finally {
    if (holdingVideoSlot) {
      activeVideos = Math.max(0, activeVideos - 1);
    }
  }
}

async function runBot() {
  if (!botTokenConfigured) {
    console.warn('[Bot] TELEGRAM_BOT_TOKEN sozlanmagan. Bot kutish rejimida (API va Mini App ishlashda davom etadi).');
    setInterval(() => undefined, 60_000);
    return;
  }

  console.log('[Bot] CineFinder AI Telegram Bot parallel polling rejimida ishga tushdi...');
  await callTelegramApi('deleteWebhook', { drop_pending_updates: false }).catch(() => undefined);
  const me = await callTelegramApi<{ username: string }>('getMe', {});
  if (me.ok && me.result) {
    console.log(`[Bot] Ulangan bot: @${me.result.username}`);
  } else {
    console.error('[Bot] getMe xatoligi:', me.error_code, me.description);
  }
  let offset = 0;

  while (true) {
    try {
      // Backpressure so memory stays bounded on free-tier containers
      if (activeUpdates >= MAX_CONCURRENT_UPDATES) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }

      const res = await callTelegramApi<TgUpdate[]>(
        'getUpdates',
        {
          offset,
          timeout: 25,
          allowed_updates: ['message'],
        },
        35_000
      );
      if (res.ok && Array.isArray(res.result)) {
        for (const update of res.result) {
          offset = update.update_id + 1;
          activeUpdates += 1;
          void handleUpdate(update)
            .catch((err) => {
              console.error('[Bot] Update xatoligi:', err instanceof Error ? err.message : err);
            })
            .finally(() => {
              activeUpdates = Math.max(0, activeUpdates - 1);
            });
        }
      } else if (!res.ok) {
        console.error('[Bot] getUpdates xatoligi:', res.description);
        await new Promise((r) => setTimeout(r, 4000));
      }
    } catch (err) {
      console.error('[Bot] Polling xatoligi:', err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
}

void runBot();
