import { useCallback, useEffect, useState } from 'react';
import { Film, CheckCircle2, AlertCircle, Image as ImageIcon, Video, FileText } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateTime, formatNumber, searchTypeLabel } from '../../lib/format';
import type { MovieSearchItem } from '../../types/api';
import { EmptyState } from '../../components/EmptyState';

interface TopMovieRow {
  movie_title: string;
  movie_year: number | null;
  poster_url: string | null;
  total_searches?: number;
  found_count: number;
  image_count?: number;
  video_count?: number;
  text_count?: number;
  last_searched_at: string;
}

interface MissRow {
  query_summary: string;
  search_type: string;
  miss_count: number;
  last_searched_at: string;
}

interface MoviesResponse {
  topSearched: TopMovieRow[];
  topFound: TopMovieRow[];
  topNotFound: MissRow[];
  recent: MovieSearchItem[];
}

export function MoviesPage({ toast }: { toast: (type: 'success' | 'error' | 'info', text: string) => void }) {
  const [data, setData] = useState<MoviesResponse | null>(null);
  const [searchType, setSearchType] = useState<'all' | 'image' | 'video' | 'text'>('all');
  const [days, setDays] = useState<string>('0');
  const [tab, setTab] = useState<'top' | 'missed' | 'recent'>('top');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ searchType, days });
      const res = await apiRequest<MoviesResponse>(`/api/admin/movies?${qs}`);
      setData(res);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Kino statistikasini yuklab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, [searchType, days, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(1.35rem, 4vw, 1.7rem)', fontWeight: 800 }}>Kino qidiruvlari</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Eng ko‘p qidirilgan, topilgan va topilmagan kinolar tahlili
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="select" style={{ width: 'auto', minWidth: 132 }} value={searchType} onChange={(e) => setSearchType(e.target.value as typeof searchType)}>
            <option value="all">Barcha turlar</option>
            <option value="image">Rasm orqali</option>
            <option value="video">Video orqali</option>
            <option value="text">Voqea tasviri</option>
          </select>
          <select className="select" style={{ width: 'auto', minWidth: 132 }} value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="0">Barcha vaqt</option>
            <option value="1">Bugun</option>
            <option value="7">Oxirgi 7 kun</option>
            <option value="30">Oxirgi 30 kun</option>
          </select>
        </div>
      </div>

      <div className="segmented">
        <button className={tab === 'top' ? 'active' : ''} onClick={() => setTab('top')}>
          Eng ko‘p qidirilgan
        </button>
        <button className={tab === 'missed' ? 'active' : ''} onClick={() => setTab('missed')}>
          Topilmaganlar
        </button>
        <button className={tab === 'recent' ? 'active' : ''} onClick={() => setTab('recent')}>
          So‘nggi qidiruvlar
        </button>
      </div>

      {loading ? (
        <div className="grid-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 150 }} />
          ))}
        </div>
      ) : !data ? null : tab === 'top' ? (
        data.topSearched.length === 0 ? (
          <div className="glass-card">
            <EmptyState
              icon={Film}
              title="Hozircha qidiruvlar tarixi bo‘sh"
              description="Foydalanuvchilar bot yoki Mini App orqali kino qidirganida bu yerda posterlari bilan ko‘rinadi."
            />
          </div>
        ) : (
          <div className="grid-3">
            {data.topSearched.map((m, idx) => (
              <div key={m.movie_title} className="glass-card" style={{ padding: 14, display: 'flex', gap: 13, alignItems: 'center' }}>
                <div
                  style={{
                    width: 68,
                    height: 98,
                    borderRadius: 13,
                    overflow: 'hidden',
                    flexShrink: 0,
                    background: 'linear-gradient(155deg, rgba(139,92,246,0.28), rgba(34,211,238,0.18))',
                    border: '1px solid rgba(167,139,250,0.3)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'relative',
                  }}
                >
                  {m.poster_url ? (
                    <img
                      src={m.poster_url}
                      alt={m.movie_title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Film size={24} color="#c4b5fd" />
                  )}
                  <span
                    style={{
                      position: 'absolute',
                      top: 5,
                      left: 5,
                      padding: '2px 6px',
                      borderRadius: 7,
                      background: 'rgba(3,5,13,0.85)',
                      fontSize: 10.5,
                      fontWeight: 800,
                      color: '#67e8f9',
                    }}
                  >
                    #{idx + 1}
                  </span>
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 14.5, lineHeight: 1.25 }}>
                    {m.movie_title} {m.movie_year ? <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({m.movie_year})</span> : null}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                    <span className="badge badge-violet tabular">{formatNumber(m.total_searches ?? m.found_count)} qidiruv</span>
                    <span className="badge badge-emerald tabular">
                      <CheckCircle2 size={11} /> {formatNumber(m.found_count)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 9, fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <ImageIcon size={11} /> {m.image_count ?? 0}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Video size={11} /> {m.video_count ?? 0}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <FileText size={11} /> {m.text_count ?? 0}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                    {formatDateTime(m.last_searched_at)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === 'missed' ? (
        <div className="glass-card" style={{ padding: 6 }}>
          {data.topNotFound.length === 0 ? (
            <EmptyState icon={AlertCircle} title="Topilmagan qidiruvlar yo‘q" description="Barcha qidiruvlar muvaffaqiyatli yoki hali so‘rovlar yuborilmagan." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Qidiruv matni</th>
                    <th>Turi</th>
                    <th>Takrorlanish</th>
                    <th>Oxirgi sana</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topNotFound.map((row, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 600 }}>{row.query_summary}</td>
                      <td>
                        <span className="badge badge-cyan">{searchTypeLabel(row.search_type)}</span>
                      </td>
                      <td>
                        <span className="badge badge-amber tabular">{row.miss_count} marta</span>
                      </td>
                      <td style={{ color: 'var(--text-muted)' }}>{formatDateTime(row.last_searched_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="glass-card" style={{ padding: 6 }}>
          {data.recent.length === 0 ? (
            <EmptyState icon={Film} title="So‘nggi qidiruvlar yo‘q" description="Hali hech qanday qidiruv amalga oshirilmagan." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Kino / So‘rov</th>
                    <th>Foydalanuvchi</th>
                    <th>Turi</th>
                    <th>Holati</th>
                    <th>Sana</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{r.movie_title || 'Topilmagan'}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {r.query_summary || '—'}
                        </div>
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>{r.username ? `@${r.username}` : r.telegram_id}</td>
                      <td>
                        <span className="badge badge-violet">{searchTypeLabel(r.search_type)}</span>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            r.status === 'found' ? 'badge-emerald' : r.status === 'not_found' ? 'badge-amber' : 'badge-rose'
                          }`}
                        >
                          {r.status === 'found' ? 'Topildi' : r.status === 'not_found' ? 'Topilmadi' : 'Xatolik'}
                        </span>
                      </td>
                      <td style={{ color: 'var(--text-muted)' }}>{formatDateTime(r.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
