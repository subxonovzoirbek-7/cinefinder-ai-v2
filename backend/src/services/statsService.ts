import { query } from '../db/pool.js';
import { cacheGet, cacheSet } from '../cache/redis.js';

export type StatsPeriod = 'daily' | 'weekly' | 'monthly' | 'all';

function periodFilterSql(period: StatsPeriod, column = 'created_at'): string {
  switch (period) {
    case 'daily':
      return `${column} >= CURRENT_DATE`;
    case 'weekly':
      return `${column} >= NOW() - INTERVAL '7 days'`;
    case 'monthly':
      return `${column} >= NOW() - INTERVAL '30 days'`;
    case 'all':
    default:
      return 'TRUE';
  }
}

export async function getDashboardStats(period: StatsPeriod = 'monthly') {
  const cacheKey = `stats:dashboard:${period}`;
  const cached = await cacheGet<Record<string, unknown>>(cacheKey);
  if (cached) return cached;

  const searchCond = periodFilterSql(period, 'created_at');
  const userCond = periodFilterSql(period, 'created_at');
  const payCond = periodFilterSql(period, 'COALESCE(reviewed_at, created_at)');

  const [
    usersRes,
    searchesRes,
    topMovieAllRes,
    topMovieTodayRes,
    revenueRes,
    pendingCountsRes,
    growthSeriesRes,
  ] = await Promise.all([
    query<{
      total_users: string;
      today_joined: string;
      active_users: string;
      premium_users: string;
      blocked_users: string;
      period_joined: string;
    }>(
      `SELECT
         COUNT(*)::text AS total_users,
         COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE)::text AS today_joined,
         COUNT(*) FILTER (WHERE last_active_at >= NOW() - INTERVAL '24 hours')::text AS active_users,
         COUNT(*) FILTER (WHERE is_premium = TRUE AND (premium_expires_at IS NULL OR premium_expires_at > NOW()))::text AS premium_users,
         COUNT(*) FILTER (WHERE is_blocked = TRUE)::text AS blocked_users,
         COUNT(*) FILTER (WHERE ${userCond})::text AS period_joined
       FROM users`
    ),
    query<{
      total_searches: string;
      today_searches: string;
      period_searches: string;
      image_searches: string;
      video_searches: string;
      text_searches: string;
      found_count: string;
      not_found_count: string;
      failed_count: string;
    }>(
      `SELECT
         COUNT(*)::text AS total_searches,
         COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE)::text AS today_searches,
         COUNT(*) FILTER (WHERE ${searchCond})::text AS period_searches,
         COUNT(*) FILTER (WHERE search_type = 'image' AND ${searchCond})::text AS image_searches,
         COUNT(*) FILTER (WHERE search_type = 'video' AND ${searchCond})::text AS video_searches,
         COUNT(*) FILTER (WHERE search_type = 'text' AND ${searchCond})::text AS text_searches,
         COUNT(*) FILTER (WHERE status = 'found' AND ${searchCond})::text AS found_count,
         COUNT(*) FILTER (WHERE status = 'not_found' AND ${searchCond})::text AS not_found_count,
         COUNT(*) FILTER (WHERE status = 'failed' AND ${searchCond})::text AS failed_count
       FROM movie_searches`
    ),
    query<{ movie_title: string; poster_url: string | null; count: string }>(
      `SELECT movie_title, MAX(poster_url) AS poster_url, COUNT(*)::text AS count
       FROM movie_searches
       WHERE movie_title IS NOT NULL AND movie_title <> '' AND status = 'found' AND ${searchCond}
       GROUP BY movie_title
       ORDER BY COUNT(*) DESC
       LIMIT 1`
    ),
    query<{ movie_title: string; poster_url: string | null; count: string }>(
      `SELECT movie_title, MAX(poster_url) AS poster_url, COUNT(*)::text AS count
       FROM movie_searches
       WHERE movie_title IS NOT NULL AND movie_title <> '' AND status = 'found' AND created_at >= CURRENT_DATE
       GROUP BY movie_title
       ORDER BY COUNT(*) DESC
       LIMIT 1`
    ),
    query<{
      total_payment_revenue: string;
      today_payment_revenue: string;
      period_payment_revenue: string;
      total_ad_revenue: string;
      today_ad_revenue: string;
      period_ad_revenue: string;
    }>(
      `SELECT
         COALESCE((SELECT SUM(amount_uzs) FROM payments WHERE status = 'approved'), 0)::text AS total_payment_revenue,
         COALESCE((SELECT SUM(amount_uzs) FROM payments WHERE status = 'approved' AND COALESCE(reviewed_at, created_at) >= CURRENT_DATE), 0)::text AS today_payment_revenue,
         COALESCE((SELECT SUM(amount_uzs) FROM payments WHERE status = 'approved' AND ${payCond}), 0)::text AS period_payment_revenue,
         COALESCE((SELECT SUM(price_uzs) FROM ad_campaigns WHERE status IN ('approved', 'expired', 'paused')), 0)::text AS total_ad_revenue,
         COALESCE((SELECT SUM(price_uzs) FROM ad_campaigns WHERE status IN ('approved', 'expired', 'paused') AND COALESCE(reviewed_at, created_at) >= CURRENT_DATE), 0)::text AS today_ad_revenue,
         COALESCE((SELECT SUM(price_uzs) FROM ad_campaigns WHERE status IN ('approved', 'expired', 'paused') AND ${payCond}), 0)::text AS period_ad_revenue`
    ),
    query<{
      new_tickets: string;
      new_ad_orders: string;
      pending_payments: string;
      active_ads: string;
    }>(
      `SELECT
         (SELECT COUNT(*) FROM support_tickets WHERE unread_by_admin = TRUE OR status = 'open')::text AS new_tickets,
         (SELECT COUNT(*) FROM ad_campaigns WHERE status = 'pending')::text AS new_ad_orders,
         (SELECT COUNT(*) FROM payments WHERE status = 'pending')::text AS pending_payments,
         (SELECT COUNT(*) FROM ad_campaigns WHERE status = 'approved' AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW()))::text AS active_ads`
    ),
    query<{ day: string; new_users: string; searches: string; found_searches: string }>(
      period === 'daily'
        ? `WITH buckets AS (
             SELECT generate_series(
               date_trunc('hour', NOW() - INTERVAL '23 hours'),
               date_trunc('hour', NOW()),
               INTERVAL '1 hour'
             ) AS bucket
           )
           SELECT
             to_char(b.bucket, 'HH24:00') AS day,
             COUNT(DISTINCT u.id)::text AS new_users,
             COUNT(DISTINCT s.id)::text AS searches,
             COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'found')::text AS found_searches
           FROM buckets b
           LEFT JOIN users u ON date_trunc('hour', u.created_at) = b.bucket
           LEFT JOIN movie_searches s ON date_trunc('hour', s.created_at) = b.bucket
           GROUP BY b.bucket
           ORDER BY b.bucket ASC`
        : `WITH buckets AS (
             SELECT generate_series(
               CURRENT_DATE - INTERVAL '${period === 'weekly' ? '6' : period === 'monthly' ? '29' : '29'} days',
               CURRENT_DATE,
               INTERVAL '1 day'
             )::date AS bucket
           )
           SELECT
             to_char(b.bucket, 'DD.MM') AS day,
             COUNT(DISTINCT u.id)::text AS new_users,
             COUNT(DISTINCT s.id)::text AS searches,
             COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'found')::text AS found_searches
           FROM buckets b
           LEFT JOIN users u ON u.created_at::date = b.bucket
           LEFT JOIN movie_searches s ON s.created_at::date = b.bucket
           GROUP BY b.bucket
           ORDER BY b.bucket ASC`
    ),
  ]);

  const u = usersRes.rows[0];
  const s = searchesRes.rows[0];
  const r = revenueRes.rows[0];
  const p = pendingCountsRes.rows[0];

  const payload = {
    period,
    updatedAt: new Date().toISOString(),
    users: {
      total: Number(u.total_users),
      todayJoined: Number(u.today_joined),
      periodJoined: Number(u.period_joined),
      active24h: Number(u.active_users),
      premium: Number(u.premium_users),
      blocked: Number(u.blocked_users),
    },
    searches: {
      total: Number(s.total_searches),
      today: Number(s.today_searches),
      periodTotal: Number(s.period_searches),
      byType: {
        image: Number(s.image_searches),
        video: Number(s.video_searches),
        text: Number(s.text_searches),
      },
      found: Number(s.found_count),
      notFound: Number(s.not_found_count),
      failed: Number(s.failed_count),
    },
    topMovies: {
      overall: topMovieAllRes.rows[0]
        ? {
            title: topMovieAllRes.rows[0].movie_title,
            posterUrl: topMovieAllRes.rows[0].poster_url,
            count: Number(topMovieAllRes.rows[0].count),
          }
        : null,
      today: topMovieTodayRes.rows[0]
        ? {
            title: topMovieTodayRes.rows[0].movie_title,
            posterUrl: topMovieTodayRes.rows[0].poster_url,
            count: Number(topMovieTodayRes.rows[0].count),
          }
        : null,
    },
    revenue: {
      totalUzs: Number(r.total_payment_revenue) + Number(r.total_ad_revenue),
      todayUzs: Number(r.today_payment_revenue) + Number(r.today_ad_revenue),
      periodUzs: Number(r.period_payment_revenue) + Number(r.period_ad_revenue),
      paymentsTotalUzs: Number(r.total_payment_revenue),
      adsTotalUzs: Number(r.total_ad_revenue),
    },
    inbox: {
      newTickets: Number(p.new_tickets),
      newAdOrders: Number(p.new_ad_orders),
      pendingPayments: Number(p.pending_payments),
      activeAds: Number(p.active_ads),
    },
    charts: {
      growth: growthSeriesRes.rows.map((row) => ({
        label: row.day,
        users: Number(row.new_users),
        searches: Number(row.searches),
        found: Number(row.found_searches),
      })),
      searchTypes: [
        { name: 'Rasm orqali', key: 'image', value: Number(s.image_searches) },
        { name: 'Video orqali', key: 'video', value: Number(s.video_searches) },
        { name: 'Voqea tasviri', key: 'text', value: Number(s.text_searches) },
      ],
    },
  };

  await cacheSet(cacheKey, payload, 15);
  return payload;
}
