import crypto from 'node:crypto';
import {
  env,
  fallbackAiConfigured,
  geminiConfigured,
  geminiFallbackModels,
  tmdbConfigured,
} from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import { cacheDel, cacheGet, cacheSet } from '../cache/redis.js';

export type SearchModality = 'image' | 'video' | 'text';

export interface MovieIdentificationResult {
  found: boolean;
  movieTitle?: string;
  movieYear?: number;
  posterUrl?: string;
  confidence?: number;
  explanationUz?: string;
  providerUsed: string | null;
  latencyMs: number;
  error?: string;
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    finishReason?: string;
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
}

interface ParsedMovieFields {
  found: boolean;
  movieTitle?: string;
  movieYear?: number;
  confidence?: number;
  explanationUz?: string;
}

const MAX_INLINE_BASE64_CHARS = 18_500_000; // ~13.8 MB binary, safely under Gemini's 20 MB request limit
const TEXT_CACHE_TTL_SECONDS = 24 * 60 * 60;

export function sanitizeMediaBase64(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const commaIdx = trimmed.indexOf(',');
  const payload = trimmed.startsWith('data:') && commaIdx !== -1 ? trimmed.slice(commaIdx + 1) : trimmed;
  const compact = payload.replace(/\s+/g, '');
  return compact || undefined;
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // Fall through to brace extraction
  }

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const sliced = JSON.parse(cleaned.slice(start, end + 1));
    if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
      return sliced as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export function extractGeminiResponseText(data: GeminiResponsePayload): {
  text: string;
  finishReason?: string;
  blockReason?: string;
} {
  const blockReason = data.promptFeedback?.blockReason;
  const candidate = data.candidates?.[0];
  const finishReason = candidate?.finishReason;
  const parts = candidate?.content?.parts ?? [];
  // Gemini 3.x models may include thought parts; exclude them so JSON parsing never fails
  const nonThoughtTexts = parts
    .filter((p) => !p.thought && typeof p.text === 'string' && p.text.trim().length > 0)
    .map((p) => p.text!.trim());

  return {
    text: nonThoughtTexts.join('\n').trim(),
    finishReason,
    blockReason,
  };
}

export function normalizeParsedMovie(parsed: Record<string, unknown>): ParsedMovieFields {
  const title = typeof parsed.title === 'string' ? parsed.title.trim() : '';
  const found = Boolean(parsed.found) && title.length > 0;

  let movieYear: number | undefined;
  if (typeof parsed.year === 'number' && Number.isFinite(parsed.year) && parsed.year >= 1888 && parsed.year <= 2100) {
    movieYear = Math.trunc(parsed.year);
  } else if (typeof parsed.year === 'string' && /^\d{4}$/.test(parsed.year.trim())) {
    const y = Number(parsed.year.trim());
    if (y >= 1888 && y <= 2100) movieYear = y;
  }

  let confidence: number | undefined;
  if (typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)) {
    confidence = Math.max(0, Math.min(100, Math.round(parsed.confidence)));
  } else if (typeof parsed.confidence === 'string' && parsed.confidence.trim() !== '') {
    const c = Number(parsed.confidence.trim().replace('%', ''));
    if (Number.isFinite(c)) confidence = Math.max(0, Math.min(100, Math.round(c)));
  }

  const explanationUz =
    typeof parsed.explanation_uz === 'string' && parsed.explanation_uz.trim().length > 0
      ? parsed.explanation_uz.trim()
      : undefined;

  return {
    found,
    movieTitle: title || undefined,
    movieYear,
    confidence,
    explanationUz,
  };
}

export function classifyGeminiError(
  status: number,
  bodyText: string
): { code: string; retryable: boolean; switchModel: boolean } {
  if (status === 429) {
    const isDailyQuota = /perday|per day|daily|quota_exceeded|generate_requests_per_day/i.test(bodyText);
    if (isDailyQuota) {
      return { code: 'DAILY_QUOTA_EXCEEDED', retryable: false, switchModel: true };
    }
    return { code: 'RATE_LIMITED', retryable: true, switchModel: true };
  }
  if (status === 404) {
    return { code: 'MODEL_NOT_FOUND', retryable: false, switchModel: true };
  }
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return { code: `HTTP_${status}`, retryable: true, switchModel: true };
  }
  return { code: `HTTP_${status}`, retryable: false, switchModel: false };
}

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(6000, Math.round(seconds * 1000));
  }
  return null;
}

function extractGoogleApiErrorMessage(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed.error?.message) return parsed.error.message.slice(0, 350);
  } catch {
    // Return raw snippet below
  }
  return raw.slice(0, 350);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function buildSearchCacheKey(input: {
  modality: SearchModality;
  description: string;
  cleanBase64?: string;
  cacheHint?: string;
}): string | null {
  if (input.modality === 'text') {
    const normalized = input.description.toLowerCase().replace(/\s+/g, ' ').trim();
    if (normalized.length < 4) return null;
    const hash = crypto.createHash('sha256').update(normalized).digest('hex');
    return `ai:movie:text:${hash}`;
  }
  const hint = input.cacheHint?.trim();
  if (hint) {
    const hash = crypto.createHash('sha256').update(`tg:${hint}`).digest('hex');
    return `ai:movie:${input.modality}:${hash}`;
  }
  if (input.cleanBase64 && input.cleanBase64.length >= 32) {
    const hash = crypto.createHash('sha256').update(input.cleanBase64).digest('hex');
    return `ai:movie:${input.modality}:${hash}`;
  }
  return null;
}

export async function hasCachedMovieMedia(modality: 'image' | 'video', cacheHint?: string): Promise<boolean> {
  if (!cacheHint?.trim()) return false;
  const key = buildSearchCacheKey({ modality, description: '', cacheHint });
  if (!key) return false;
  const cached = await cacheGet<MovieIdentificationResult>(key);
  return Boolean(cached && cached.found);
}

async function fetchTmdbPoster(title: string, year?: number): Promise<string | null> {
  if (!tmdbConfigured || !title.trim()) return null;
  const normKey = `tmdb:poster:${crypto
    .createHash('sha256')
    .update(`${title.toLowerCase().trim()}:${year ?? ''}`)
    .digest('hex')}`;
  const cached = await cacheGet<{ url: string | null }>(normKey);
  if (cached) return cached.url;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const qs = new URLSearchParams({ api_key: env.TMDB_API_KEY!, query: title.trim() });
    if (year && year > 1900 && year < 2100) qs.set('year', String(year));
    const res = await fetch(`https://api.themoviedb.org/3/search/movie?${qs}`, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: Array<{ poster_path?: string | null }> };
    const posterPath = data.results?.[0]?.poster_path;
    const url = posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : null;
    await cacheSet(normKey, { url }, 7 * 24 * 60 * 60);
    return url;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function logAiCall(entry: {
  providerName: string;
  modelName: string;
  modality: SearchModality | 'healthcheck';
  success: boolean;
  latencyMs: number;
  httpStatus?: number;
  errorCode?: string;
  errorMessage?: string;
}) {
  try {
    await query(
      `INSERT INTO ai_provider_logs (provider_name, model_name, modality, success, latency_ms, http_status, error_code, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        entry.providerName,
        entry.modelName,
        entry.modality,
        entry.success,
        entry.latencyMs,
        entry.httpStatus ?? null,
        entry.errorCode ?? null,
        entry.errorMessage ?? null,
      ]
    );
  } catch (err) {
    console.error('[AI Log] Yozib bo‘lmadi:', err instanceof Error ? err.message : err);
  }
}

export function canFallbackHandle(modality: SearchModality): boolean {
  if (!fallbackAiConfigured) return false;
  if (modality === 'image') return env.FALLBACK_AI_SUPPORTS_IMAGE === 'true';
  if (modality === 'video') return env.FALLBACK_AI_SUPPORTS_VIDEO === 'true';
  return true;
}

async function callGeminiWithModel(
  modelName: string,
  input: {
    modality: SearchModality;
    description: string;
    cleanBase64?: string;
    mimeType?: string;
  }
): Promise<{ result: MovieIdentificationResult; switchModel: boolean }> {
  const prompt = `CineFinder AI kino aniqlagich. Ma'lumot asosida kino/serialni aniqlang. Faqat JSON qaytaring:
{"found":true/false,"title":"Kino nomi","year":2010,"confidence":0-100,"explanation_uz":"Qisqa o'zbekcha izoh"}
Tur: ${input.modality}
Tavsif: ${input.description || 'Media fayl'}`;

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (input.cleanBase64 && input.mimeType) {
    parts.push({
      inline_data: {
        mime_type: input.mimeType,
        data: input.cleanBase64,
      },
    });
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
  const timeoutMs = input.modality === 'video' ? 45_000 : 25_000;
  const maxRetries = env.GEMINI_MAX_RETRIES;

  let lastLatencyMs = 0;
  let lastHttpStatus: number | undefined;
  let lastErrorCode = 'UNKNOWN_ERROR';
  let lastErrorMessage = 'Gemini API javob bermadi';
  let switchModel = true;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY!,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 384,
            responseMimeType: 'application/json',
          },
        }),
        signal: controller.signal,
      });
      lastLatencyMs = Date.now() - start;
      lastHttpStatus = res.status;

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const classified = classifyGeminiError(res.status, errText);
        lastErrorCode = classified.code;
        lastErrorMessage = extractGoogleApiErrorMessage(errText) || `HTTP ${res.status}`;
        switchModel = classified.switchModel;

        if (classified.retryable && attempt < maxRetries) {
          const retryAfter = parseRetryAfterMs(res.headers.get('retry-after'));
          const backoff = retryAfter ?? Math.round(1100 * Math.pow(2, attempt) + Math.random() * 350);
          await sleep(backoff);
          continue;
        }
        break;
      }

      const data = (await res.json()) as GeminiResponsePayload;
      const extracted = extractGeminiResponseText(data);

      if (extracted.blockReason) {
        lastErrorCode = 'SAFETY_BLOCK';
        lastErrorMessage = `Gemini so‘rovni blokladi: ${extracted.blockReason}`;
        switchModel = false;
        break;
      }

      if (!extracted.text) {
        lastErrorCode = extracted.finishReason === 'MAX_TOKENS' ? 'MAX_TOKENS' : 'EMPTY_RESPONSE';
        lastErrorMessage = `Gemini bo‘sh javob qaytardi (${extracted.finishReason || 'unknown'})`;
        if (attempt < 1) {
          await sleep(600);
          continue;
        }
        switchModel = true;
        break;
      }

      const parsed = extractJsonObject(extracted.text);
      if (!parsed) {
        lastErrorCode = 'PARSE_ERROR';
        lastErrorMessage = `JSON tahlil xatoligi: ${extracted.text.slice(0, 180)}`;
        if (attempt < 1) {
          await sleep(500);
          continue;
        }
        switchModel = true;
        break;
      }

      const normalized = normalizeParsedMovie(parsed);
      await logAiCall({
        providerName: 'gemini',
        modelName,
        modality: input.modality,
        success: true,
        latencyMs: lastLatencyMs,
        httpStatus: res.status,
      });

      return {
        result: {
          ...normalized,
          providerUsed: 'gemini',
          latencyMs: lastLatencyMs,
        },
        switchModel: false,
      };
    } catch (err) {
      lastLatencyMs = Date.now() - start;
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastHttpStatus = undefined;
      lastErrorCode = isAbort ? 'TIMEOUT' : 'NETWORK_ERROR';
      lastErrorMessage = isAbort
        ? `Gemini javob vaqti tugadi (${Math.round(timeoutMs / 1000)}s)`
        : err instanceof Error
          ? err.message
          : 'Tarmoq xatoligi';
      switchModel = true;

      if (attempt < maxRetries && !isAbort) {
        await sleep(Math.round(900 * Math.pow(2, attempt) + Math.random() * 250));
        continue;
      }
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  await logAiCall({
    providerName: 'gemini',
    modelName,
    modality: input.modality,
    success: false,
    latencyMs: lastLatencyMs,
    httpStatus: lastHttpStatus,
    errorCode: lastErrorCode,
    errorMessage: lastErrorMessage,
  });

  const friendlyError =
    lastErrorCode === 'DAILY_QUOTA_EXCEEDED'
      ? 'Gemini kunlik limiti tugadi'
      : lastErrorCode === 'RATE_LIMITED'
        ? 'Gemini vaqtincha band (429)'
        : lastErrorCode === 'SAFETY_BLOCK'
          ? 'Kontent xavfsizlik filtri sababli rad etildi'
          : lastErrorCode === 'PARSE_ERROR'
            ? 'Gemini javobini tahlil qilib bo‘lmadi'
            : lastHttpStatus
              ? `Gemini API xatolik (${lastHttpStatus})`
              : lastErrorMessage;

  return {
    result: {
      found: false,
      providerUsed: 'gemini',
      latencyMs: lastLatencyMs,
      error: friendlyError,
    },
    switchModel,
  };
}

async function callGemini(input: {
  modality: SearchModality;
  description: string;
  mediaBase64?: string;
  mimeType?: string;
}): Promise<MovieIdentificationResult> {
  if (!geminiConfigured) {
    return {
      found: false,
      providerUsed: null,
      latencyMs: 0,
      error: 'GEMINI_API_KEY serverda sozlanmagan',
    };
  }

  const cleanBase64 = sanitizeMediaBase64(input.mediaBase64);
  if (cleanBase64 && cleanBase64.length > MAX_INLINE_BASE64_CHARS) {
    return {
      found: false,
      providerUsed: 'gemini',
      latencyMs: 0,
      error: 'Media fayl juda katta (maks 13 MB). Kichikroq rasm yoki video yuboring.',
    };
  }

  const modelsToTry = [env.GEMINI_MODEL.trim(), ...geminiFallbackModels];
  let lastResult: MovieIdentificationResult = {
    found: false,
    providerUsed: 'gemini',
    latencyMs: 0,
    error: 'Gemini API javob bermadi',
  };

  for (const modelName of modelsToTry) {
    const attempt = await callGeminiWithModel(modelName, {
      modality: input.modality,
      description: input.description,
      cleanBase64,
      mimeType: input.mimeType,
    });
    if (!attempt.result.error || !attempt.switchModel) {
      return attempt.result;
    }
    lastResult = attempt.result;
  }

  return lastResult;
}

export function buildFallbackUserContent(input: {
  modality: SearchModality;
  description: string;
  cleanBase64?: string;
  mimeType?: string;
}): unknown {
  if (input.modality === 'image' && input.cleanBase64 && input.mimeType) {
    return [
      { type: 'text', text: input.description || 'Bu rasmdagi kino yoki serialni aniqlang.' },
      { type: 'image_url', image_url: { url: `data:${input.mimeType};base64,${input.cleanBase64}` } },
    ];
  }
  if (input.modality === 'video' && input.cleanBase64 && input.mimeType) {
    return [
      { type: 'text', text: input.description || 'Bu videodagi kino yoki serialni aniqlang.' },
      { type: 'video_url', video_url: { url: `data:${input.mimeType};base64,${input.cleanBase64}` } },
    ];
  }
  return input.description;
}

async function callFallbackProvider(input: {
  modality: SearchModality;
  description: string;
  mediaBase64?: string;
  mimeType?: string;
}): Promise<MovieIdentificationResult> {
  const providerName = env.FALLBACK_AI_NAME || 'fallback_ai';
  const modelName = env.FALLBACK_AI_MODEL || 'unknown';

  // Strict capability check: NEVER send unsupported media to fallback model
  if (!canFallbackHandle(input.modality)) {
    return {
      found: false,
      providerUsed: null,
      latencyMs: 0,
      error: `Zaxira AI provayderi "${input.modality}" turini qo‘llab-quvvatlamaydi yoki sozlanmagan.`,
    };
  }

  const cleanBase64 = sanitizeMediaBase64(input.mediaBase64);
  if (cleanBase64 && cleanBase64.length > MAX_INLINE_BASE64_CHARS) {
    return {
      found: false,
      providerUsed: providerName,
      latencyMs: 0,
      error: 'Media fayl juda katta (maks 13 MB). Kichikroq rasm yoki video yuboring.',
    };
  }

  const userContent = buildFallbackUserContent({
    modality: input.modality,
    description: input.description,
    cleanBase64,
    mimeType: input.mimeType,
  });

  const baseUrl = env.FALLBACK_AI_BASE_URL!.replace(/\/$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const timeoutMs = input.modality === 'video' ? 45_000 : 25_000;
  let lastLatencyMs = 0;
  let lastHttpStatus: number | undefined;
  let lastErrorCode = 'NETWORK_ERROR';
  let lastErrorMessage = 'Zaxira AI xatoligi';

  for (let attempt = 0; attempt <= 1; attempt++) {
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.FALLBACK_AI_API_KEY}`,
        },
        body: JSON.stringify({
          model: modelName,
          messages: [
            {
              role: 'system',
              content:
                'Siz CineFinder AI. Kino nomini aniqlang va faqat JSON qaytaring: {"found":bool,"title":string,"year":number,"confidence":number,"explanation_uz":string}',
            },
            { role: 'user', content: userContent },
          ],
          temperature: 0.2,
          max_tokens: 300,
        }),
        signal: controller.signal,
      });
      lastLatencyMs = Date.now() - start;
      lastHttpStatus = res.status;

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        lastErrorCode = res.status === 429 ? 'RATE_LIMITED' : `HTTP_${res.status}`;
        lastErrorMessage = errText.slice(0, 350) || `HTTP ${res.status}`;
        if ((res.status === 429 || res.status >= 500) && attempt < 1) {
          await sleep(1000);
          continue;
        }
        break;
      }

      const data = (await res.json()) as {
        error?: { message?: string; code?: number | string };
        choices?: Array<{
          message?: { content?: string };
          error?: { message?: string };
        }>;
      };
      const bodyError = data.error?.message || data.choices?.[0]?.error?.message;
      if (bodyError) {
        lastErrorCode = 'PROVIDER_ERROR';
        lastErrorMessage = String(bodyError).slice(0, 350);
        break;
      }
      const content = data.choices?.[0]?.message?.content ?? '';
      const parsed = extractJsonObject(content);
      if (!parsed) {
        lastErrorCode = 'PARSE_ERROR';
        lastErrorMessage = `Zaxira AI JSON xatosi: ${content.slice(0, 180)}`;
        break;
      }

      const normalized = normalizeParsedMovie(parsed);
      await logAiCall({
        providerName,
        modelName,
        modality: input.modality,
        success: true,
        latencyMs: lastLatencyMs,
        httpStatus: res.status,
      });

      return {
        ...normalized,
        providerUsed: providerName,
        latencyMs: lastLatencyMs,
      };
    } catch (err) {
      lastLatencyMs = Date.now() - start;
      lastHttpStatus = undefined;
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastErrorCode = isAbort ? 'TIMEOUT' : 'NETWORK_ERROR';
      lastErrorMessage = err instanceof Error ? err.message : 'Zaxira AI xatoligi';
      if (!isAbort && attempt < 1) {
        await sleep(800);
        continue;
      }
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  await logAiCall({
    providerName,
    modelName,
    modality: input.modality,
    success: false,
    latencyMs: lastLatencyMs,
    httpStatus: lastHttpStatus,
    errorCode: lastErrorCode,
    errorMessage: lastErrorMessage,
  });

  return {
    found: false,
    providerUsed: providerName,
    latencyMs: lastLatencyMs,
    error: lastHttpStatus ? `Zaxira AI xatoligi (${lastHttpStatus})` : lastErrorMessage,
  };
}

/**
 * Performs a real quota-checked movie search and persists it in PostgreSQL.
 */
export async function performUserMovieSearch(input: {
  dbUserId: string;
  modality: SearchModality;
  description: string;
  mediaBase64?: string;
  mimeType?: string;
  cacheHint?: string;
}) {
  // Atomically check and reserve 1 search credit (daily quota first, then extra credits)
  const quotaCheck = await withTransaction(async (client) => {
    const userRes = await client.query<{
      daily_limit: number;
      daily_used: number;
      daily_reset_date: string;
      extra_credits: number;
      is_blocked: boolean;
    }>(
      `SELECT daily_limit, daily_used, daily_reset_date::text, extra_credits, is_blocked
       FROM users WHERE id = $1::bigint FOR UPDATE`,
      [input.dbUserId]
    );
    const u = userRes.rows[0];
    if (!u) throw new Error('Foydalanuvchi topilmadi');
    if (u.is_blocked) return { allowed: false, reason: 'Akkauntingiz bloklangan.' };

    const today = new Date().toISOString().slice(0, 10);
    const usedToday = u.daily_reset_date < today ? 0 : u.daily_used;

    if (usedToday < u.daily_limit) {
      await client.query(
        `UPDATE users SET daily_used = $2, daily_reset_date = CURRENT_DATE, last_active_at = NOW() WHERE id = $1::bigint`,
        [input.dbUserId, usedToday + 1]
      );
      return { allowed: true, consumed: 'daily' as const };
    }
    if (u.extra_credits > 0) {
      await client.query(
        `UPDATE users SET extra_credits = extra_credits - 1, last_active_at = NOW() WHERE id = $1::bigint`,
        [input.dbUserId]
      );
      return { allowed: true, consumed: 'extra' as const };
    }
    return {
      allowed: false,
      reason: 'Bugungi qidiruv limitingiz tugadi. Qo‘shimcha qidiruv yoki Premium obuna xarid qilishingiz mumkin.',
    };
  });

  if (!quotaCheck.allowed) {
    return { ok: false, code: 'quota_exceeded', error: quotaCheck.reason };
  }

  let result: MovieIdentificationResult = {
    found: false,
    providerUsed: null,
    latencyMs: 0,
    error: 'AI xizmati hali sozlanmagan (GEMINI_API_KEY kerak)',
  };

  // Save API quota by caching identical successful text, image, and video searches for 24h in Redis
  const cleanBase64 = sanitizeMediaBase64(input.mediaBase64);
  const searchCacheKey = buildSearchCacheKey({
    modality: input.modality,
    description: input.description,
    cleanBase64,
    cacheHint: input.cacheHint,
  });
  let cachedResult = searchCacheKey ? await cacheGet<MovieIdentificationResult>(searchCacheKey) : null;

  // Fallback to PostgreSQL for repeated text searches if Redis missed/evicted
  if ((!cachedResult || !cachedResult.found) && input.modality === 'text' && input.description.trim().length >= 4) {
    try {
      const dbHit = await query<{
        movie_title: string;
        movie_year: number | null;
        poster_url: string | null;
        confidence: string | null;
        ai_provider: string | null;
      }>(
        `SELECT movie_title, movie_year, poster_url, confidence::text, ai_provider
         FROM movie_searches
         WHERE search_type = 'text'
           AND status = 'found'
           AND movie_title IS NOT NULL
           AND LOWER(TRIM(query_summary)) = LOWER(TRIM($1))
           AND (confidence IS NULL OR confidence >= 50)
         ORDER BY created_at DESC
         LIMIT 1`,
        [input.description.slice(0, 500)]
      );
      const row = dbHit.rows[0];
      if (row?.movie_title) {
        cachedResult = {
          found: true,
          movieTitle: row.movie_title,
          movieYear: row.movie_year ?? undefined,
          posterUrl: row.poster_url ?? undefined,
          confidence: row.confidence ? Math.round(Number(row.confidence)) : undefined,
          providerUsed: row.ai_provider ?? 'cache',
          latencyMs: 1,
        };
        if (searchCacheKey) {
          await cacheSet(searchCacheKey, cachedResult, TEXT_CACHE_TTL_SECONDS);
        }
      }
    } catch {
      // Non-fatal: continue to AI provider
    }
  }

  if (cachedResult && cachedResult.found) {
    result = { ...cachedResult, latencyMs: 1 };
  } else if (geminiConfigured) {
    result = await callGemini(input);
    // Only route to external fallback if Gemini failed AND fallback supports the exact modality
    if (!result.found && result.error && canFallbackHandle(input.modality)) {
      result = await callFallbackProvider(input);
    }
    if (searchCacheKey && result.found && result.movieTitle) {
      await cacheSet(searchCacheKey, result, TEXT_CACHE_TTL_SECONDS);
    }
  } else if (canFallbackHandle(input.modality)) {
    result = await callFallbackProvider(input);
    if (searchCacheKey && result.found && result.movieTitle) {
      await cacheSet(searchCacheKey, result, TEXT_CACHE_TTL_SECONDS);
    }
  }

  const posterUrl =
    result.posterUrl ||
    (result.found && result.movieTitle ? await fetchTmdbPoster(result.movieTitle, result.movieYear) : null);

  const status = result.found ? 'found' : result.error ? 'failed' : 'not_found';

  const insertRes = await query(
    `INSERT INTO movie_searches
       (user_id, search_type, query_summary, movie_title, movie_year, poster_url, confidence, status, ai_provider, ai_latency_ms, error_message)
     VALUES ($1::bigint, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id::text, search_type, query_summary, movie_title, movie_year, poster_url, confidence, status, ai_provider, ai_latency_ms, error_message, created_at`,
    [
      input.dbUserId,
      input.modality,
      input.description.slice(0, 500),
      result.movieTitle ?? null,
      result.movieYear ?? null,
      posterUrl,
      result.confidence ?? null,
      status,
      result.providerUsed,
      result.latencyMs,
      result.error ?? null,
    ]
  );

  // Refund credit honestly if AI service wasn't configured or failed with server error
  if (status === 'failed') {
    if (quotaCheck.consumed === 'daily') {
      await query(`UPDATE users SET daily_used = GREATEST(0, daily_used - 1) WHERE id = $1::bigint`, [input.dbUserId]);
    } else {
      await query(`UPDATE users SET extra_credits = extra_credits + 1 WHERE id = $1::bigint`, [input.dbUserId]);
    }
  }

  await Promise.all([
    cacheDel('stats:dashboard:daily'),
    cacheDel('stats:dashboard:weekly'),
    cacheDel('stats:dashboard:monthly'),
  ]);

  return {
    ok: true,
    search: insertRes.rows[0],
    explanationUz: result.explanationUz ?? null,
    creditRefunded: status === 'failed',
  };
}

export async function runGeminiHealthCheck() {
  const start = Date.now();
  if (!geminiConfigured) {
    return {
      ok: false,
      status: 'not_configured' as const,
      latencyMs: 0,
      error: 'GEMINI_API_KEY muhit o‘zgaruvchisi belgilanmagan.',
    };
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'x-goog-api-key': env.GEMINI_API_KEY! },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    const ok = res.ok;
    const errRaw = ok ? '' : await res.text().catch(() => '');
    const errText = ok ? undefined : extractGoogleApiErrorMessage(errRaw).slice(0, 250);
    await logAiCall({
      providerName: 'gemini',
      modelName: env.GEMINI_MODEL,
      modality: 'healthcheck',
      success: ok,
      latencyMs,
      httpStatus: res.status,
      errorCode: ok ? undefined : `HTTP_${res.status}`,
      errorMessage: errText,
    });
    return {
      ok,
      status: ok ? ('healthy' as const) : ('error' as const),
      httpStatus: res.status,
      latencyMs,
      error: ok ? null : errText || `HTTP ${res.status}`,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'Tarmoq xatoligi';
    await logAiCall({
      providerName: 'gemini',
      modelName: env.GEMINI_MODEL,
      modality: 'healthcheck',
      success: false,
      latencyMs,
      errorCode: 'NETWORK_ERROR',
      errorMessage: msg,
    });
    return { ok: false, status: 'down' as const, latencyMs, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

export async function getAiMonitoringOverview() {
  const [dailyStatsRes, lastHealthRes, recentErrorsRes, settingsRes] = await Promise.all([
    query<{
      provider_name: string;
      total_calls: string;
      success_calls: string;
      failed_calls: string;
      avg_latency_ms: string;
      last_call_at: string;
    }>(
      `SELECT
         provider_name,
         COUNT(*)::text AS total_calls,
         COUNT(*) FILTER (WHERE success = TRUE)::text AS success_calls,
         COUNT(*) FILTER (WHERE success = FALSE)::text AS failed_calls,
         COALESCE(AVG(latency_ms), 0)::int::text AS avg_latency_ms,
         MAX(created_at)::text AS last_call_at
       FROM ai_provider_logs
       WHERE created_at >= CURRENT_DATE
         AND modality <> 'healthcheck'
       GROUP BY provider_name`
    ),
    query<{
      provider_name: string;
      last_success: boolean;
      last_call_at: string;
    }>(
      `SELECT DISTINCT ON (provider_name)
         provider_name,
         success AS last_success,
         created_at::text AS last_call_at
       FROM ai_provider_logs
       WHERE created_at >= CURRENT_DATE
       ORDER BY provider_name, created_at DESC`
    ),
    query(
      `SELECT id::text, provider_name, model_name, modality, http_status, error_code, error_message, latency_ms, created_at
       FROM ai_provider_logs
       WHERE success = FALSE
       ORDER BY created_at DESC
       LIMIT 20`
    ),
    query<{ value_json: number }>(`SELECT value_json FROM global_settings WHERE key = 'ai_daily_warn_threshold'`),
  ]);

  const warnThreshold = Number(settingsRes.rows[0]?.value_json ?? 0.8);
  const geminiStats = dailyStatsRes.rows.find((r) => r.provider_name === 'gemini');
  const geminiLast = lastHealthRes.rows.find((r) => r.provider_name === 'gemini');
  const fallbackName = env.FALLBACK_AI_NAME || 'fallback_ai';
  const fallbackStats = dailyStatsRes.rows.find((r) => r.provider_name === fallbackName);
  const fallbackLast = lastHealthRes.rows.find((r) => r.provider_name === fallbackName);

  const geminiCallsToday = Number(geminiStats?.total_calls ?? 0);
  const geminiErrorsToday = Number(geminiStats?.failed_calls ?? 0);
  const quotaRatio = env.GEMINI_DAILY_QUOTA_LIMIT > 0 ? geminiCallsToday / env.GEMINI_DAILY_QUOTA_LIMIT : 0;

  const geminiStatus = !geminiConfigured
    ? 'not_configured'
    : geminiLast
      ? geminiLast.last_success
        ? 'healthy'
        : 'error'
      : 'configured_idle';

  const fallbackStatus = !fallbackAiConfigured
    ? 'not_configured'
    : fallbackLast
      ? fallbackLast.last_success
        ? 'healthy'
        : 'error'
      : 'configured_idle';

  const alerts: Array<{ level: 'critical' | 'warning' | 'info'; messageUz: string }> = [];
  if (!geminiConfigured && !fallbackAiConfigured) {
    alerts.push({
      level: 'critical',
      messageUz: 'Hech qanday AI provayder sozlanmagan. GEMINI_API_KEY muhit o‘zgaruvchisini serverga qo‘shing.',
    });
  } else if (
    (geminiStatus === 'error' || geminiStatus === 'not_configured') &&
    (fallbackStatus === 'error' || fallbackStatus === 'not_configured')
  ) {
    alerts.push({
      level: 'critical',
      messageUz: 'DIQQAT: Barcha AI xizmatlari ishlamayapti! Kino qidiruvlari vaqtincha to‘xtagan.',
    });
  }
  if (geminiConfigured && quotaRatio >= warnThreshold) {
    alerts.push({
      level: quotaRatio >= 1 ? 'critical' : 'warning',
      messageUz: `Gemini kunlik limiti ${Math.round(quotaRatio * 100)}% ga yetdi (${geminiCallsToday} / ${env.GEMINI_DAILY_QUOTA_LIMIT}).`,
    });
  }
  if (geminiConfigured && geminiCallsToday >= 5 && geminiErrorsToday / geminiCallsToday >= 0.3) {
    alerts.push({
      level: 'warning',
      messageUz: `Gemini xatolik darajasi yuqori: ${geminiCallsToday} ta so‘rovdan ${geminiErrorsToday} tasi xato (${Math.round((geminiErrorsToday / geminiCallsToday) * 100)}%).`,
    });
  }

  return {
    providers: [
      {
        name: 'gemini',
        displayName: 'Google Gemini API (Asosiy)',
        model: env.GEMINI_MODEL,
        configured: geminiConfigured,
        status: geminiStatus,
        capabilities: ['image', 'video', 'text'],
        dailyRequests: geminiCallsToday,
        dailyQuotaLimit: env.GEMINI_DAILY_QUOTA_LIMIT,
        quotaUsagePercent: Number((quotaRatio * 100).toFixed(1)),
        successCount: Number(geminiStats?.success_calls ?? 0),
        errorCount: geminiErrorsToday,
        avgLatencyMs: Number(geminiStats?.avg_latency_ms ?? 0),
        lastCallAt: geminiStats?.last_call_at ?? geminiLast?.last_call_at ?? null,
      },
      {
        name: fallbackName,
        displayName: env.FALLBACK_AI_NAME ? `${env.FALLBACK_AI_NAME} (Zaxira)` : 'Zaxira AI provayder',
        model: env.FALLBACK_AI_MODEL || null,
        configured: fallbackAiConfigured,
        status: fallbackStatus,
        capabilities: [
          'text',
          ...(env.FALLBACK_AI_SUPPORTS_IMAGE === 'true' ? ['image'] : []),
          ...(env.FALLBACK_AI_SUPPORTS_VIDEO === 'true' ? ['video'] : []),
        ],
        dailyRequests: Number(fallbackStats?.total_calls ?? 0),
        dailyQuotaLimit: null,
        quotaUsagePercent: null,
        successCount: Number(fallbackStats?.success_calls ?? 0),
        errorCount: Number(fallbackStats?.failed_calls ?? 0),
        avgLatencyMs: Number(fallbackStats?.avg_latency_ms ?? 0),
        lastCallAt: fallbackStats?.last_call_at ?? fallbackLast?.last_call_at ?? null,
      },
    ],
    alerts,
    recentErrors: recentErrorsRes.rows,
  };
}
