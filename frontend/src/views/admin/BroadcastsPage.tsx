import { useCallback, useEffect, useState } from 'react';
import { Send, Plus, Trash2, Users, Crown, Sparkles, XCircle, Eye } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateTime, formatNumber } from '../../lib/format';
import type { BroadcastItem } from '../../types/api';
import { ConfirmModal } from '../../components/ConfirmModal';
import { EmptyState } from '../../components/EmptyState';

export function BroadcastsPage({ toast }: { toast: (type: 'success' | 'error' | 'info', text: string) => void }) {
  const [items, setItems] = useState<BroadcastItem[]>([]);
  const [counts, setCounts] = useState({ all: 0, premium: 0, free: 0 });
  const [segment, setSegment] = useState<'all' | 'premium' | 'free'>('all');
  const [messageText, setMessageText] = useState('');
  const [mediaType, setMediaType] = useState<'none' | 'image' | 'video'>('none');
  const [mediaUrl, setMediaUrl] = useState('');
  const [buttons, setButtons] = useState<Array<{ text: string; url: string }>>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{
        items: BroadcastItem[];
        audienceCounts: { all: number; premium: number; free: number };
      }>('/api/admin/broadcasts');
      setItems(res.items);
      setCounts(res.audienceCounts);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Xabarnomalarni yuklab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  const handleAddButton = () => {
    if (buttons.length >= 5) return;
    setButtons((prev) => [...prev, { text: '', url: 'https://' }]);
  };

  const handleSend = async () => {
    setSubmitting(true);
    try {
      const validButtons = buttons.filter((b) => b.text.trim() && /^https?:\/\//i.test(b.url.trim()));
      await apiRequest('/api/admin/broadcasts', {
        method: 'POST',
        body: JSON.stringify({
          targetSegment: segment,
          messageText: messageText.trim(),
          mediaType,
          mediaUrl: mediaType !== 'none' ? mediaUrl.trim() : '',
          buttons: validButtons,
        }),
      });
      toast('success', 'Xabarnoma navbatga qo‘yildi va yuborish boshlandi!');
      setPreviewOpen(false);
      setMessageText('');
      setMediaType('none');
      setMediaUrl('');
      setButtons([]);
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Yuborishda xatolik');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await apiRequest(`/api/admin/broadcasts/${id}/cancel`, { method: 'POST' });
      toast('info', 'Xabarnoma to‘xtatildi.');
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'To‘xtatib bo‘lmadi');
    }
  };

  const selectedCount = counts[segment];

  return (
    <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h1 style={{ fontSize: 'clamp(1.35rem, 4vw, 1.7rem)', fontWeight: 800 }}>Xabarnomalar</h1>
        <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
          Navbat va tezlik cheklovi bilan barcha, Premium yoki bepul foydalanuvchilarga ommaviy xabar yuborish
        </p>
      </div>

      {/* Composer */}
      <div className="glass-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 15 }}>
        <div>
          <label className="field-label">Auditoriyani tanlang</label>
          <div className="grid-3" style={{ gap: 10 }}>
            {[
              { id: 'all' as const, label: 'Barcha foydalanuvchilar', count: counts.all, icon: Users },
              { id: 'premium' as const, label: 'Faqat Premium', count: counts.premium, icon: Crown },
              { id: 'free' as const, label: 'Faqat bepul tarif', count: counts.free, icon: Sparkles },
            ].map((opt) => {
              const Icon = opt.icon;
              const active = segment === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => setSegment(opt.id)}
                  style={{
                    padding: 13,
                    borderRadius: 15,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    textAlign: 'left',
                    background: active ? 'linear-gradient(135deg, rgba(139,92,246,0.32), rgba(34,211,238,0.18))' : 'rgba(255,255,255,0.035)',
                    border: active ? '1px solid rgba(167,139,250,0.48)' : '1px solid var(--glass-border)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13 }}>
                    <Icon size={16} color={active ? '#67e8f9' : 'var(--text-secondary)'} />
                    {opt.label}
                  </span>
                  <span className="badge badge-cyan tabular">{formatNumber(opt.count)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid-2">
          <div>
            <label className="field-label">Media turi</label>
            <select className="select" value={mediaType} onChange={(e) => setMediaType(e.target.value as typeof mediaType)}>
              <option value="none">Faqat matn</option>
              <option value="image">Rasm bilan (URL)</option>
              <option value="video">Video bilan (URL)</option>
            </select>
          </div>
          {mediaType !== 'none' && (
            <div>
              <label className="field-label">{mediaType === 'image' ? 'Rasm havolasi (https://...)' : 'Video havolasi (https://...)'}</label>
              <input
                className="input"
                placeholder="https://example.com/media..."
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
              />
            </div>
          )}
        </div>

        <div>
          <label className="field-label">Xabar matni (HTML teglar qo‘llab-quvvatlanadi: &lt;b&gt;, &lt;i&gt;, &lt;a&gt;)</label>
          <textarea
            className="textarea"
            style={{ minHeight: 120 }}
            placeholder="Assalomu alaykum! CineFinder AI'da yangi imkoniyatlar qo‘shildi..."
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
          />
        </div>

        {/* Inline buttons builder */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <label className="field-label" style={{ marginBottom: 0 }}>Tugmalar (ixtiyoriy, maks 5 ta)</label>
            <button className="btn btn-secondary btn-sm" onClick={handleAddButton} disabled={buttons.length >= 5}>
              <Plus size={13} /> Tugma qo‘shish
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {buttons.map((b, idx) => (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: 8 }}>
                <input
                  className="input"
                  placeholder="Tugma matni"
                  value={b.text}
                  onChange={(e) => {
                    const copy = [...buttons];
                    copy[idx] = { ...copy[idx], text: e.target.value };
                    setButtons(copy);
                  }}
                />
                <input
                  className="input"
                  placeholder="https://t.me/..."
                  value={b.url}
                  onChange={(e) => {
                    const copy = [...buttons];
                    copy[idx] = { ...copy[idx], url: e.target.value };
                    setButtons(copy);
                  }}
                />
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => setButtons(buttons.filter((_, i) => i !== idx))}
                  aria-label="O‘chirish"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary"
            disabled={!messageText.trim() || (mediaType !== 'none' && !mediaUrl.trim())}
            onClick={() => setPreviewOpen(true)}
          >
            <Eye size={15} /> Ko‘rish va tasdiqlash ({formatNumber(selectedCount)})
          </button>
        </div>
      </div>

      {/* History & Live Queue Progress */}
      <div className="glass-card" style={{ padding: 16 }}>
        <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Yuborilgan xabarnomalar tarixi</h3>
        {loading ? (
          <div className="skeleton" style={{ height: 120 }} />
        ) : items.length === 0 ? (
          <EmptyState icon={Send} title="Xabarnomalar tarixi bo‘sh" description="Birinchi ommaviy xabaringiz shu yerda jarayon ko‘rsatkichlari bilan chiqadi." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {items.map((b) => {
              const pct = b.total_targets > 0 ? Math.min(100, Math.round((b.sent_count / b.total_targets) * 100)) : 100;
              return (
                <div
                  key={b.id}
                  style={{
                    padding: 14,
                    borderRadius: 15,
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--glass-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span
                        className={`badge ${
                          b.status === 'completed'
                            ? 'badge-emerald'
                            : b.status === 'sending' || b.status === 'queued'
                              ? 'badge-cyan'
                              : b.status === 'failed'
                                ? 'badge-rose'
                                : 'badge-muted'
                        }`}
                      >
                        {b.status === 'completed'
                          ? 'Yakunlandi'
                          : b.status === 'sending'
                            ? 'Yuborilmoqda...'
                            : b.status === 'queued'
                              ? 'Navbatda'
                              : b.status === 'cancelled'
                                ? 'Bekor qilindi'
                                : 'Xatolik'}
                      </span>
                      <span className="badge badge-violet">
                        {b.target_segment === 'all' ? 'Barchaga' : b.target_segment === 'premium' ? 'Premium' : 'Bepul'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{formatDateTime(b.created_at)}</span>
                      {(b.status === 'queued' || b.status === 'sending') && (
                        <button className="btn btn-danger btn-sm" onClick={() => void handleCancel(b.id)}>
                          <XCircle size={13} /> To‘xtatish
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
                    {b.message_text.slice(0, 240)}{b.message_text.length > 240 ? '...' : ''}
                  </div>
                  {b.error_summary && <div style={{ fontSize: 12, color: '#fda4af' }}>{b.error_summary}</div>}
                  <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: 'var(--grad-brand)', transition: 'width 0.35s ease' }} />
                  </div>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12 }} className="tabular">
                    <span>Jami: <strong>{b.total_targets}</strong></span>
                    <span style={{ color: '#67e8f9' }}>Yuborilgan: <strong>{b.sent_count}</strong></span>
                    <span style={{ color: '#6ee7b7' }}>Yetkazilgan: <strong>{b.delivered_count}</strong></span>
                    <span style={{ color: '#fda4af' }}>Xatolik: <strong>{b.failed_count}</strong></span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Preview & Confirm Modal */}
      <ConfirmModal
        open={previewOpen}
        title="Xabarnomani tasdiqlang"
        description={`Bu xabar ${formatNumber(selectedCount)} ta foydalanuvchiga Telegram Bot API orqali navbat bilan yuboriladi.`}
        confirmText="Ha, yuborishni boshlash"
        loading={submitting}
        onConfirm={() => void handleSend()}
        onClose={() => setPreviewOpen(false)}
      >
        <div
          style={{
            padding: 14,
            borderRadius: 16,
            background: 'rgba(4,8,22,0.85)',
            border: '1px solid rgba(167,139,250,0.32)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {mediaType === 'image' && mediaUrl && (
            <img src={mediaUrl} alt="Xabarnoma rasmi" style={{ width: '100%', maxHeight: 200, objectFit: 'cover', borderRadius: 12 }} />
          )}
          {mediaType === 'video' && mediaUrl && (
            <div className="badge badge-cyan">Video: {mediaUrl}</div>
          )}
          <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{messageText}</div>
          {buttons.filter((b) => b.text.trim()).length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {buttons.filter((b) => b.text.trim()).map((b, i) => (
                <div
                  key={i}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 10,
                    background: 'rgba(34,211,238,0.12)',
                    border: '1px solid rgba(34,211,238,0.3)',
                    textAlign: 'center',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: '#67e8f9',
                  }}
                >
                  {b.text}
                </div>
              ))}
            </div>
          )}
        </div>
      </ConfirmModal>
    </div>
  );
}
