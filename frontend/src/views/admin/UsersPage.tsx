import { useCallback, useEffect, useState } from 'react';
import { Search, Users, Crown, Ban, CheckCircle2, Plus, History, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateTime, formatNumber, searchTypeLabel } from '../../lib/format';
import type { AdminUserItem, MovieSearchItem } from '../../types/api';
import { EmptyState } from '../../components/EmptyState';

interface Props {
  toast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function UsersPage({ toast }: Props) {
  const [items, setItems] = useState<AdminUserItem[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'premium' | 'free' | 'blocked'>('all');
  const [loading, setLoading] = useState(true);

  const [creditUser, setCreditUser] = useState<AdminUserItem | null>(null);
  const [creditAmount, setCreditAmount] = useState('5');
  const [historyUser, setHistoryUser] = useState<AdminUserItem | null>(null);
  const [historyItems, setHistoryItems] = useState<MovieSearchItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ filter, limit: '50' });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiRequest<{ items: AdminUserItem[]; total: number }>(`/api/admin/users?${qs}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Foydalanuvchilarni yuklab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, [filter, search, toast]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 180);
    return () => clearTimeout(t);
  }, [load]);

  const handleToggleBlock = async (user: AdminUserItem) => {
    setBusyId(user.id);
    try {
      await apiRequest(`/api/admin/users/${user.id}/block`, {
        method: 'POST',
        body: JSON.stringify({ blocked: !user.is_blocked }),
      });
      toast('success', user.is_blocked ? 'Foydalanuvchi blokdan chiqarildi.' : 'Foydalanuvchi bloklandi.');
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Amal bajarilmadi');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddCredits = async () => {
    if (!creditUser) return;
    const amount = Number(creditAmount);
    if (!Number.isFinite(amount) || amount === 0) {
      toast('error', 'To‘g‘ri miqdor kiriting');
      return;
    }
    setBusyId(creditUser.id);
    try {
      await apiRequest(`/api/admin/users/${creditUser.id}/credits`, {
        method: 'POST',
        body: JSON.stringify({ amount }),
      });
      toast('success', `${amount} ta qo‘shimcha qidiruv qo‘shildi.`);
      setCreditUser(null);
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Qo‘shib bo‘lmadi');
    } finally {
      setBusyId(null);
    }
  };

  const openHistory = async (user: AdminUserItem) => {
    setHistoryUser(user);
    setHistoryLoading(true);
    try {
      const res = await apiRequest<{ items: MovieSearchItem[] }>(`/api/admin/users/${user.id}/history`);
      setHistoryItems(res.items);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Tarixni yuklab bo‘lmadi');
    } finally {
      setHistoryLoading(false);
    }
  };

  return (
    <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(1.35rem, 4vw, 1.7rem)', fontWeight: 800 }}>Foydalanuvchilar</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Jami topilgan: <strong style={{ color: '#f8fafc' }}>{formatNumber(total)}</strong> nafar
          </p>
        </div>

        <div className="segmented">
          {([
            ['all', 'Barchasi'],
            ['premium', 'Premium'],
            ['free', 'Bepul'],
            ['blocked', 'Bloklangan'],
          ] as const).map(([id, label]) => (
            <button key={id} className={filter === id ? 'active' : ''} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Search bar */}
      <div className="glass-card" style={{ padding: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
        <Search size={18} color="var(--text-muted)" />
        <input
          className="input"
          style={{ border: 'none', background: 'transparent', padding: '4px 0', boxShadow: 'none' }}
          placeholder="Telegram ID, @username yoki ism bo‘yicha qidirish..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search && (
          <button onClick={() => setSearch('')} style={{ color: 'var(--text-muted)' }}>
            <X size={16} />
          </button>
        )}
      </div>

      {/* Users list */}
      <div className="glass-card" style={{ padding: loading ? 16 : 6 }}>
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton" style={{ height: 64 }} />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Foydalanuvchilar topilmadi"
            description="Qidiruv shartiga mos foydalanuvchi yo‘q yoki bazaga hali foydalanuvchilar qo‘shilmagan."
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Foydalanuvchi</th>
                  <th>Telegram ID</th>
                  <th>Tarif</th>
                  <th>Qolgan limit</th>
                  <th>Qidiruvlar</th>
                  <th>Amallar</th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div style={{ fontWeight: 700, color: '#f8fafc' }}>
                        {`${u.first_name} ${u.last_name}`.trim() || 'Foydalanuvchi'}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {u.username ? `@${u.username}` : 'username yo‘q'}
                      </div>
                    </td>
                    <td className="tabular" style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                      {u.telegram_id}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {u.is_premium ? (
                          <span className="badge badge-amber">
                            <Crown size={11} /> Premium
                          </span>
                        ) : (
                          <span className="badge badge-muted">Bepul</span>
                        )}
                        {u.is_blocked && <span className="badge badge-rose">Bloklangan</span>}
                      </div>
                    </td>
                    <td className="tabular">
                      <span style={{ fontWeight: 700, color: '#67e8f9' }}>{u.total_remaining}</span>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {' '}({u.remaining_daily} kunlik + {u.extra_credits} qo‘sh.)
                      </span>
                    </td>
                    <td className="tabular">{formatNumber(u.total_searches)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setCreditUser(u);
                            setCreditAmount('5');
                          }}
                          title="Qo‘shimcha qidiruv berish"
                        >
                          <Plus size={13} /> Limit
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => void openHistory(u)}
                          title="Qidiruv tarixi"
                        >
                          <History size={13} /> Tarix
                        </button>
                        <button
                          className={`btn btn-sm ${u.is_blocked ? 'btn-emerald' : 'btn-danger'}`}
                          disabled={busyId === u.id}
                          onClick={() => void handleToggleBlock(u)}
                        >
                          {u.is_blocked ? <CheckCircle2 size={13} /> : <Ban size={13} />}
                          {u.is_blocked ? 'Ochish' : 'Bloklash'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add credits modal */}
      {creditUser && (
        <div className="overlay" onClick={() => setCreditUser(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 17, fontWeight: 800, marginBottom: 6 }}>Qo‘shimcha qidiruv berish</h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 14 }}>
              {creditUser.first_name} ({creditUser.username ? `@${creditUser.username}` : creditUser.telegram_id})
            </p>
            <label className="field-label">Qo‘shiladigan qidiruvlar soni</label>
            <input
              type="number"
              className="input"
              value={creditAmount}
              onChange={(e) => setCreditAmount(e.target.value)}
              min={1}
              max={1000}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              {[5, 10, 25, 50].map((n) => (
                <button key={n} className="btn btn-secondary btn-sm" onClick={() => setCreditAmount(String(n))}>
                  +{n}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              <button className="btn btn-secondary" onClick={() => setCreditUser(null)}>
                Bekor qilish
              </button>
              <button className="btn btn-primary" onClick={() => void handleAddCredits()} disabled={busyId === creditUser.id}>
                Saqlash
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search history modal */}
      {historyUser && (
        <div className="overlay" onClick={() => setHistoryUser(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <h3 style={{ fontSize: 17, fontWeight: 800 }}>Qidiruv tarixi</h3>
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  {historyUser.first_name} • ID: {historyUser.telegram_id}
                </p>
              </div>
              <button onClick={() => setHistoryUser(null)} style={{ color: 'var(--text-muted)' }}>
                <X size={19} />
              </button>
            </div>

            {historyLoading ? (
              <div className="skeleton" style={{ height: 140 }} />
            ) : historyItems.length === 0 ? (
              <EmptyState icon={History} title="Tarix bo‘sh" description="Bu foydalanuvchi hali kino qidirmagan." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {historyItems.map((h) => (
                  <div
                    key={h.id}
                    style={{
                      padding: 12,
                      borderRadius: 14,
                      background: 'rgba(255,255,255,0.035)',
                      border: '1px solid var(--glass-border)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                      <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                        {h.movie_title || 'Topilmagan so‘rov'}
                      </span>
                      <span
                        className={`badge ${
                          h.status === 'found' ? 'badge-emerald' : h.status === 'not_found' ? 'badge-amber' : 'badge-rose'
                        }`}
                      >
                        {h.status === 'found' ? 'Topildi' : h.status === 'not_found' ? 'Topilmadi' : 'Xatolik'}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{h.query_summary || '—'}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 5 }}>
                      {searchTypeLabel(h.search_type)} • {formatDateTime(h.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
