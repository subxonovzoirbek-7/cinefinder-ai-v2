import { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  Database,
  Server,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  HardDrive,
  Trash2,
  ShieldAlert,
  Sparkles,
  Bot,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateTime, formatUptime } from '../../lib/format';
import type { AiProviderInfo } from '../../types/api';

interface SettingsResponse {
  settings: {
    ads_enabled: boolean;
    maintenance_mode: boolean;
    free_daily_limit: number;
    premium_daily_limit: number;
    ai_daily_warn_threshold: number;
  };
  ai: {
    providers: AiProviderInfo[];
    alerts: Array<{ level: 'critical' | 'warning' | 'info'; messageUz: string }>;
    recentErrors: Array<{
      id: string;
      provider_name: string;
      model_name: string;
      modality: string;
      http_status: number | null;
      error_code: string | null;
      error_message: string | null;
      latency_ms: number;
      created_at: string;
    }>;
  };
  system: {
    uptimeSeconds: number;
    nodeVersion: string;
    cpu: { cores: number; loadAvg1m: number; usagePercentApprox: number };
    memory: { totalMb: number; usedMb: number; usedPercent: number; processRssMb: number };
    disk: { totalGb: number; usedGb: number; usedPercent: number } | null;
    services: {
      database: { ok: boolean; latencyMs: number; error?: string };
      redis: { ok: boolean; latencyMs: number; error?: string };
      queues: {
        ok: boolean;
        broadcast: { waiting: number; active: number; failed: number };
        movieSearch: { waiting: number; active: number; failed: number };
      };
    };
  };
  bot: { ok: boolean; configured: boolean; bot?: { username: string; first_name: string } | null; error?: string | null };
  auditLogs: Array<{
    id: string;
    action: string;
    target_type: string;
    target_id: string | null;
    created_at: string;
  }>;
}

export function SettingsPage({ toast }: { toast: (type: 'success' | 'error' | 'info', text: string) => void }) {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingAi, setCheckingAi] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<SettingsResponse>('/api/admin/settings');
      setData(res);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Sozlamalarni yuklab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCheckGemini = async () => {
    setCheckingAi(true);
    try {
      const res = await apiRequest<{ ok: boolean; status: string; latencyMs: number; error?: string }>('/api/admin/ai/healthcheck', {
        method: 'POST',
      });
      if (res.ok) {
        toast('success', `Gemini API ishlayapti (${res.latencyMs} ms).`);
      } else {
        toast('error', res.error || 'Gemini API javob bermadi');
      }
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Tekshirib bo‘lmadi');
    } finally {
      setCheckingAi(false);
    }
  };

  const handleToggleMaintenance = async () => {
    if (!data) return;
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ maintenance_mode: !data.settings.maintenance_mode }),
      });
      toast('info', !data.settings.maintenance_mode ? 'Texnik ishlar rejimi yoqildi.' : 'Texnik ishlar rejimi o‘chirildi.');
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Yangilab bo‘lmadi');
    }
  };

  const handleCleanupMedia = async () => {
    setCleaning(true);
    try {
      const res = await apiRequest<{ deletedCount: number; freedBytes: number }>('/api/admin/maintenance/cleanup-media', {
        method: 'POST',
      });
      toast('success', `${res.deletedCount} ta eski vaqtinchalik fayl tozalandi.`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Tozalab bo‘lmadi');
    } finally {
      setCleaning(false);
    }
  };

  if (loading && !data) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="skeleton" style={{ height: 140 }} />
        <div className="skeleton" style={{ height: 220 }} />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(1.35rem, 4vw, 1.7rem)', fontWeight: 800 }}>Sozlamalar va Monitoring</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
            AI xizmatlari holati, server resurslari, navbatlar va xavfsizlik jurnali
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary btn-sm" onClick={() => void handleCheckGemini()} disabled={checkingAi}>
            <RefreshCw size={14} /> {checkingAi ? 'Tekshirilmoqda...' : 'Gemini tekshirish'}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Yangilash
          </button>
        </div>
      </div>

      {/* Critical AI Alerts */}
      {data.ai.alerts.map((alert, i) => (
        <div
          key={i}
          className="glass-card"
          style={{
            padding: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 11,
            borderColor: alert.level === 'critical' ? 'rgba(251,113,133,0.48)' : 'rgba(251,191,36,0.45)',
            background: alert.level === 'critical' ? 'rgba(251,113,133,0.1)' : 'rgba(251,191,36,0.08)',
          }}
        >
          <ShieldAlert size={20} color={alert.level === 'critical' ? '#fb7185' : '#fbbf24'} style={{ flexShrink: 0 }} />
          <span style={{ fontSize: 13, fontWeight: 600, color: alert.level === 'critical' ? '#fda4af' : '#fcd34d' }}>
            {alert.messageUz}
          </span>
        </div>
      ))}

      {/* AI Providers Status */}
      <div className="grid-2">
        {data.ai.providers.map((p) => {
          const isHealthy = p.status === 'healthy';
          const isError = p.status === 'error';
          const statusLabel = isHealthy
            ? 'Ishlayapti'
            : p.status === 'configured_idle'
              ? 'Sozlangan (kutmoqda)'
              : isError
                ? 'Xatolik'
                : 'Sozlanmagan';
          return (
            <div key={p.name} className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <Sparkles size={18} color={isHealthy ? '#34d399' : '#a78bfa'} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14.5 }}>{p.displayName}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Model: {p.model || 'Belgilanmagan'}</div>
                  </div>
                </div>
                <span className={`badge ${isHealthy ? 'badge-emerald' : isError ? 'badge-rose' : p.configured ? 'badge-cyan' : 'badge-amber'}`}>
                  {statusLabel}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {p.capabilities.map((cap) => (
                  <span key={cap} className="badge badge-muted">
                    {cap === 'image' ? 'Rasm' : cap === 'video' ? 'Video' : 'Matn'}
                  </span>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }} className="tabular">
                <div style={{ padding: 9, borderRadius: 12, background: 'rgba(255,255,255,0.03)' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Bugungi so‘rov</div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{p.dailyRequests}</div>
                </div>
                <div style={{ padding: 9, borderRadius: 12, background: 'rgba(255,255,255,0.03)' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Javob vaqti</div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{p.avgLatencyMs} ms</div>
                </div>
                <div style={{ padding: 9, borderRadius: 12, background: 'rgba(255,255,255,0.03)' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Xatolar</div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: p.errorCount > 0 ? '#fda4af' : '#6ee7b7' }}>
                    {p.errorCount}
                  </div>
                </div>
              </div>

              {p.quotaUsagePercent !== null && p.dailyQuotaLimit !== null && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 4 }}>
                    <span>Kunlik limit</span>
                    <span className="tabular">{p.dailyRequests} / {p.dailyQuotaLimit} ({p.quotaUsagePercent}%)</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.min(100, p.quotaUsagePercent)}%`,
                        height: '100%',
                        background: p.quotaUsagePercent >= 80 ? '#fb7185' : 'var(--grad-brand)',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Infrastructure Monitoring */}
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        <div className="glass-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>PostgreSQL</span>
            <Database size={16} color={data.system.services.database.ok ? '#34d399' : '#fb7185'} />
          </div>
          <div style={{ fontWeight: 800, fontSize: 16 }}>
            {data.system.services.database.ok ? 'Ulangan' : 'Xatolik'}
          </div>
          <div className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {data.system.services.database.latencyMs} ms
          </div>
        </div>

        <div className="glass-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Redis kesh</span>
            <Server size={16} color={data.system.services.redis.ok ? '#34d399' : '#fbbf24'} />
          </div>
          <div style={{ fontWeight: 800, fontSize: 16 }}>
            {data.system.services.redis.ok ? 'Ulangan' : 'Ulanmagan'}
          </div>
          <div className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {data.system.services.redis.latencyMs} ms
          </div>
        </div>

        <div className="glass-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Telegram Bot</span>
            <Bot size={16} color={data.bot.ok ? '#34d399' : '#fbbf24'} />
          </div>
          <div style={{ fontWeight: 800, fontSize: 16 }}>
            {data.bot.ok ? `@${data.bot.bot?.username}` : data.bot.configured ? 'Xatolik' : 'Sozlanmagan'}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {data.bot.ok ? 'Token tasdiqlangan' : 'TELEGRAM_BOT_TOKEN kerak'}
          </div>
        </div>

        <div className="glass-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>CPU / RAM</span>
            <Cpu size={16} color="#22d3ee" />
          </div>
          <div className="tabular" style={{ fontWeight: 800, fontSize: 15.5 }}>
            {data.system.cpu.usagePercentApprox}% • {data.system.memory.usedPercent}%
          </div>
          <div className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {data.system.memory.usedMb} / {data.system.memory.totalMb} MB
          </div>
        </div>

        {data.system.disk && (
          <div className="glass-card" style={{ padding: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Disk</span>
              <HardDrive size={16} color="#a78bfa" />
            </div>
            <div className="tabular" style={{ fontWeight: 800, fontSize: 15.5 }}>
              {data.system.disk.usedPercent}% band
            </div>
            <div className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {data.system.disk.usedGb} / {data.system.disk.totalGb} GB
            </div>
          </div>
        )}
      </div>

      {/* Controls & Queues */}
      <div className="grid-2">
        <div className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>Tizim boshqaruvi</h3>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, background: 'rgba(255,255,255,0.03)' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>Texnik ishlar rejimi</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Uptime: {formatUptime(data.system.uptimeSeconds)}</div>
            </div>
            <button
              className={`btn btn-sm ${data.settings.maintenance_mode ? 'btn-danger' : 'btn-secondary'}`}
              onClick={() => void handleToggleMaintenance()}
            >
              {data.settings.maintenance_mode ? 'O‘chirish' : 'Yoqish'}
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, background: 'rgba(255,255,255,0.03)' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>Vaqtinchalik media fayllar</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Avtomatik TTL tozalash tizimi</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => void handleCleanupMedia()} disabled={cleaning}>
              <Trash2 size={13} /> {cleaning ? 'Tozalanmoqda...' : 'Tozalash'}
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Navbat (Xabarnoma): kutmoqda {data.system.services.queues.broadcast.waiting}, faol {data.system.services.queues.broadcast.active}, xatolik {data.system.services.queues.broadcast.failed}
          </div>
        </div>

        <div className="glass-card" style={{ padding: 16 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Admin harakatlar jurnali</h3>
          {data.auditLogs.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Hozircha yozuvlar yo‘q.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, maxHeight: 220, overflowY: 'auto' }}>
              {data.auditLogs.map((l) => (
                <div
                  key={l.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 12,
                    padding: '7px 10px',
                    borderRadius: 10,
                    background: 'rgba(255,255,255,0.025)',
                  }}
                >
                  <span style={{ fontWeight: 600, color: '#c4b5fd' }}>{l.action}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{formatDateTime(l.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent AI Errors */}
      <div className="glass-card" style={{ padding: 16 }}>
        <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>So‘nggi AI API xatolari</h3>
        {data.ai.recentErrors.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#6ee7b7' }}>
            <CheckCircle2 size={16} /> Hozircha API xatolari qayd etilmagan.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Provayder</th>
                  <th>Tur</th>
                  <th>Kod</th>
                  <th>Xato matni</th>
                  <th>Sana</th>
                </tr>
              </thead>
              <tbody>
                {data.ai.recentErrors.map((e) => (
                  <tr key={e.id}>
                    <td style={{ fontWeight: 600 }}>{e.provider_name}</td>
                    <td>{e.modality}</td>
                    <td>
                      <span className="badge badge-rose">
                        <AlertTriangle size={11} /> {e.error_code || e.http_status || 'ERR'}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-secondary)', maxWidth: 320 }}>{e.error_message || '—'}</td>
                    <td style={{ color: 'var(--text-muted)' }}>{formatDateTime(e.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
