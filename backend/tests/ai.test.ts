import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackUserContent,
  buildSearchCacheKey,
  classifyGeminiError,
  extractGeminiResponseText,
  extractJsonObject,
  normalizeParsedMovie,
  parseRetryAfterMs,
  sanitizeMediaBase64,
} from '../src/services/aiService.js';

describe('Gemini response parsing helpers', () => {
  it('filters out Gemini 3.x thought parts and joins text parts', () => {
    const res = extractGeminiResponseText({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [
              { thought: true, text: 'Let me think about this movie...' },
              { text: '{"found":true,"title":"Interstellar","year":2014,"confidence":95}' },
            ],
          },
        },
      ],
    });
    assert.equal(res.finishReason, 'STOP');
    assert.equal(res.text, '{"found":true,"title":"Interstellar","year":2014,"confidence":95}');
  });

  it('captures safety blockReason cleanly', () => {
    const res = extractGeminiResponseText({
      promptFeedback: { blockReason: 'SAFETY' },
      candidates: [],
    });
    assert.equal(res.blockReason, 'SAFETY');
    assert.equal(res.text, '');
  });

  it('extracts JSON wrapped in markdown fences or prose', () => {
    const fenced = '```json\n{"found": true, "title": "Inception", "year": "2010", "confidence": "92%"}\n```';
    const obj = extractJsonObject(fenced);
    assert.ok(obj);
    const movie = normalizeParsedMovie(obj);
    assert.equal(movie.found, true);
    assert.equal(movie.movieTitle, 'Inception');
    assert.equal(movie.movieYear, 2010);
    assert.equal(movie.confidence, 92);

    const prose = 'Mana javob: {"found":false,"explanation_uz":"Topilmadi"} rahmat';
    const obj2 = extractJsonObject(prose);
    assert.ok(obj2);
    assert.equal(normalizeParsedMovie(obj2).found, false);
  });

  it('strips data URI prefix and whitespace from base64 media', () => {
    assert.equal(sanitizeMediaBase64('data:image/jpeg;base64, ab cd\nef '), 'abcdef');
    assert.equal(sanitizeMediaBase64('   '), undefined);
  });

  it('distinguishes daily quota exhaustion from per-minute rate limit', () => {
    const daily = classifyGeminiError(429, '{"error":{"message":"Quota exceeded for GenerateRequestsPerDay"}}');
    assert.equal(daily.code, 'DAILY_QUOTA_EXCEEDED');
    assert.equal(daily.retryable, false);
    assert.equal(daily.switchModel, true);

    const rpm = classifyGeminiError(429, '{"error":{"message":"Rate limit exceeded per minute"}}');
    assert.equal(rpm.code, 'RATE_LIMITED');
    assert.equal(rpm.retryable, true);
    assert.equal(rpm.switchModel, true);

    const badReq = classifyGeminiError(400, '{"error":{"message":"Invalid argument"}}');
    assert.equal(badReq.retryable, false);
    assert.equal(badReq.switchModel, false);
  });

  it('caps Retry-After backoff at 6000 ms', () => {
    assert.equal(parseRetryAfterMs('2'), 2000);
    assert.equal(parseRetryAfterMs('30'), 6000);
    assert.equal(parseRetryAfterMs(null), null);
  });

  it('builds multimodal OpenAI-compatible payloads for image and video fallback', () => {
    assert.equal(
      buildFallbackUserContent({ modality: 'text', description: 'Kino tavsifi' }),
      'Kino tavsifi'
    );
    const img = buildFallbackUserContent({
      modality: 'image',
      description: 'Kino rasmi',
      cleanBase64: 'AAA',
      mimeType: 'image/jpeg',
    });
    assert.deepEqual(img, [
      { type: 'text', text: 'Kino rasmi' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } },
    ]);
    const vid = buildFallbackUserContent({
      modality: 'video',
      description: 'Kino videosi',
      cleanBase64: 'BBB',
      mimeType: 'video/mp4',
    });
    assert.deepEqual(vid, [
      { type: 'text', text: 'Kino videosi' },
      { type: 'video_url', video_url: { url: 'data:video/mp4;base64,BBB' } },
    ]);
  });

  it('builds deterministic cache keys for text, Telegram media hints, and base64 payloads', () => {
    const k1 = buildSearchCacheKey({ modality: 'text', description: '  Interstellar   2014 ' });
    const k2 = buildSearchCacheKey({ modality: 'text', description: 'interstellar 2014' });
    assert.ok(k1 && k1.startsWith('ai:movie:text:'));
    assert.equal(k1, k2);
    assert.equal(buildSearchCacheKey({ modality: 'text', description: 'abc' }), null);

    const imgKey = buildSearchCacheKey({ modality: 'image', description: 'ignored', cacheHint: 'AgACAgIAAxk' });
    assert.ok(imgKey && imgKey.startsWith('ai:movie:image:'));
    assert.equal(
      imgKey,
      buildSearchCacheKey({ modality: 'image', description: 'different caption', cacheHint: 'AgACAgIAAxk' })
    );

    const vidHashKey = buildSearchCacheKey({
      modality: 'video',
      description: 'clip',
      cleanBase64: 'A'.repeat(64),
    });
    assert.ok(vidHashKey && vidHashKey.startsWith('ai:movie:video:'));
  });

  it('rejects low-confidence guesses as unconfirmed and keeps them as alternatives', () => {
    const res = normalizeParsedMovie({
      found: true,
      title: 'Inception',
      original_title: 'Inception',
      year: 2010,
      media_type: 'movie',
      confidence: 35,
      explanation_uz: 'Aniq emas',
      alternatives: [{ title: 'Shutter Island', original_title: 'Shutter Island', year: 2010, confidence: 30 }],
    });
    assert.equal(res.found, false);
    assert.equal(res.movieTitle, undefined);
    assert.equal(res.alternatives?.[0]?.title, 'Inception');
    assert.equal(res.alternatives?.[1]?.title, 'Shutter Island');

    const confident = normalizeParsedMovie({
      found: true,
      title: 'Shum bola',
      original_title: 'Shum bola',
      year: 1978,
      media_type: 'movie',
      confidence: 88,
      alternatives: [
        { title: 'Shum bola', year: 1978, confidence: 88 },
        { title: 'Mahallada duv-duv gap', year: 1960, confidence: 22 },
      ],
    });
    assert.equal(confident.found, true);
    assert.equal(confident.movieTitle, 'Shum bola');
    assert.equal(confident.originalTitle, 'Shum bola');
    assert.equal(confident.mediaType, 'movie');
    assert.equal(confident.alternatives?.length, 1);
    assert.equal(confident.alternatives?.[0]?.title, 'Mahallada duv-duv gap');
  });
});
