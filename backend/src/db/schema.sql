-- CineFinder AI — PostgreSQL Production Schema
-- Designed for high-concurrency Telegram Mini App & Bot workloads (scalable with proper B-tree, composite & partial indexes)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  telegram_id BIGINT NOT NULL UNIQUE,
  username VARCHAR(64),
  first_name VARCHAR(128) NOT NULL DEFAULT '',
  last_name VARCHAR(128) NOT NULL DEFAULT '',
  language_code VARCHAR(16) NOT NULL DEFAULT 'uz',
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  blocked_reason TEXT,
  is_premium BOOLEAN NOT NULL DEFAULT FALSE,
  premium_expires_at TIMESTAMPTZ,
  daily_limit INTEGER NOT NULL DEFAULT 5,
  daily_used INTEGER NOT NULL DEFAULT 0,
  daily_reset_date DATE NOT NULL DEFAULT CURRENT_DATE,
  extra_credits INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_created_at ON users (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_last_active_at ON users (last_active_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_is_premium ON users (is_premium) WHERE is_premium = TRUE;
CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_users_is_blocked ON users (is_blocked) WHERE is_blocked = TRUE;

CREATE TABLE IF NOT EXISTS global_settings (
  key VARCHAR(64) PRIMARY KEY,
  value_json JSONB NOT NULL,
  updated_by BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO global_settings (key, value_json)
VALUES
  ('ads_enabled', 'false'::jsonb),
  ('maintenance_mode', 'false'::jsonb),
  ('free_daily_limit', '5'::jsonb),
  ('premium_daily_limit', '55'::jsonb),
  ('ai_daily_warn_threshold', '0.8'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS pricing_plans (
  code VARCHAR(32) PRIMARY KEY,
  title_uz VARCHAR(128) NOT NULL,
  description_uz TEXT NOT NULL,
  price_uzs INTEGER NOT NULL DEFAULT 0,
  plan_type VARCHAR(16) NOT NULL CHECK (plan_type IN ('free', 'credits', 'premium')),
  credits_amount INTEGER NOT NULL DEFAULT 0,
  daily_limit INTEGER NOT NULL DEFAULT 5,
  duration_days INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO pricing_plans (code, title_uz, description_uz, price_uzs, plan_type, credits_amount, daily_limit, duration_days, sort_order)
VALUES
  ('free', 'Bepul tarif', 'Kuniga 5 ta kino qidiruvi', 0, 'free', 0, 5, 0, 1),
  ('credits_5', '5 ta qo‘shimcha qidiruv', 'Istalgan vaqtda foydalanish uchun 5 ta qo‘shimcha qidiruv', 5000, 'credits', 5, 0, 0, 2),
  ('credits_10', '10 ta qo‘shimcha qidiruv', 'Istalgan vaqtda foydalanish uchun 10 ta qo‘shimcha qidiruv', 10000, 'credits', 10, 0, 0, 3),
  ('premium_monthly', 'Premium obuna', 'Oyiga 50 000 so‘m — kuniga jami 55 ta qidiruv', 50000, 'premium', 0, 55, 30, 4)
ON CONFLICT (code) DO UPDATE SET
  title_uz = EXCLUDED.title_uz,
  description_uz = EXCLUDED.description_uz,
  price_uzs = EXCLUDED.price_uzs,
  credits_amount = EXCLUDED.credits_amount,
  daily_limit = EXCLUDED.daily_limit,
  duration_days = EXCLUDED.duration_days,
  sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS movie_searches (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  search_type VARCHAR(16) NOT NULL CHECK (search_type IN ('image', 'video', 'text')),
  query_summary TEXT NOT NULL DEFAULT '',
  movie_title VARCHAR(256),
  movie_year SMALLINT,
  poster_url TEXT,
  confidence NUMERIC(5,2),
  status VARCHAR(16) NOT NULL CHECK (status IN ('queued', 'found', 'not_found', 'failed')),
  ai_provider VARCHAR(64),
  ai_latency_ms INTEGER,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_searches_created_at ON movie_searches (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_searches_user_created ON movie_searches (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_searches_type_created ON movie_searches (search_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_searches_status_created ON movie_searches (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_searches_movie_title_lower ON movie_searches (LOWER(movie_title)) WHERE movie_title IS NOT NULL;

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_code VARCHAR(32) NOT NULL REFERENCES pricing_plans(code),
  amount_uzs INTEGER NOT NULL,
  provider VARCHAR(32) NOT NULL DEFAULT 'manual',
  external_ref VARCHAR(128),
  receipt_note TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by BIGINT,
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_status_created ON payments (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_user_created ON payments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_approved_at ON payments (reviewed_at DESC) WHERE status = 'approved';

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id BIGSERIAL PRIMARY KEY,
  partner_name VARCHAR(160) NOT NULL,
  partner_telegram_id BIGINT,
  partner_username VARCHAR(64),
  contact_info VARCHAR(160),
  title VARCHAR(180) NOT NULL,
  body_text TEXT NOT NULL,
  media_type VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (media_type IN ('none', 'image', 'video')),
  media_url TEXT,
  target_url TEXT,
  price_uzs INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'paused')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  rejection_reason TEXT,
  reviewed_by BIGINT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ads_status_dates ON ad_campaigns (status, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_ads_created_at ON ad_campaigns (created_at DESC);

CREATE TABLE IF NOT EXISTS support_tickets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  telegram_id BIGINT NOT NULL,
  username VARCHAR(64),
  full_name VARCHAR(200) NOT NULL DEFAULT '',
  category VARCHAR(24) NOT NULL DEFAULT 'support' CHECK (category IN ('support', 'ad_inquiry', 'payment')),
  subject VARCHAR(200) NOT NULL DEFAULT 'Murojaat',
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  unread_by_admin BOOLEAN NOT NULL DEFAULT TRUE,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_status_last_msg ON support_tickets (status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_unread ON support_tickets (unread_by_admin) WHERE unread_by_admin = TRUE;
CREATE INDEX IF NOT EXISTS idx_tickets_user_id ON support_tickets (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id BIGSERIAL PRIMARY KEY,
  ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_role VARCHAR(16) NOT NULL CHECK (sender_role IN ('user', 'admin')),
  sender_telegram_id BIGINT NOT NULL,
  message_text TEXT NOT NULL,
  telegram_message_id BIGINT,
  delivery_status VARCHAR(16) NOT NULL DEFAULT 'delivered' CHECK (delivery_status IN ('pending', 'delivered', 'failed')),
  delivery_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket_created ON ticket_messages (ticket_id, created_at ASC);

CREATE TABLE IF NOT EXISTS broadcasts (
  id BIGSERIAL PRIMARY KEY,
  created_by BIGINT NOT NULL,
  target_segment VARCHAR(16) NOT NULL CHECK (target_segment IN ('all', 'premium', 'free')),
  message_text TEXT NOT NULL,
  media_type VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (media_type IN ('none', 'image', 'video')),
  media_url TEXT,
  buttons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'queued', 'sending', 'completed', 'failed', 'cancelled')),
  total_targets INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  error_summary TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_broadcasts_created_at ON broadcasts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_broadcasts_status ON broadcasts (status);

CREATE TABLE IF NOT EXISTS broadcast_recipients (
  id BIGSERIAL PRIMARY KEY,
  broadcast_id BIGINT NOT NULL REFERENCES broadcasts(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  telegram_id BIGINT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts SMALLINT NOT NULL DEFAULT 0,
  error_message TEXT,
  sent_at TIMESTAMPTZ,
  UNIQUE (broadcast_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_pending ON broadcast_recipients (broadcast_id, status);

CREATE TABLE IF NOT EXISTS ai_provider_logs (
  id BIGSERIAL PRIMARY KEY,
  provider_name VARCHAR(64) NOT NULL,
  model_name VARCHAR(128) NOT NULL,
  modality VARCHAR(24) NOT NULL CHECK (modality IN ('image', 'video', 'text', 'healthcheck')),
  success BOOLEAN NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER,
  error_code VARCHAR(64),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_logs_created_at ON ai_provider_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_logs_provider_created ON ai_provider_logs (provider_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_logs_failures ON ai_provider_logs (created_at DESC) WHERE success = FALSE;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  admin_telegram_id BIGINT NOT NULL,
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(64),
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address VARCHAR(64),
  request_id VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON admin_audit_logs (created_at DESC);
