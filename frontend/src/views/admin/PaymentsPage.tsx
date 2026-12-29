import { useCallback, useEffect, useState } from 'react';
import { Crown, CheckCircle2, XCircle, Wallet, Info, Sparkles } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateShort, formatDateTime, formatUzs } from '../../lib/format';
import type { PaymentItem, PricingPlan } from '../../types/api';
import { EmptyState } from '../../components/EmptyState';

interface ProviderStatus {
  providerName: string | null;
  configured: boolean;
  mode: string;
  noteUz: string;
}

export function PaymentsPage({ toast }: { toast: (type: 'success' | 'error' | 'info', text: string) => void }) {
  const [items, setItems] = useState<PaymentItem[]>([]);
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [provider, setProvider] = useState<ProviderStatus | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const res = await apiRequest<{ items: PaymentItem[]; plans: PricingPlan[]; provider: ProviderStatus }>(
        `/api/admin/payments${qs}`
      );
      setItems(res.items);
      setPlans(res.plans);
      setProvider(res.provider);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'To‘lovlarni yuklab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleApprove = async (id: string) => {
    setBusyId(id);
    try {
      await apiRequest(`/api/admin/payments/${id}/approve`, { method: 'POST' });
      toast('success', 'To‘lov tasdiqlandi va foydalanuvchi hisobiga qo‘shildi.');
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
      await apiRequest(`/api/admin/payments/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin tomonidan rad etildi' }),
      });
      toast('info', 'To‘lov rad etildi.');
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Rad etib bo‘lmadi');
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePremium = async (userId: string, grant: boolean) => {
    setBusyId(userId);
    try {
      await apiRequest(`/api/admin/users/${userId}/premium`, {
        method: 'POST',
        body: JSON.stringify({ action: grant ? 'grant' : 'revoke', days: 30 }),
      });
      toast('success', grant ? '30 kunlik Premium berildi.' : 'Premium bekor qilindi.');
      await load();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Amal bajarilmadi');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h1 style={{ fontSize: 'clamp(1.35rem, 4vw, 1.7rem)', fontWeight: 800 }}>Premium va to‘lovlar</h1>
        <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
          Tarif narxlari, obunalar va to‘lovlarni tasdiqlash markazi
        </p>
      </div>

      {/* Honest Payment Provider Status Banner */}
      {provider && (
        <div
          className="glass-card"
          style={{
            padding: 14,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 11,
            borderColor: provider.configured ? 'rgba(52,211,153,0.38)' : 'rgba(251,191,36,0.38)',
            background: provider.configured ? 'rgba(52,211,153,0.08)' : 'rgba(251,191,36,0.07)',
          }}
        >
          <Info size={18} color={provider.configured ? '#34d399' : '#fbbf24'} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5, color: provider.configured ? '#6ee7b7' : '#fcd34d' }}>
              To‘lov provayderi holati: {provider.configured ? provider.providerName : 'Ulanmagan (Qo‘lda tasdiqlash)'}
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>{provider.noteUz}</p>
          </div>
        </div>
      )}

      {/* Exact Pricing Grid */}
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
        {plans.map((plan) => (
          <div
            key={plan.code}
            className="glass-card"
            style={{
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              borderColor: plan.plan_type === 'premium' ? 'rgba(251,191,36,0.42)' : undefined,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className={`badge ${plan.plan_type === 'premium' ? 'badge-amber' : plan.plan_type === 'credits' ? 'badge-cyan' : 'badge-muted'}`}>
                {plan.plan_type === 'premium' ? <Crown size={11} /> : <Sparkles size={11} />}
                {plan.plan_type === 'premium' ? 'Premium' : plan.plan_type === 'credits' ? 'Paket' : 'Bepul'}
              </span>
            </div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{plan.title_uz}</div>
            <div className="tabular" style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 800, color: '#f8fafc' }}>
              {plan.price_uzs === 0 ? 'Bepul' : formatUzs(plan.price_uzs)}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{plan.description_uz}</div>
          </div>
        ))}
      </div>

      {/* Filter */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <h3 style={{ fontSize: 15, fontWeight: 700 }}>To‘lovlar tarixi</h3>
        <div className="segmented">
          {([
            ['all', 'Barchasi'],
            ['pending', 'Kutilmoqda'],
            ['approved', 'Tasdiqlangan'],
            ['rejected', 'Rad etilgan'],
          ] as const).map(([id, label]) => (
            <button key={id} className={statusFilter === id ? 'active' : ''} onClick={() => setStatusFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Payments table */}
      <div className="glass-card" style={{ padding: loading ? 16 : 6 }}>
        {loading ? (
          <div className="skeleton" style={{ height: 150 }} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="To‘lovlar hozircha mavjud emas"
            description="Foydalanuvchilar tarif sotib olish uchun so‘rov yuborganida bu yerda tasdiqlash uchun chiqadi."
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Foydalanuvchi</th>
                  <th>Tarif / Summa</th>
                  <th>Holati</th>
                  <th>Premium tugash</th>
                  <th>Sana</th>
                  <th>Amallar</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{p.first_name || 'Foydalanuvchi'}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {p.username ? `@${p.username}` : p.telegram_id}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.plan_title}</div>
                      <div className="tabular" style={{ fontSize: 12.5, color: '#6ee7b7', fontWeight: 700 }}>
                        {formatUzs(p.amount_uzs)}
                      </div>
                      {p.receipt_note && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Izoh: {p.receipt_note}</div>
                      )}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          p.status === 'approved' ? 'badge-emerald' : p.status === 'pending' ? 'badge-amber' : 'badge-rose'
                        }`}
                      >
                        {p.status === 'approved' ? 'Tasdiqlangan' : p.status === 'pending' ? 'Kutilmoqda' : 'Rad etilgan'}
                      </span>
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>
                      {p.is_premium ? formatDateShort(p.premium_expires_at) : '—'}
                    </td>
                    <td style={{ color: 'var(--text-muted)' }}>{formatDateTime(p.created_at)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {p.status === 'pending' && (
                          <>
                            <button
                              className="btn btn-emerald btn-sm"
                              disabled={busyId === p.id}
                              onClick={() => void handleApprove(p.id)}
                            >
                              <CheckCircle2 size={13} /> Tasdiqlash
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={busyId === p.id}
                              onClick={() => void handleReject(p.id)}
                            >
                              <XCircle size={13} /> Rad etish
                            </button>
                          </>
                        )}
                        {p.is_premium && (
                          <button
                            className="btn btn-secondary btn-sm"
                            disabled={busyId === p.user_id}
                            onClick={() => void handleTogglePremium(p.user_id, false)}
                          >
                            Bekor qilish
                          </button>
                        )}
                      </div>
                    </td>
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
