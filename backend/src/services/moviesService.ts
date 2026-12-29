import { query } from '../db/pool.js';

export interface MovieStatsParams {
  searchType?: 'all' | 'image' | 'video' | 'text';
  status?: 'all' | 'found' | 'not_found' | 'failed';
  days?: number;
  limit?: number;
}

export async function getMoviesAnalytics(params: MovieStatsParams = {}) {
  const limit = Math.min(Math.max(params.limit ?? 30, 1), 100);
  const conditions: string[] = ['TRUE'];
  const values: unknown[] = [];

  if (params.searchType && params.searchType !== 'all') {
    values.push(params.searchType);
    conditions.push(`ms.search_type = $${values.length}`);
  }
  if (params.days && params.days > 0) {
    values.push(Math.trunc(params.days));
    conditions.push(`ms.created_at >= NOW() - make_interval(days => $${values.length}::int)`);
  }

  const baseWhere = conditions.join(' AND ');
  const recentWhere =
    params.status && params.status !== 'all'
      ? `${baseWhere} AND ms.status = '${params.status}'`
      : baseWhere;

  const [topSearchedRes, topFoundRes, topNotFoundRes, recentRes] = await Promise.all([
    query(
      `SELECT
         movie_title,
         MAX(movie_year) AS movie_year,
         MAX(poster_url) AS poster_url,
         COUNT(*)::int AS total_searches,
         COUNT(*) FILTER (WHERE status = 'found')::int AS found_count,
         COUNT(*) FILTER (WHERE search_type = 'image')::int AS image_count,
         COUNT(*) FILTER (WHERE search_type = 'video')::int AS video_count,
         COUNT(*) FILTER (WHERE search_type = 'text')::int AS text_count,
         MAX(created_at) AS last_searched_at
       FROM movie_searches ms
       WHERE ${baseWhere} AND movie_title IS NOT NULL AND movie_title <> ''
       GROUP BY movie_title
       ORDER BY COUNT(*) DESC
       LIMIT $${values.length + 1}`,
      [...values, limit]
    ),
    query(
      `SELECT
         movie_title,
         MAX(movie_year) AS movie_year,
         MAX(poster_url) AS poster_url,
         COUNT(*)::int AS found_count,
         MAX(created_at) AS last_searched_at
       FROM movie_searches ms
       WHERE ${baseWhere} AND ms.status = 'found' AND movie_title IS NOT NULL AND movie_title <> ''
       GROUP BY movie_title
       ORDER BY COUNT(*) DESC
       LIMIT 12`,
      values
    ),
    query(
      `SELECT
         COALESCE(NULLIF(TRIM(query_summary), ''), 'Tavsif kiritilmagan') AS query_summary,
         search_type,
         COUNT(*)::int AS miss_count,
         MAX(created_at) AS last_searched_at
       FROM movie_searches ms
       WHERE ${baseWhere} AND ms.status IN ('not_found', 'failed')
       GROUP BY COALESCE(NULLIF(TRIM(query_summary), ''), 'Tavsif kiritilmagan'), search_type
       ORDER BY COUNT(*) DESC
       LIMIT 20`,
      values
    ),
    query(
      `SELECT
         ms.id::text,
         ms.search_type,
         ms.query_summary,
         ms.movie_title,
         ms.movie_year,
         ms.poster_url,
         ms.confidence,
         ms.status,
         ms.ai_provider,
         ms.ai_latency_ms,
         ms.created_at,
         u.username,
         u.telegram_id::text
       FROM movie_searches ms
       JOIN users u ON u.id = ms.user_id
       WHERE ${recentWhere}
       ORDER BY ms.created_at DESC
       LIMIT 50`,
      values
    ),
  ]);

  return {
    topSearched: topSearchedRes.rows,
    topFound: topFoundRes.rows,
    topNotFound: topNotFoundRes.rows,
    recent: recentRes.rows,
  };
}
