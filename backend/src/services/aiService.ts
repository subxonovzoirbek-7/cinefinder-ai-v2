import { env, fallbackAiConfigured, geminiConfigured, tmdbConfigured } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import { cacheDel } from '../cache/redis.js';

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

async function fetchTmdbPoster(title: string, year?: number): Promise<string | null> {
  if (!tmdbConfigured || !title.trim()) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const qs = new URLSearchParams({ api_key: env.TMDB_API_KEY!, query: title.trim() });
    if (year && year > 1900 && year < 2100) qs.set('year', String(year));
    const res = await fetch(`https://api.themoviedb.org/3/search/movie?${qs}`, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: Array<{ poster_path?: string | null }> };
    const posterPath = data.results?.[0]?.poster_path;
    return posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : null;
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

async function callGemini(input: {
  modality: SearchModality;
  description: string;
  mediaBase64?: string;
  mimeType?: string;
}): Promise<MovieIdentificationResult> {
  const start = Date.now();
  if (!geminiConfigured) {
    return {
      found: false,
      providerUsed: null,
      latencyMs: 0,
      error: 'GEMINI_API_KEY serverda sozlanmagan',
    };
  }

  const prompt = `Siz CineFinder AI kino aniqlash tizimisiz. Foydalanuvchi yuborgan ma'lumot asosida qaysi kino yoki serial ekanini aniqlang.
Javobni faqat quyidagi JSON formatda qaytaring (boshqa matn yozmang):
{"found": true/false, "title": "Kino nomi", "year": 2010, "confidence": 0-100, "explanation_uz": "Qisqa o'zbekcha izoh"}

So'rov turi: ${input.modality}
Tavsif: ${input.description || 'Media fayl yuborildi'}`;

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (input.mediaBase64 && input.mimeType) {
    parts.push({
      inline_data: {
        mime_type: input.mimeType,
        data: input.mediaBase64,
      },
    });
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY!,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      await logAiCall({
        providerName: 'gemini',
        modelName: env.GEMINI_MODEL,
        modality: input.modality,
        success: false,
        latencyMs,
        httpStatus: res.status,
        errorCode: res.status === 429 ? 'QUOTA_EXCEEDED' : `HTTP_${res.status}`,
        errorMessage: errText.slice(0, 400),
      });
      return {
        found: false,
        providerUsed: 'gemini',
        latencyMs,
        error: `Gemini API xatolik (${res.status})`,
      };
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    await logAiCall({
      providerName: 'gemini',
      modelName: env.GEMINI_MODEL,
      modality: input.modality,
      success: true,
      latencyMs,
      httpStatus: res.status,
    });

    try {
      const parsed = JSON.parse(rawText) as {
        found?: boolean;
        title?: string;
        year?: number;
        confidence?: number;
        explanation_uz?: string;
      };
      return {
        found: Boolean(parsed.found && parsed.title),
        movieTitle: parsed.title || undefined,
        movieYear: typeof parsed.year === 'number' ? parsed.year : undefined,
        confidence: typeof parsed.confidence === 'number' ? parsed.confidence : undefined,
        explanationUz: parsed.explanation_uz || undefined,
        providerUsed: 'gemini',
        latencyMs,
      };
    } catch {
      return {
        found: false,
        providerUsed: 'gemini',
        latencyMs,
        error: 'Gemini javobini tahlil qilib bo‘lmadi',
      };
    }
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'Tarmoq xatoligi';
    await logAiCall({
      providerName: 'gemini',
      modelName: env.GEMINI_MODEL,
      modality: input.modality,
      success: false,
      latencyMs,
      errorCode: 'NETWORK_ERROR',
      errorMessage: msg,
    });
    return { found: false, providerUsed: 'gemini', latencyMs, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function callFallbackProvider(input: {
  modality: SearchModality;
  description: string;
}): Promise<MovieIdentificationResult> {
  const start = Date.now();
  const providerName = env.FALLBACK_AI_NAME || 'fallback_ai';

  // Strict capability check: NEVER send image/video to a text-only fallback model
  if (!canFallbackHandle(input.modality)) {
    return {
      found: false,
      providerUsed: null,
      latencyMs: 0,
      error: `Zaxira AI provayderi "${input.modality}" turini qo‘llab-quvvatlamaydi yoki sozlanmagan.`,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const endpoint = `${env.FALLBACK_AI_BASE_URL!.replace(/\/$/, '')}/chat/completions`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.FALLBACK_AI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.FALLBACK_AI_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'Siz CineFinder AI. Kino nomini aniqlang va faqat JSON qaytaring: {"found":bool,"title":string,"year":number,"confidence":number,"explanation_uz":string}',
          },
          { role: 'user', content: input.description },
        ],
        temperature: 0.2,
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      await logAiCall({
        providerName,
        modelName: env.FALLBACK_AI_MODEL || 'unknown',
        modality: input.modality,
        success: false,
        latencyMs,
        httpStatus: res.status,
        errorCode: `HTTP_${res.status}`,
        errorMessage: errText.slice(0, 400),
      });
      return { found: false, providerUsed: providerName, latencyMs, error: `Zaxira AI xatoligi (${res.status})` };
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content ?? '';
    await logAiCall({
      providerName,
      modelName: env.FALLBACK_AI_MODEL || 'unknown',
      modality: input.modality,
      success: true,
      latencyMs,
      httpStatus: res.status,
    });
    const parsed = JSON.parse(content) as {
      found?: boolean;
      title?: string;
      year?: number;
      confidence?: number;
      explanation_uz?: string;
    };
    return {
      found: Boolean(parsed.found && parsed.title),
      movieTitle: parsed.title,
      movieYear: parsed.year,
      confidence: parsed.confidence,
      explanationUz: parsed.explanation_uz,
      providerUsed: providerName,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'Zaxira AI xatoligi';
    await logAiCall({
      providerName,
      modelName: env.FALLBACK_AI_MODEL || 'unknown',
      modality: input.modality,
      success: false,
      latencyMs,
      errorCode: 'NETWORK_ERROR',
      errorMessage: msg,
    });
    return { found: false, providerUsed: providerName, latencyMs, error: msg };
  } finally {
    clearTimeout(timer);
  }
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

  if (geminiConfigured) {
    result = await callGemini(input);
    // Only route to fallback if Gemini failed AND fallback supports the exact modality!
    if (!result.found && result.error && canFallbackHandle(input.modality)) {
      result = await callFallbackProvider({ modality: input.modality, description: input.description });
    }
  } else if (canFallbackHandle(input.modality)) {
    result = await callFallbackProvider({ modality: input.modality, description: input.description });
  }

  const posterUrl =
    result.found && result.movieTitle ? await fetchTmdbPoster(result.movieTitle, result.movieYear) : null;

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
    const errText = ok ? undefined : (await res.text().catch(() => '')).slice(0, 250);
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
  const [dailyStatsRes, recentErrorsRes, settingsRes] = await Promise.all([
    query<{
      provider_name: string;
      total_calls: string;
      success_calls: string;
      failed_calls: string;
      avg_latency_ms: string;
      last_call_at: string;
      last_success: boolean;
    }>(
      `SELECT
         provider_name,
         COUNT(*)::text AS total_calls,
         COUNT(*) FILTER (WHERE success = TRUE)::text AS success_calls,
         COUNT(*) FILTER (WHERE success = FALSE)::text AS failed_calls,
         COALESCE(AVG(latency_ms), 0)::int::text AS avg_latency_ms,
         MAX(created_at)::text AS last_call_at,
         (SELECT success FROM ai_provider_logs l2 WHERE l2.provider_name = l1.provider_name ORDER BY created_at DESC LIMIT 1) AS last_success
       FROM ai_provider_logs l1
       WHERE created_at >= CURRENT_DATE
       GROUP BY provider_name`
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
  const fallbackName = env.FALLBACK_AI_NAME || 'fallback_ai';
  const fallbackStats = dailyStatsRes.rows.find((r) => r.provider_name === fallbackName);

  const geminiCallsToday = Number(geminiStats?.total_calls ?? 0);
  const quotaRatio = env.GEMINI_DAILY_QUOTA_LIMIT > 0 ? geminiCallsToday / env.GEMINI_DAILY_QUOTA_LIMIT : 0;

  const geminiStatus = !geminiConfigured
    ? 'not_configured'
    : geminiStats
      ? geminiStats.last_success
        ? 'healthy'
        : 'error'
      : 'configured_idle';

  const fallbackStatus = !fallbackAiConfigured
    ? 'not_configured'
    : fallbackStats
      ? fallbackStats.last_success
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
        errorCount: Number(geminiStats?.failed_calls ?? 0),
        avgLatencyMs: Number(geminiStats?.avg_latency_ms ?? 0),
        lastCallAt: geminiStats?.last_call_at ?? null,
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
        lastCallAt: fallbackStats?.last_call_at ?? null,
      },
    ],
    alerts,
    recentErrors: recentErrorsRes.rows,
  };
}
