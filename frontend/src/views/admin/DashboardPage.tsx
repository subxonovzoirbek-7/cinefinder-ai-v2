import { useCallback, useEffect, useState } from 'react';
import {
  Users,
  UserPlus,
  Activity,
  Crown,
  Film,
  Sparkles,
  Image as ImageIcon,
  Video,
  FileText,
  Wallet,
  TrendingUp,
  CheckCircle2,
  XCircle,
  MessageSquareText,
  Megaphone,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  Cell,
} from 'recharts';
import { apiRequest } from '../../lib/api';
import { formatNumber, formatUzs, formatDateTime } from '../../lib/format';
import type { DashboardStats } from '../../types/api';
import type { AdminSection } from '../../components/AdminNav';
import { StatCard } from '../../components/StatCard';

const PERIODS: Array<{ id: DashboardStats['period']; label: string }> = [
  { id: 'daily', label: 'Kunlik' },
  { id: 'weekly', label: 'Haftalik' },
  { id: 'monthly', label: 'Oylik' },
  { id: 'all', label: 'Umumiy' },
];

const TYPE_COLORS = ['#a78bfa', '#22d3ee', '#34d399'];

interface Props {
  onNavigate: (section: AdminSection) => void;
  onStatsLoaded?: (stats: DashboardStats) => void;
  toast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function DashboardPage({ onNavigate, onStatsLoaded, toast }: Props) {
  const [period, setPeriod] = useState<DashboardStats['period']>('monthly');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const data = await apiRequest<DashboardStats>(`/api/admin/dashboard?period=${period}`);
        setStats(data);
        onStatsLoaded?.(data);
      } catch (err) {
        toast('error', err instanceof Error ? err.message : 'Statistikani yuklab bo‘lmadi');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, onStatsLoaded, toast]
  );

  useEffect(() => {
    void load(false);
    const timer = setInterval(() => void load(true), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  if (loading && !stats) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="stats-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 108 }} />
          ))}
        </div>
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    );
  }

  if (!stats) return null;

  return (
    <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header row with period switcher */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(1.35rem, 4vw, 1.75rem)', fontWeight: 800 }}>
            Bosh sahifa
          </h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 3 }}>
            Haqiqiy baza ma’lumotlari • Yangilandi: {formatDateTime(stats.updatedAt)}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="segmented" role="tablist" aria-label="Davrni tanlang">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                role="tab"
                aria-selected={period === p.id}
                className={period === p.id ? 'active' : ''}
                onClick={() => setPeriod(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => void load(true)}
            disabled={refreshing}
            aria-label="Yangilash"
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            <span>Yangilash</span>
          </button>
        </div>
      </div>

      {/* Primary 6 KPI Cards */}
      <div className="stats-grid cols-6">
        <StatCard
          label="Jami obunachilar"
          value={formatNumber(stats.users.total)}
          hint={`Bloklangan: ${formatNumber(stats.users.blocked)}`}
          icon={Users}
          tone="violet"
          onClick={() => onNavigate('users')}
        />
        <StatCard
          label="Bugun qo‘shilganlar"
          value={formatNumber(stats.users.todayJoined)}
          hint={`Tanlangan davr: ${formatNumber(stats.users.periodJoined)}`}
          icon={UserPlus}
          tone="cyan"
        />
        <StatCard
          label="Faol foydalanuvchilar"
          value={formatNumber(stats.users.active24h)}
          hint="So‘nggi 24 soatda"
          icon={Activity}
          tone="emerald"
        />
        <StatCard
          label="Premium obunachilar"
          value={formatNumber(stats.users.premium)}
          hint="Faol obunalar"
          icon={Crown}
          tone="amber"
          onClick={() => onNavigate('payments')}
        />
        <StatCard
          label="Jami kino qidiruvlari"
          value={formatNumber(stats.searches.total)}
          hint={`Davr bo‘yicha: ${formatNumber(stats.searches.periodTotal)}`}
          icon={Film}
          tone="indigo"
          onClick={() => onNavigate('movies')}
        />
        <StatCard
          label="Bugungi qidiruvlar"
          value={formatNumber(stats.searches.today)}
          hint={`Topildi: ${formatNumber(stats.searches.found)}`}
          icon={Sparkles}
          tone="cyan"
        />
      </div>

      {/* Search Types & Revenue Strip */}
      <div className="grid-3">
        <div className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: 14.5, fontWeight: 700 }}>Qidiruv turlari</h3>
            <span className="badge badge-violet">Davr bo‘yicha</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              { label: 'Rasm orqali', value: stats.searches.byType.image, icon: ImageIcon, color: '#a78bfa' },
              { label: 'Video orqali', value: stats.searches.byType.video, icon: Video, color: '#22d3ee' },
              { label: 'Voqea tasviri orqali', value: stats.searches.byType.text, icon: FileText, color: '#34d399' },
            ].map((item) => {
              const total = Math.max(1, stats.searches.periodTotal);
              const pct = Math.round((item.value / total) * 100);
              const Icon = item.icon;
              return (
                <div key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--text-secondary)' }}>
                      <Icon size={14} color={item.color} /> {item.label}
                    </span>
                    <span className="tabular" style={{ fontWeight: 700 }}>
                      {formatNumber(item.value)} <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({pct}%)</span>
                    </span>
                  </div>
                  <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${stats.searches.periodTotal === 0 ? 0 : Math.max(4, pct)}%`,
                        height: '100%',
                        borderRadius: 99,
                        background: item.color,
                        transition: 'width 0.4s ease',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: 14.5, fontWeight: 700 }}>Daromad va natija</h3>
            <Wallet size={16} color="#6ee7b7" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={{ padding: 11, borderRadius: 14, background: 'rgba(52,211,153,0.08)', border: '1px solid rgba(52,211,153,0.22)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Umumiy daromad</div>
              <div className="tabular" style={{ fontSize: 15, fontWeight: 800, color: '#6ee7b7', marginTop: 3 }}>
                {formatUzs(stats.revenue.totalUzs)}
              </div>
            </div>
            <div style={{ padding: 11, borderRadius: 14, background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.22)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Bugungi daromad</div>
              <div className="tabular" style={{ fontSize: 15, fontWeight: 800, color: '#67e8f9', marginTop: 3 }}>
                {formatUzs(stats.revenue.todayUzs)}
              </div>
            </div>
            <div style={{ padding: 11, borderRadius: 14, background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <CheckCircle2 size={12} color="#34d399" /> Topilgan
              </div>
              <div className="tabular" style={{ fontSize: 16, fontWeight: 800, marginTop: 3 }}>
                {formatNumber(stats.searches.found)}
              </div>
            </div>
            <div style={{ padding: 11, borderRadius: 14, background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <XCircle size={12} color="#fb7185" /> Topilmagan
              </div>
              <div className="tabular" style={{ fontSize: 16, fontWeight: 800, marginTop: 3 }}>
                {formatNumber(stats.searches.notFound)}
              </div>
            </div>
          </div>
        </div>

        <div className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: 14.5, fontWeight: 700 }}>Eng mashhur va yangi</h3>
            <TrendingUp size={16} color="#a78bfa" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ padding: 10, borderRadius: 13, background: 'rgba(139,92,246,0.1)', border: '1px solid rgba(167,139,250,0.22)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Eng ko‘p qidirilgan kino</div>
              <div style={{ fontWeight: 700, fontSize: 13.5, marginTop: 2 }}>
                {stats.topMovies.overall
                  ? `${stats.topMovies.overall.title} (${formatNumber(stats.topMovies.overall.count)} marta)`
                  : 'Hozircha ma’lumot yo‘q'}
              </div>
            </div>
            <div style={{ padding: 10, borderRadius: 13, background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.2)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Bugungi eng mashhur kino</div>
              <div style={{ fontWeight: 700, fontSize: 13.5, marginTop: 2 }}>
                {stats.topMovies.today
                  ? `${stats.topMovies.today.title} (${formatNumber(stats.topMovies.today.count)} marta)`
                  : 'Bugun hali topilmagan'}
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                onClick={() => onNavigate('tickets')}
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between', padding: '0 10px' }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <MessageSquareText size={13} /> Murojaat
                </span>
                <span className={`badge ${stats.inbox.newTickets > 0 ? 'badge-rose' : 'badge-muted'}`}>
                  {stats.inbox.newTickets}
                </span>
              </button>
              <button
                onClick={() => onNavigate('ads')}
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between', padding: '0 10px' }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Megaphone size={13} /> Reklama
                </span>
                <span className={`badge ${stats.inbox.newAdOrders > 0 ? 'badge-amber' : 'badge-muted'}`}>
                  {stats.inbox.newAdOrders}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Growth & Breakdown Charts */}
      <div className="grid-2">
        <div className="glass-card" style={{ padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 700 }}>Foydalanuvchilar va qidiruvlar o‘sishi</h3>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Haqiqiy vaqt oralig‘i bo‘yicha dinamika</p>
            </div>
            <span className="badge badge-cyan">{PERIODS.find((p) => p.id === period)?.label}</span>
          </div>
          <div style={{ width: '100%', height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.charts.growth} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradSearches" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.55} />
                    <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="gradUsers" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="label" tick={{ fill: '#7f90b0', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#7f90b0', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    background: 'rgba(8,14,32,0.95)',
                    border: '1px solid rgba(167,139,250,0.35)',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Area type="monotone" dataKey="searches" name="Qidiruvlar" stroke="#a78bfa" strokeWidth={2.3} fill="url(#gradSearches)" />
                <Area type="monotone" dataKey="users" name="Yangi obunachilar" stroke="#22d3ee" strokeWidth={2.3} fill="url(#gradUsers)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-card" style={{ padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 700 }}>Qidiruv usullari taqsimoti</h3>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Rasm, video va voqea tasviri bo‘yicha</p>
            </div>
            <span className={`badge ${stats.adsEnabled ? 'badge-emerald' : 'badge-rose'}`}>
              Reklama: {stats.adsEnabled ? 'ON' : 'OFF'}
            </span>
          </div>
          <div style={{ width: '100%', height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.charts.searchTypes} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="name" tick={{ fill: '#a8b5cf', fontSize: 11.5 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#7f90b0', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(139,92,246,0.08)' }}
                  contentStyle={{
                    background: 'rgba(8,14,32,0.95)',
                    border: '1px solid rgba(34,211,238,0.35)',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="value" name="Soni" radius={[10, 10, 0, 0]} maxBarSize={68}>
                  {stats.charts.searchTypes.map((_, idx) => (
                    <Cell key={idx} fill={TYPE_COLORS[idx % TYPE_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
