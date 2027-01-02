import { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Crown,
  History,
  MessageCircle,
  Image as ImageIcon,
  Video,
  FileText,
  Sparkles,
  ExternalLink,
  Send,
  Shield,
  Film,
  Upload,
  X,
} from 'lucide-react';
import { BrandMark } from '../../components/BrandMark';
import { apiRequest } from '../../lib/api';
import { formatDateTime, formatUzs, searchTypeLabel } from '../../lib/format';
import { openExternalUrl } from '../../lib/telegram';
import type { MovieSearchItem, PricingPlan, SessionResponse, UserProfile } from '../../types/api';

interface ActiveAd {
  id: string;
  title: string;
  body_text: string;
  media_type: 'none' | 'image' | 'video';
  media_url: string | null;
  target_url: string | null;
  partner_name: string;
}

interface Props {
  session: SessionResponse;
  toast: (type: 'success' | 'error' | 'info', text: string) => void;
  onReturnToAdmin?: () => void; // Passed ONLY when backend verified owner isAdmin === true
}

export function UserMiniApp({ session, toast, onReturnToAdmin }: Props) {
  const [tab, setTab] = useState<'search' | 'plans' | 'history' | 'support'>('search');
  const [profile, setProfile] = useState<UserProfile>(session.user);
  const [activeAd, setActiveAd] = useState<ActiveAd | null>(null);
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [history, setHistory] = useState<MovieSearchItem[]>([]);

  const [modality, setModality] = useState<'text' | 'image' | 'video'>('text');
  const [description, setDescription] = useState('');
  const [mediaFile, setMediaFile] = useState<{ name: string; mimeType: string; base64: string; previewUrl: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const [lastResult, setLastResult] = useState<{
    search: MovieSearchItem;
    originalTitle?: string | null;
    mediaType?: string;
    alternatives?: Array<{ title: string; originalTitle?: string; year?: number; confidence?: number }>;
    explanationUz: string | null;
  } | null>(null);
  const [brokenPosterIds, setBrokenPosterIds] = useState<Record<string, boolean>>({});

  const [supportCategory, setSupportCategory] = useState<'support' | 'ad_inquiry'>('support');
  const [supportText, setSupportText] = useState('');
  const [sendingSupport, setSendingSupport] = useState(false);

  const handleFileSelect = (file: File | undefined) => {
    if (!file) return;
    const maxBytes = modality === 'video' ? 10 * 1024 * 1024 : 8 * 1024 * 1024;
    if (file.size > maxBytes) {
      toast('error', `Fayl hajmi ${Math.round(maxBytes / (1024 * 1024))} MB dan oshmasligi kerak.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setMediaFile({ name: file.name, mimeType: file.type || (modality === 'video' ? 'video/mp4' : 'image/jpeg'), base64, previewUrl: dataUrl });
    };
    reader.readAsDataURL(file);
  };

  const refreshProfileAndAd = useCallback(async () => {
    try {
      const [pRes, adRes] = await Promise.all([
        apiRequest<{ user: UserProfile }>('/api/user/profile'),
        apiRequest<{ ad: ActiveAd | null }>('/api/user/ads/active'),
      ]);
      setProfile(pRes.user);
      setActiveAd(adRes.ad);
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    void refreshProfileAndAd();
    apiRequest<{ plans: PricingPlan[] }>('/api/user/plans')
      .then((r) => setPlans(r.plans))
      .catch(() => undefined);
  }, [refreshProfileAndAd]);

  useEffect(() => {
    if (tab === 'history') {
      apiRequest<{ items: MovieSearchItem[] }>('/api/user/searches')
        .then((r) => setHistory(r.items))
        .catch(() => undefined);
    }
  }, [tab]);

  const handleSearch = async () => {
    if (!mediaFile && description.trim().length < 2) {
      toast('info', 'Kino haqida qisqa tavsif yozing yoki fayl yuklang.');
      return;
    }
    setSearching(true);
    setLastResult(null);
    try {
      const res = await apiRequest<{
        search: MovieSearchItem;
        originalTitle?: string | null;
        mediaType?: string;
        alternatives?: Array<{ title: string; originalTitle?: string; year?: number; confidence?: number }>;
        explanationUz: string | null;
      }>('/api/user/search', {
        method: 'POST',
        body: JSON.stringify({
          modality,
          description: description.trim() || `${modality === 'video' ? 'Video' : 'Rasm'} fayl yuklandi`,
          mediaBase64: mediaFile?.base64,
          mimeType: mediaFile?.mimeType,
        }),
      });
      setLastResult(res);
      await refreshProfileAndAd();
      if (res.search.status === 'found') {
        toast('success', `Topildi: ${res.search.movie_title}`);
      } else if (res.search.status === 'failed') {
        toast('error', res.search.error_message || 'AI xizmati vaqtincha mavjud emas. Limitingiz qaytarildi.');
      } else {
        toast('info', 'Afsuski, kino aniq topilmadi.');
      }
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Qidiruvda xatolik');
    } finally {
      setSearching(false);
    }
  };

  const handleRequestPlan = async (planCode: string) => {
    try {
      const res = await apiRequest<{ messageUz: string }>('/api/user/payments', {
        method: 'POST',
        body: JSON.stringify({ planCode }),
      });
      toast('success', res.messageUz);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'So‘rov yuborilmadi');
    }
  };

  const handleSendSupport = async () => {
    if (supportText.trim().length < 3) return;
    setSendingSupport(true);
    try {
      const res = await apiRequest<{ messageUz: string }>('/api/user/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: supportCategory,
          subject: supportCategory === 'ad_inquiry' ? 'Reklama bo‘yicha murojaat' : 'Yordam murojaati',
          messageText: supportText.trim(),
        }),
      });
      toast('success', res.messageUz);
      setSupportText('');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Xabar yuborilmadi');
    } finally {
      setSendingSupport(false);
    }
  };

  const handleAdClick = async () => {
    if (!activeAd) return;
    apiRequest(`/api/user/ads/${activeAd.id}/click`, { method: 'POST' }).catch(() => undefined);
    if (activeAd.target_url) openExternalUrl(activeAd.target_url);
  };

  return (
    <div className="user-shell">
      {/* Header */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <BrandMark size={38} showText subtitle={profile.is_premium ? 'Premium obuna' : 'Kino topuvchi AI'} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="badge badge-cyan tabular">{profile.total_remaining} qidiruv</span>
          {onReturnToAdmin && (
            <button className="btn btn-secondary btn-sm" onClick={onReturnToAdmin}>
              <Shield size={13} /> Admin
            </button>
          )}
        </div>
      </header>

      {/* Conditional Ad Banner — rendered ONLY when global ads_enabled is ON & valid ad exists */}
      {activeAd && (
        <div
          className="glass-card"
          style={{
            padding: 13,
            borderColor: 'rgba(34,211,238,0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="badge badge-cyan">Reklama</span>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{activeAd.partner_name}</span>
          </div>
          {activeAd.media_url && activeAd.media_type === 'image' && (
            <img src={activeAd.media_url} alt={activeAd.title} style={{ width: '100%', maxHeight: 150, objectFit: 'cover', borderRadius: 12 }} />
          )}
          <div style={{ fontWeight: 700, fontSize: 14 }}>{activeAd.title}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{activeAd.body_text}</div>
          {activeAd.target_url && (
            <button className="btn btn-secondary btn-sm" onClick={() => void handleAdClick()}>
              <ExternalLink size={13} /> Batafsil ko‘rish
            </button>
          )}
        </div>
      )}

      {/* TAB: SEARCH */}
      {tab === 'search' && (
        <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="glass-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <h1 style={{ fontSize: 22, fontWeight: 800 }}>Qaysi kinoni qidiryapsiz?</h1>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                Kino skrinshoti, videosi yoki voqeasini tasvirlab yozing — sun’iy intellekt topishga yordam beradi.
              </p>
            </div>

            <div className="segmented" style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <button className={modality === 'text' ? 'active' : ''} onClick={() => { setModality('text'); setMediaFile(null); }}>
                <FileText size={13} style={{ marginRight: 4, verticalAlign: '-2px' }} /> Voqea
              </button>
              <button className={modality === 'image' ? 'active' : ''} onClick={() => { setModality('image'); setMediaFile(null); }}>
                <ImageIcon size={13} style={{ marginRight: 4, verticalAlign: '-2px' }} /> Rasm
              </button>
              <button className={modality === 'video' ? 'active' : ''} onClick={() => { setModality('video'); setMediaFile(null); }}>
                <Video size={13} style={{ marginRight: 4, verticalAlign: '-2px' }} /> Video
              </button>
            </div>

            {modality !== 'text' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    padding: '14px 16px',
                    borderRadius: 14,
                    border: '1px dashed rgba(103,232,249,0.45)',
                    background: 'rgba(34,211,238,0.06)',
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: 13,
                    color: '#67e8f9',
                  }}
                >
                  <Upload size={16} />
                  <span>{mediaFile ? mediaFile.name : modality === 'image' ? 'Skrinshot yuklash (maks 8 MB)' : 'Video yuklash (maks 10 MB)'}</span>
                  <input
                    type="file"
                    accept={modality === 'image' ? 'image/*' : 'video/mp4,video/webm,video/quicktime'}
                    style={{ display: 'none' }}
                    onChange={(e) => handleFileSelect(e.target.files?.[0])}
                  />
                </label>
                {mediaFile && (
                  <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--glass-border)' }}>
                    {modality === 'image' ? (
                      <img src={mediaFile.previewUrl} alt="Yuklangan rasm" style={{ width: '100%', maxHeight: 170, objectFit: 'cover', display: 'block' }} />
                    ) : (
                      <video src={mediaFile.previewUrl} controls style={{ width: '100%', maxHeight: 170, display: 'block' }} />
                    )}
                    <button
                      onClick={() => setMediaFile(null)}
                      style={{ position: 'absolute', top: 6, right: 6, background: 'rgba(0,0,0,0.75)', borderRadius: 99, padding: 5, color: '#fff' }}
                      aria-label="Faylni olib tashlash"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}

            <textarea
              className="textarea"
              style={{ minHeight: modality === 'text' ? 110 : 72 }}
              placeholder={
                modality === 'text'
                  ? 'Masalan: Yigit tushlar ichiga kirib g‘oya o‘g‘irlaydi, oxirida fırlanma to‘xtaydimi-yo‘qmi noma’lum qoladi...'
                  : 'Ixtiyoriy qo‘shimcha izoh yozishingiz mumkin...'
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <button className="btn btn-primary" disabled={searching || (!mediaFile && description.trim().length < 2)} onClick={() => void handleSearch()}>
              <Sparkles size={16} />
              <span>{searching ? 'Qidirilmoqda...' : 'Kinoni topish'}</span>
            </button>
          </div>

          {lastResult && (
            <div className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 13, alignItems: 'flex-start' }}>
                {lastResult.search.poster_url && !brokenPosterIds[lastResult.search.id] ? (
                  <img
                    src={lastResult.search.poster_url}
                    alt={lastResult.search.movie_title || 'Kino posteri'}
                    onError={() =>
                      setBrokenPosterIds((prev) => ({ ...prev, [lastResult.search.id]: true }))
                    }
                    style={{
                      width: 84,
                      height: 124,
                      objectFit: 'cover',
                      borderRadius: 12,
                      flexShrink: 0,
                      border: '1px solid rgba(167,139,250,0.35)',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: 84,
                      height: 124,
                      borderRadius: 12,
                      flexShrink: 0,
                      background: 'linear-gradient(155deg, rgba(139,92,246,0.28), rgba(34,211,238,0.18))',
                      border: '1px solid rgba(167,139,250,0.3)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Film size={26} color="#c4b5fd" />
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4, gap: 8 }}>
                    <span style={{ fontWeight: 800, fontSize: 16, lineHeight: 1.25 }}>
                      {lastResult.search.movie_title || 'Aniq topilmadi'}
                      {lastResult.search.movie_year ? (
                        <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}> ({lastResult.search.movie_year})</span>
                      ) : null}
                    </span>
                    <span className={`badge ${lastResult.search.status === 'found' ? 'badge-emerald' : lastResult.search.status === 'failed' ? 'badge-rose' : 'badge-amber'}`}>
                      {lastResult.search.status === 'found' ? 'Topildi' : lastResult.search.status === 'failed' ? 'Xatolik' : 'Noaniq'}
                    </span>
                  </div>
                  {lastResult.originalTitle &&
                    lastResult.originalTitle.toLowerCase() !== (lastResult.search.movie_title || '').toLowerCase() && (
                      <div style={{ fontSize: 12, color: '#67e8f9', marginBottom: 5 }}>{lastResult.originalTitle}</div>
                    )}
                  {lastResult.search.confidence !== null && lastResult.search.confidence !== undefined && (
                    <div style={{ marginBottom: 6 }}>
                      <span className="badge badge-cyan tabular">
                        Aniqlik: {Math.round(Number(lastResult.search.confidence))}%
                      </span>
                    </div>
                  )}
                  {lastResult.explanationUz && (
                    <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>{lastResult.explanationUz}</p>
                  )}
                  {lastResult.search.error_message && (
                    <p style={{ fontSize: 12.5, color: '#fda4af' }}>{lastResult.search.error_message}</p>
                  )}
                </div>
              </div>

              {lastResult.alternatives && lastResult.alternatives.length > 0 && (
                <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)' }}>O‘xshash variantlar:</div>
                  {lastResult.alternatives.map((alt, idx) => (
                    <div
                      key={`${alt.title}-${idx}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12.5,
                        padding: '6px 10px',
                        borderRadius: 10,
                        background: 'rgba(255,255,255,0.04)',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>
                        {alt.title}
                        {alt.year ? <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}> ({alt.year})</span> : null}
                      </span>
                      {alt.confidence !== undefined && (
                        <span className="badge badge-muted tabular">{alt.confidence}%</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: PLANS */}
      {tab === 'plans' && (
        <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ fontSize: 20, fontWeight: 800 }}>Tariflar va Premium</h2>
          {plans.map((p) => (
            <div
              key={p.code}
              className="glass-card"
              style={{
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                borderColor: p.plan_type === 'premium' ? 'rgba(251,191,36,0.45)' : undefined,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 800, fontSize: 15 }}>{p.title_uz}</span>
                {p.plan_type === 'premium' && (
                  <span className="badge badge-amber">
                    <Crown size={11} /> Tavsiya etiladi
                  </span>
                )}
              </div>
              <div className="tabular" style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 800 }}>
                {p.price_uzs === 0 ? 'Bepul' : formatUzs(p.price_uzs)}
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{p.description_uz}</p>
              {p.plan_type !== 'free' && (
                <button className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start', marginTop: 4 }} onClick={() => void handleRequestPlan(p.code)}>
                  Buyurtma berish
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* TAB: HISTORY */}
      {tab === 'history' && (
        <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ fontSize: 20, fontWeight: 800 }}>Qidiruvlar tarixi</h2>
          {history.length === 0 ? (
            <div className="glass-card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              <Film size={28} style={{ marginBottom: 8 }} />
              <div>Hozircha qidiruvlar yo‘q</div>
            </div>
          ) : (
            history.map((h) => (
              <div key={h.id} className="glass-card" style={{ padding: 12, display: 'flex', gap: 11, alignItems: 'center' }}>
                {h.poster_url && !brokenPosterIds[`h-${h.id}`] ? (
                  <img
                    src={h.poster_url}
                    alt={h.movie_title || 'Kino posteri'}
                    onError={() => setBrokenPosterIds((prev) => ({ ...prev, [`h-${h.id}`]: true }))}
                    style={{ width: 48, height: 70, objectFit: 'cover', borderRadius: 9, flexShrink: 0 }}
                  />
                ) : (
                  <div
                    style={{
                      width: 48,
                      height: 70,
                      borderRadius: 9,
                      flexShrink: 0,
                      background: 'rgba(139,92,246,0.16)',
                      border: '1px solid rgba(167,139,250,0.28)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Film size={18} color="#c4b5fd" />
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {h.movie_title || 'Topilmagan'}
                      {h.movie_year ? <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}> ({h.movie_year})</span> : null}
                    </span>
                    <span className="badge badge-violet">{searchTypeLabel(h.search_type)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {h.query_summary}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 5 }}>{formatDateTime(h.created_at)}</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: SUPPORT */}
      {tab === 'support' && (
        <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="glass-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ fontSize: 19, fontWeight: 800 }}>Admin bilan bog‘lanish</h2>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Savol, taklif yoki reklama hamkorligi bo‘yicha yozing. Javobni Telegram orqali olasiz.
            </p>
            <div className="segmented" style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
              <button className={supportCategory === 'support' ? 'active' : ''} onClick={() => setSupportCategory('support')}>
                Yordam
              </button>
              <button className={supportCategory === 'ad_inquiry' ? 'active' : ''} onClick={() => setSupportCategory('ad_inquiry')}>
                Reklama
              </button>
            </div>
            <textarea
              className="textarea"
              placeholder="Xabaringizni yozing..."
              value={supportText}
              onChange={(e) => setSupportText(e.target.value)}
            />
            <button className="btn btn-primary" disabled={sendingSupport || supportText.trim().length < 3} onClick={() => void handleSendSupport()}>
              <Send size={15} /> {sendingSupport ? 'Yuborilmoqda...' : 'Xabar yuborish'}
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => openExternalUrl(`https://t.me/${session.adminContact.replace(/^@/, '')}`)}
            >
              <ExternalLink size={15} /> {session.adminContact} ga yozish
            </button>
          </div>
        </div>
      )}

      {/* User Bottom Navigation (zero admin items!) */}
      <nav className="user-bottom-nav" aria-label="Asosiy menyu">
        <button className={tab === 'search' ? 'active' : ''} onClick={() => setTab('search')}>
          <Search size={19} />
          <span>Qidiruv</span>
        </button>
        <button className={tab === 'plans' ? 'active' : ''} onClick={() => setTab('plans')}>
          <Crown size={19} />
          <span>Tariflar</span>
        </button>
        <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
          <History size={19} />
          <span>Tarix</span>
        </button>
        <button className={tab === 'support' ? 'active' : ''} onClick={() => setTab('support')}>
          <MessageCircle size={19} />
          <span>Aloqa</span>
        </button>
      </nav>
    </div>
  );
}
