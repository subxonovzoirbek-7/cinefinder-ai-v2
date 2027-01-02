import { env, tmdbConfigured } from '../config/env.js';

export type MovieMediaType = 'movie' | 'tv' | 'anime' | 'unknown';

export interface PosterLookupResult {
  posterUrl: string | null;
  matchedTitle?: string;
  matchedYear?: number;
  source: 'tmdb' | 'imdb' | 'tvmaze' | 'wikipedia' | null;
}

function normalizeTitle(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0400-\u04ff]+/g, ' ')
    .trim();
}

function titleSimilarity(a: string, b: string): number {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.85;
  const wordsA = new Set(na.split(' '));
  const wordsB = new Set(nb.split(' '));
  let overlap = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) overlap += 1;
  }
  const union = new Set([...wordsA, ...wordsB]).size;
  return union > 0 ? overlap / union : 0;
}

function scoreCandidate(
  queryTitles: string[],
  candidateTitle: string,
  targetYear?: number,
  candidateYear?: number,
  expectedType?: MovieMediaType,
  candidateType?: string
): number {
  let bestTitleScore = 0;
  for (const qt of queryTitles) {
    if (!qt) continue;
    const s = titleSimilarity(qt, candidateTitle);
    if (s > bestTitleScore) bestTitleScore = s;
  }

  let score = bestTitleScore * 70;

  if (targetYear && candidateYear) {
    const diff = Math.abs(targetYear - candidateYear);
    if (diff === 0) score += 25;
    else if (diff === 1) score += 18;
    else if (diff <= 3) score += 6;
    else score -= 18;
  }

  if (expectedType && candidateType) {
    const ct = candidateType.toLowerCase();
    const isSeries = ct.includes('tv') || ct.includes('series');
    const isMovie = ct === 'movie' || ct === 'feature' || ct === 'tvmovie';
    if ((expectedType === 'tv' || expectedType === 'anime') && isSeries) score += 8;
    else if (expectedType === 'movie' && isMovie) score += 8;
    else if (expectedType === 'movie' && isSeries) score -= 8;
  }

  return score;
}

function optimizeAmazonPosterUrl(rawUrl: string): string {
  // Resize huge Amazon posters (3000x4500) to crisp 600px wide JPEGs (~60-130 KB)
  // so Telegram sendPhoto and Mini App load rapidly without exceeding size caps.
  return rawUrl.replace(/\._V1_.*\.jpg$/i, '._V1_UX600_.jpg');
}

async function fetchJsonWithTimeout<T>(url: string, headers: Record<string, string> = {}, timeoutMs = 5500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchTmdb(
  queryTitles: string[],
  year?: number,
  mediaType?: MovieMediaType
): Promise<PosterLookupResult | null> {
  if (!tmdbConfigured) return null;
  const searchQuery = queryTitles[0];
  if (!searchQuery) return null;

  const qs = new URLSearchParams({
    api_key: env.TMDB_API_KEY!,
    query: searchQuery,
    include_adult: 'false',
  });
  const data = await fetchJsonWithTimeout<{
    results?: Array<{
      media_type?: string;
      title?: string;
      original_title?: string;
      name?: string;
      original_name?: string;
      release_date?: string;
      first_air_date?: string;
      poster_path?: string | null;
    }>;
  }>(`https://api.themoviedb.org/3/search/multi?${qs}`);

  const candidates = (data?.results ?? []).filter(
    (r) => (r.media_type === 'movie' || r.media_type === 'tv') && Boolean(r.poster_path)
  );
  if (candidates.length === 0) return null;

  let best: { score: number; item: (typeof candidates)[number]; title: string; year?: number } | null = null;
  for (const item of candidates) {
    const title = item.title || item.name || item.original_title || item.original_name || '';
    const orig = item.original_title || item.original_name || '';
    const dateStr = item.release_date || item.first_air_date || '';
    const candYear = dateStr.length >= 4 ? Number(dateStr.slice(0, 4)) : undefined;
    const score = Math.max(
      scoreCandidate(queryTitles, title, year, candYear, mediaType, item.media_type),
      orig ? scoreCandidate(queryTitles, orig, year, candYear, mediaType, item.media_type) : 0
    );
    if (!best || score > best.score) {
      best = { score, item, title, year: candYear };
    }
  }

  if (!best || best.score < 35 || !best.item.poster_path) return null;
  return {
    posterUrl: `https://image.tmdb.org/t/p/w500${best.item.poster_path}`,
    matchedTitle: best.title,
    matchedYear: best.year,
    source: 'tmdb',
  };
}

async function searchImdbSuggestion(
  queryTitles: string[],
  year?: number,
  mediaType?: MovieMediaType
): Promise<PosterLookupResult | null> {
  const uniqueQueries = Array.from(new Set(queryTitles.map((t) => t.trim()).filter(Boolean)));
  let best: { score: number; img: string; title: string; year?: number } | null = null;

  for (const q of uniqueQueries) {
    const encoded = encodeURIComponent(q);
    const data = await fetchJsonWithTimeout<{
      d?: Array<{
        l?: string;
        y?: number;
        qid?: string;
        i?: { imageUrl?: string };
      }>;
    }>(`https://v3.sg.media-imdb.com/suggestion/x/${encoded}.json`, {
      'User-Agent': 'Mozilla/5.0 CineFinderAI/1.0',
    });

    const items = data?.d ?? [];
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const qid = (item.qid || '').toLowerCase();
      // Ignore actors, companies, video games, soundtracks
      if (qid && !['movie', 'tvseries', 'tvminiseries', 'tvmovie', 'tvspecial', 'short', 'video'].includes(qid)) {
        continue;
      }
      const rawImg = item.i?.imageUrl;
      if (!rawImg || !item.l) continue;

      let score = scoreCandidate(queryTitles, item.l, year, item.y, mediaType, qid);
      // IMDb's suggestion API indexes localized/alternate titles (e.g. Uzbek "Shum bola" -> "The Mischievous Boy").
      // If it's the #1 hit AND the release year aligns within ±1 year, boost its match confidence safely.
      if (idx === 0 && year && item.y && Math.abs(year - item.y) <= 1 && score < 55) {
        score = 55;
      }
      if (!best || score > best.score) {
        best = { score, img: optimizeAmazonPosterUrl(rawImg), title: item.l, year: item.y };
      }
    }

    if (best && best.score >= 78) break;
  }

  // Only return a poster if it genuinely matches the identified title/year
  // (or if we searched an exact localized title like Uzbek "Shum bola" whose English IMDb name differs,
  // allow exact year match from top suggestion when year matches strictly).
  if (!best) return null;
  if (best.score < 32 && !(year && best.year === year)) return null;

  return {
    posterUrl: best.img,
    matchedTitle: best.title,
    matchedYear: best.year,
    source: 'imdb',
  };
}

async function searchTvMaze(
  queryTitles: string[],
  year?: number
): Promise<PosterLookupResult | null> {
  const q = queryTitles[0];
  if (!q) return null;
  const data = await fetchJsonWithTimeout<
    Array<{
      show?: {
        name?: string;
        premiered?: string;
        image?: { original?: string; medium?: string };
      };
    }>
  >(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`);

  let best: { score: number; img: string; title: string; year?: number } | null = null;
  for (const row of data ?? []) {
    const show = row.show;
    const img = show?.image?.original || show?.image?.medium;
    if (!show?.name || !img) continue;
    const candYear = show.premiered && show.premiered.length >= 4 ? Number(show.premiered.slice(0, 4)) : undefined;
    const score = scoreCandidate(queryTitles, show.name, year, candYear, 'tv', 'tvSeries');
    if (!best || score > best.score) {
      best = { score, img, title: show.name, year: candYear };
    }
  }
  if (!best || best.score < 35) return null;
  return {
    posterUrl: best.img,
    matchedTitle: best.title,
    matchedYear: best.year,
    source: 'tvmaze',
  };
}

async function searchWikipediaImage(queryTitles: string[], year?: number): Promise<PosterLookupResult | null> {
  const q = queryTitles[0];
  if (!q) return null;
  const searchTerm = year ? `${q} ${year} film` : `${q} film`;
  const qs = new URLSearchParams({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrsearch: searchTerm,
    gsrlimit: '3',
    prop: 'pageimages',
    piprop: 'thumbnail',
    pithumbsize: '500',
  });
  const data = await fetchJsonWithTimeout<{
    query?: {
      pages?: Record<string, { title?: string; thumbnail?: { source?: string } }>;
    };
  }>(`https://en.wikipedia.org/w/api.php?${qs}`, { 'User-Agent': 'CineFinderAI/1.0' });

  const pages = Object.values(data?.query?.pages ?? {}).filter((p) => Boolean(p.thumbnail?.source));
  if (pages.length === 0) return null;

  let best: { score: number; page: (typeof pages)[number] } | null = null;
  for (const p of pages) {
    const cleanTitle = (p.title || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    const score = scoreCandidate(queryTitles, cleanTitle, undefined, undefined);
    if (!best || score > best.score) best = { score, page: p };
  }
  if (!best || best.score < 45 || !best.page.thumbnail?.source) return null;
  return {
    posterUrl: best.page.thumbnail.source,
    matchedTitle: best.page.title,
    source: 'wikipedia',
  };
}

/**
 * Multi-source movie/TV poster lookup with strict title+year matching.
 * Works out-of-the-box with ZERO API key (IMDb Suggestion + TVMaze + Wikipedia),
 * and prioritizes TMDB when TMDB_API_KEY is configured.
 */
export async function lookupMoviePoster(input: {
  title: string;
  originalTitle?: string;
  year?: number;
  mediaType?: MovieMediaType;
}): Promise<PosterLookupResult> {
  const queryTitles = Array.from(
    new Set([input.originalTitle?.trim() || '', input.title.trim()].filter(Boolean))
  );
  if (queryTitles.length === 0) {
    return { posterUrl: null, source: null };
  }

  // 1. TMDB (when API key is configured)
  const tmdb = await searchTmdb(queryTitles, input.year, input.mediaType);
  if (tmdb?.posterUrl) return tmdb;

  // 2. TVMaze first for TV series if IMDb misses or as fast fallback
  if (input.mediaType === 'tv') {
    const tv = await searchTvMaze(queryTitles, input.year);
    if (tv?.posterUrl) return tv;
  }

  // 3. IMDb Suggestion API (free, no key, huge movie/series/international coverage)
  const imdb = await searchImdbSuggestion(queryTitles, input.year, input.mediaType);
  if (imdb?.posterUrl) return imdb;

  // 4. TVMaze fallback if mediaType wasn't explicitly 'tv'
  if (input.mediaType !== 'tv') {
    const tv = await searchTvMaze(queryTitles, input.year);
    if (tv?.posterUrl) return tv;
  }

  // 5. Wikipedia thumbnail fallback
  const wiki = await searchWikipediaImage(queryTitles, input.year);
  if (wiki?.posterUrl) return wiki;

  return { posterUrl: null, source: null };
}
