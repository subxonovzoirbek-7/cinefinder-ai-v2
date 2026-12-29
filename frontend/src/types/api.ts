export interface UserProfile {
  id: string;
  telegram_id: string;
  username: string | null;
  first_name: string;
  last_name: string;
  is_blocked: boolean;
  is_premium: boolean;
  premium_expires_at: string | null;
  daily_limit: number;
  daily_used: number;
  extra_credits: number;
  remaining_daily: number;
  total_remaining: number;
  created_at: string;
  last_active_at: string;
}

export interface SessionResponse {
  authenticated: boolean;
  role: 'admin' | 'user';
  user: UserProfile;
  botUsername: string;
  adminContact: string;
}

export interface DashboardStats {
  period: 'daily' | 'weekly' | 'monthly' | 'all';
  updatedAt: string;
  adsEnabled: boolean;
  maintenanceMode: boolean;
  users: {
    total: number;
    todayJoined: number;
    periodJoined: number;
    active24h: number;
    premium: number;
    blocked: number;
  };
  searches: {
    total: number;
    today: number;
    periodTotal: number;
    byType: { image: number; video: number; text: number };
    found: number;
    notFound: number;
    failed: number;
  };
  topMovies: {
    overall: { title: string; posterUrl: string | null; count: number } | null;
    today: { title: string; posterUrl: string | null; count: number } | null;
  };
  revenue: {
    totalUzs: number;
    todayUzs: number;
    periodUzs: number;
    paymentsTotalUzs: number;
    adsTotalUzs: number;
  };
  inbox: {
    newTickets: number;
    newAdOrders: number;
    pendingPayments: number;
    activeAds: number;
  };
  charts: {
    growth: Array<{ label: string; users: number; searches: number; found: number }>;
    searchTypes: Array<{ name: string; key: string; value: number }>;
  };
}

export interface AdminUserItem extends UserProfile {
  blocked_reason: string | null;
  total_searches: number;
}

export interface MovieSearchItem {
  id: string;
  search_type: 'image' | 'video' | 'text';
  query_summary: string;
  movie_title: string | null;
  movie_year: number | null;
  poster_url: string | null;
  confidence: string | number | null;
  status: 'queued' | 'found' | 'not_found' | 'failed';
  ai_provider: string | null;
  ai_latency_ms: number | null;
  error_message: string | null;
  created_at: string;
  username?: string | null;
  telegram_id?: string;
}

export interface PricingPlan {
  code: string;
  title_uz: string;
  description_uz: string;
  price_uzs: number;
  plan_type: 'free' | 'credits' | 'premium';
  credits_amount: number;
  daily_limit: number;
  duration_days: number;
}

export interface PaymentItem {
  id: string;
  user_id: string;
  plan_code: string;
  plan_title: string;
  plan_type: string;
  amount_uzs: number;
  provider: string;
  receipt_note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  rejection_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
  telegram_id: string;
  username: string | null;
  first_name: string;
  is_premium: boolean;
  premium_expires_at: string | null;
}

export interface AdCampaignItem {
  id: string;
  partner_name: string;
  partner_telegram_id: string | null;
  partner_username: string | null;
  contact_info: string | null;
  title: string;
  body_text: string;
  media_type: 'none' | 'image' | 'video';
  media_url: string | null;
  target_url: string | null;
  price_uzs: number;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'paused';
  starts_at: string | null;
  ends_at: string | null;
  impressions: number;
  clicks: number;
  rejection_reason: string | null;
  created_at: string;
}

export interface TicketItem {
  id: string;
  user_id: string;
  telegram_id: string;
  username: string | null;
  full_name: string;
  category: 'support' | 'ad_inquiry' | 'payment';
  subject: string;
  status: 'open' | 'answered' | 'closed';
  unread_by_admin: boolean;
  last_message: string | null;
  message_count: number;
  last_message_at: string;
  created_at: string;
}

export interface TicketMessage {
  id: string;
  sender_role: 'user' | 'admin';
  message_text: string;
  delivery_status: 'pending' | 'delivered' | 'failed';
  delivery_error: string | null;
  created_at: string;
}

export interface BroadcastItem {
  id: string;
  target_segment: 'all' | 'premium' | 'free';
  message_text: string;
  media_type: 'none' | 'image' | 'video';
  media_url: string | null;
  buttons_json: Array<{ text: string; url: string }>;
  status: 'draft' | 'queued' | 'sending' | 'completed' | 'failed' | 'cancelled';
  total_targets: number;
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  error_summary: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface AiProviderInfo {
  name: string;
  displayName: string;
  model: string | null;
  configured: boolean;
  status: 'healthy' | 'error' | 'not_configured' | 'configured_idle';
  capabilities: string[];
  dailyRequests: number;
  dailyQuotaLimit: number | null;
  quotaUsagePercent: number | null;
  successCount: number;
  errorCount: number;
  avgLatencyMs: number;
  lastCallAt: string | null;
}
