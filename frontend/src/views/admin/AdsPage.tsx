import { useCallback, useEffect, useState } from 'react';
import {
  Power,
  Megaphone,
  CheckCircle2,
  XCircle,
  Pause,
  Play,
  Plus,
  ExternalLink,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateShort, formatNumber, formatUzs } from '../../lib/format';
import { haptic, openExternalUrl } from '../../lib/telegram';
import type { AdCampaignItem } from '../../types/api';
import { EmptyState } from '../../components/EmptyState';

interface AdsResponse {
  items: AdCampaignItem[];
  adsEnabled: boolean;
  summary: {
    totalRevenueUzs: number;
    activeCount: number;
    pendingCount: number;
  };
}

export function AdsPage({
  toast,
  onToggleGlobal,
}: {
  toast: (type: 'success' | 'error' | 'info', text: string) => void;
  onToggleGlobal?: (enabled: boolean) => void;
}) {
  const [data, setData] = useState<AdsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [approveModal, setApproveModal] = useState<AdCampaignItem | null>(null);
  const [approvePrice, setApprovePrice] = useState('150000');
  const [approveStart, setApproveStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [approveEnd, setApproveEnd] = useState(() => new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10));

  const [createOpen, setCreateOpen] = useState(false);
  const [newAd, setNewAd] = useState({
    partnerName: '',
    partnerUsername: '',
    title: '',
    bodyText: '',
    mediaType: 'none' as 'none' | 'image' | 'video',
    mediaUrl: '',
    targetUrl: '',
    priceUzs: '150000',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AdsResponse>('/api/admin/ads');
      setData(res);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Reklamalarni yuklab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleGlobalToggle = async () => {
    if (!data) return;
    setToggling(true);
    const next = !data.adsEnabled;
    try {
      const res = await apiRequest<{ adsEnabled: boolean }>('/api/admin/ads/toggle', {
        method: 'POST',
        body: JSON.stringify({ enabled: next }),
      });
      setData((prev) => (prev ? { ...prev, adsEnabled: res.adsEnabled } : prev));
      onToggleGlobal?.(res.adsEnabled);
      haptic(res.adsEnabled ? 'success' : 'medium');
      toast(
        res.adsEnabled ? 'success' : 'info',
        res.adsEnabled
          ? 'Reklama tizimi YOQILDI! Faqat tasdiqlangan va muddati tugamagan reklamalar ko‘rsatiladi.'
          : 'Reklama tizimi O‘CHIRILDI! Bot va Mini App’da barcha reklamalar darhol to‘xtatildi.'
      );
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Holatni o‘zgartirib bo‘lmadi');
    } finally {
      setToggling(false);
    }
  };

  const handleApproveSubmit = async () => {
    if (!approveModal) return;
    setBusyId(approveModal.id);
    try {
      await apiRequest(`/api/admin/ads/${approveModal.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          priceUzs: Number(approvePrice) || 0,
          startsAt: new Date(`${approveStart}T00:00:00Z`).toISOString(),
          endsAt: new Date(`${approveEnd}T23:59:59Z`).toISOString(),
        }),
      });
      toast('success', 'Reklama tasdiqlandi!');
      setApproveModal(null);
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Tasdiqlab bo‘lmadi');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (id: string) => {
    setBusyId(id);
    try {
      await apiRequest(`/api/admin/ads/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin tomonidan rad etildi' }),
      });
      toast('info', 'Reklama rad etildi.');
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Rad etib bo‘lmadi');
    } finally {
      setBusyId(null);
    }
  };

  const handlePauseResume = async (ad: AdCampaignItem) => {
    setBusyId(ad.id);
    const nextStatus = ad.status === 'paused' ? 'approved' : 'paused';
    try {
      await apiRequest(`/api/admin/ads/${ad.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast('success', nextStatus === 'paused' ? 'Reklama vaqtincha to‘xtatildi.' : 'Reklama qayta faollashtirildi.');
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'O‘zgartirib bo‘lmadi');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAd = async () => {
    try {
      await apiRequest('/api/admin/ads', {
        method: 'POST',
        body: JSON.stringify({
          ...newAd,
          priceUzs: Number(newAd.priceUzs) || 0,
        }),
      });
      toast('success', 'Yangi reklama buyurtmasi qo‘shildi.');
      setCreateOpen(false);
      setNewAd({
        partnerName: '',
        partnerUsername: '',
        title: '',
        bodyText: '',
        mediaType: 'none',
        mediaUrl: '',
        targetUrl: '',
        priceUzs: '150000',
      });
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Qo‘shib bo‘lmadi');
    }
  };

  return (
    <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(1.35rem, 4vw, 1.7rem)', fontWeight: 800 }}>Reklama boshqaruvi</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Global ON/OFF kaliti bot va Mini App’dagi barcha reklamalarni bir zumda boshqaradi
          </p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
          <Plus size={15} /> Reklama qo‘shish
        </button>
      </div>

      {/* GIANT GLOBAL ON/OFF SWITCH */}
      <div className={`ads-power-switch ${data?.adsEnabled ? 'on' : 'off'}`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 200, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              className="pulse-dot"
              style={{
                width: 11,
                height: 11,
                borderRadius: '50%',
                background: data?.adsEnabled ? '#34d399' : '#fb7185',
                boxShadow: data?.adsEnabled ? '0 0 12px #34d399' : '0 0 12px #fb7185',
              }}
            />
            <span style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(1.1rem, 3.8vw, 1.4rem)', fontWeight: 800 }}>
              REKLAMALAR: {data?.adsEnabled ? 'YOQILGAN (ON)' : 'O‘CHIRILGAN (OFF)'}
            </span>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 560 }}>
            {data?.adsEnabled
              ? 'Hozir bot va Mini App’da faqat tasdiqlangan va muddati tugamagan reklamalar ko‘rsatilmoqda.'
              : 'Reklama tizimi to‘liq to‘xtatilgan. Bot va Mini App’da hech qanday reklama ko‘rsatilmaydi.'}
          </p>
        </div>

        <button
          id="global-ads-toggle"
          className={`power-toggle-btn ${data?.adsEnabled ? 'on' : 'off'}`}
          disabled={toggling || !data}
          onClick={() => void handleGlobalToggle()}
          aria-label={data?.adsEnabled ? 'Reklamalarni o‘chirish' : 'Reklamalarni yoqish'}
        >
          <div className="power-toggle-thumb">
            <Power size={22} strokeWidth={2.6} />
          </div>
        </button>
      </div>

      {/* Revenue Summary */}
      {data && (
        <div className="grid-3">
          <div className="glass-card" style={{ padding: 15, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Reklama tushumlari</div>
              <div className="tabular" style={{ fontSize: 19, fontWeight: 800, color: '#6ee7b7', marginTop: 3 }}>
                {formatUzs(data.summary.totalRevenueUzs)}
              </div>
            </div>
            <Wallet size={22} color="#34d399" />
          </div>
          <div className="glass-card" style={{ padding: 15, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Faol reklamalar</div>
              <div className="tabular" style={{ fontSize: 21, fontWeight: 800, color: '#67e8f9', marginTop: 3 }}>
                {data.summary.activeCount}
              </div>
            </div>
            <Megaphone size={22} color="#22d3ee" />
          </div>
          <div className="glass-card" style={{ padding: 15, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Yangi buyurtmalar</div>
              <div className="tabular" style={{ fontSize: 21, fontWeight: 800, color: '#fcd34d', marginTop: 3 }}>
                {data.summary.pendingCount}
              </div>
            </div>
            <CheckCircle2 size={22} color="#fbbf24" />
          </div>
        </div>
      )}

      {/* Campaigns List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {loading ? (
          <div className="skeleton" style={{ height: 180 }} />
        ) : !data || data.items.length === 0 ? (
          <div className="glass-card">
            <EmptyState
              icon={Megaphone}
              title="Reklama buyurtmalari yo‘q"
              description="Hamkorlar reklama yuborganida yoki siz qo‘lda qo‘shganingizda shu yerda boshqarishingiz mumkin."
            />
          </div>
        ) : (
          data.items.map((ad) => (
            <div key={ad.id} className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h3 style={{ fontSize: 15.5, fontWeight: 800 }}>{ad.title}</h3>
                    <span
                      className={`badge ${
                        ad.status === 'approved'
                          ? 'badge-emerald'
                          : ad.status === 'pending'
                            ? 'badge-amber'
                            : ad.status === 'paused'
                              ? 'badge-cyan'
                              : ad.status === 'expired'
                                ? 'badge-muted'
                                : 'badge-rose'
                      }`}
                    >
                      {ad.status === 'approved'
                        ? 'Tasdiqlangan'
                        : ad.status === 'pending'
                          ? 'Kutilmoqda'
                          : ad.status === 'paused'
                            ? 'To‘xtatilgan'
                            : ad.status === 'expired'
                              ? 'Muddati tugagan'
                              : 'Rad etilgan'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Hamkor: <strong style={{ color: 'var(--text-primary)' }}>{ad.partner_name}</strong>
                    {ad.partner_username ? ` (@${ad.partner_username})` : ''}
                    {ad.contact_info ? ` • ${ad.contact_info}` : ''}
                  </div>
                </div>
                <div className="tabular" style={{ fontSize: 16, fontWeight: 800, color: '#6ee7b7' }}>
                  {formatUzs(ad.price_uzs)}
                </div>
              </div>

              <div style={{ fontSize: 13, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{ad.body_text}</div>

              {ad.media_url && ad.media_type === 'image' && (
                <img
                  src={ad.media_url}
                  alt={ad.title}
                  style={{ width: '100%', maxHeight: 210, objectFit: 'cover', borderRadius: 14, border: '1px solid var(--glass-border)' }}
                />
              )}
              {ad.media_url && ad.media_type === 'video' && (
                <video
                  src={ad.media_url}
                  controls
                  style={{ width: '100%', maxHeight: 220, borderRadius: 14, border: '1px solid var(--glass-border)' }}
                />
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingTop: 6, borderTop: '1px solid var(--glass-border)' }}>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-muted)' }} className="tabular">
                  <span>Boshlanish: {formatDateShort(ad.starts_at)}</span>
                  <span>Tugash: {formatDateShort(ad.ends_at)}</span>
                  <span>Ko‘rishlar: <strong style={{ color: '#f8fafc' }}>{formatNumber(ad.impressions)}</strong></span>
                  <span>Bosishlar: <strong style={{ color: '#67e8f9' }}>{formatNumber(ad.clicks)}</strong></span>
                </div>

                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  {ad.partner_username && (
                    <button className="btn btn-secondary btn-sm" onClick={() => openExternalUrl(`https://t.me/${ad.partner_username}`)}>
                      <ExternalLink size={13} /> Hamkor
                    </button>
                  )}
                  {ad.status === 'pending' && (
                    <>
                      <button
                        className="btn btn-emerald btn-sm"
                        onClick={() => {
                          setApproveModal(ad);
                          setApprovePrice(String(ad.price_uzs || 150000));
                        }}
                      >
                        <CheckCircle2 size={13} /> Tasdiqlash
                      </button>
                      <button className="btn btn-danger btn-sm" disabled={busyId === ad.id} onClick={() => void handleReject(ad.id)}>
                        <XCircle size={13} /> Rad etish
                      </button>
                    </>
                  )}
                  {(ad.status === 'approved' || ad.status === 'paused') && (
                    <button className="btn btn-secondary btn-sm" disabled={busyId === ad.id} onClick={() => void handlePauseResume(ad)}>
                      {ad.status === 'paused' ? <Play size={13} /> : <Pause size={13} />}
                      {ad.status === 'paused' ? 'Davom ettirish' : 'Pauza'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Approve Modal */}
      {approveModal && (
        <div className="overlay" onClick={() => setApproveModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>Reklamani tasdiqlash</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label className="field-label">Reklama narxi (so‘m)</label>
                <input type="number" className="input" value={approvePrice} onChange={(e) => setApprovePrice(e.target.value)} />
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Boshlanish sanasi</label>
                  <input type="date" className="input" value={approveStart} onChange={(e) => setApproveStart(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">Tugash sanasi</label>
                  <input type="date" className="input" value={approveEnd} onChange={(e) => setApproveEnd(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
                <button className="btn btn-secondary" onClick={() => setApproveModal(null)}>Bekor qilish</button>
                <button className="btn btn-emerald" disabled={busyId === approveModal.id} onClick={() => void handleApproveSubmit()}>
                  Tasdiqlash
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Ad Modal */}
      {createOpen && (
        <div className="overlay" onClick={() => setCreateOpen(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>Yangi reklama qo‘shish</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="grid-2">
                <div>
                  <label className="field-label">Hamkor nomi</label>
                  <input className="input" value={newAd.partnerName} onChange={(e) => setNewAd({ ...newAd, partnerName: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Telegram username</label>
                  <input className="input" placeholder="@hamkor" value={newAd.partnerUsername} onChange={(e) => setNewAd({ ...newAd, partnerUsername: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="field-label">Reklama sarlavhasi</label>
                <input className="input" value={newAd.title} onChange={(e) => setNewAd({ ...newAd, title: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Reklama matni</label>
                <textarea className="textarea" value={newAd.bodyText} onChange={(e) => setNewAd({ ...newAd, bodyText: e.target.value })} />
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Media turi</label>
                  <select className="select" value={newAd.mediaType} onChange={(e) => setNewAd({ ...newAd, mediaType: e.target.value as 'none' | 'image' | 'video' })}>
                    <option value="none">Yo‘q</option>
                    <option value="image">Rasm</option>
                    <option value="video">Video</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Narxi (so‘m)</label>
                  <input type="number" className="input" value={newAd.priceUzs} onChange={(e) => setNewAd({ ...newAd, priceUzs: e.target.value })} />
                </div>
              </div>
              {newAd.mediaType !== 'none' && (
                <div>
                  <label className="field-label">Media URL</label>
                  <input className="input" placeholder="https://..." value={newAd.mediaUrl} onChange={(e) => setNewAd({ ...newAd, mediaUrl: e.target.value })} />
                </div>
              )}
              <div>
                <label className="field-label">Havola (ixtiyoriy)</label>
                <input className="input" placeholder="https://t.me/..." value={newAd.targetUrl} onChange={(e) => setNewAd({ ...newAd, targetUrl: e.target.value })} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
                <button className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Bekor qilish</button>
                <button className="btn btn-primary" disabled={!newAd.partnerName || !newAd.title || !newAd.bodyText} onClick={() => void handleCreateAd()}>
                  Saqlash
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
