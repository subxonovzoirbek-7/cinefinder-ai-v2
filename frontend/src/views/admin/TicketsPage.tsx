import { useCallback, useEffect, useState } from 'react';
import { MessageSquareText, Send, CheckCircle2, ArrowLeft, ExternalLink } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { openExternalUrl } from '../../lib/telegram';
import type { TicketItem, TicketMessage } from '../../types/api';
import { EmptyState } from '../../components/EmptyState';

export function TicketsPage({ toast }: { toast: (type: 'success' | 'error' | 'info', text: string) => void }) {
  const [items, setItems] = useState<TicketItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'answered' | 'closed'>('all');
  const [selected, setSelected] = useState<{ ticket: TicketItem; messages: TicketMessage[] } | null>(null);
  const [replyText, setReplyText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const res = await apiRequest<{ items: TicketItem[] }>(`/api/admin/tickets${qs}`);
      setItems(res.items);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Murojaatlarni yuklab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, toast]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const openTicket = async (id: string) => {
    try {
      const data = await apiRequest<{ ticket: TicketItem; messages: TicketMessage[] }>(`/api/admin/tickets/${id}`);
      setSelected(data);
      setItems((prev) => prev.map((t) => (t.id === id ? { ...t, unread_by_admin: false } : t)));
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Murojaatni ochib bo‘lmadi');
    }
  };

  const handleReply = async () => {
    if (!selected || !replyText.trim()) return;
    setSending(true);
    try {
      const res = await apiRequest<{
        ticket: TicketItem;
        messages: TicketMessage[];
        telegramDelivery: { ok: boolean; error?: string };
      }>(`/api/admin/tickets/${selected.ticket.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ messageText: replyText.trim() }),
      });
      setSelected({ ticket: res.ticket, messages: res.messages });
      setReplyText('');
      if (res.telegramDelivery.ok) {
        toast('success', 'Javob foydalanuvchiga Telegram orqali yetkazildi.');
      } else {
        toast('info', `Javob bazaga saqlandi, lekin Telegram yetkazilmadi: ${res.telegramDelivery.error || 'Bot token sozlanmagan'}`);
      }
      await loadList();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Javob yuborilmadi');
    } finally {
      setSending(false);
    }
  };

  const handleClose = async (id: string) => {
    try {
      await apiRequest(`/api/admin/tickets/${id}/close`, { method: 'POST' });
      toast('success', 'Murojaat yopildi.');
      if (selected?.ticket.id === id) {
        setSelected((prev) => (prev ? { ...prev, ticket: { ...prev.ticket, status: 'closed' } } : null));
      }
      await loadList();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Yopib bo‘lmadi');
    }
  };

  return (
    <div className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(1.35rem, 4vw, 1.7rem)', fontWeight: 800 }}>Kelgan murojaatlar</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Admin Telegram: <strong style={{ color: '#67e8f9' }}>@zoirbek7</strong> • Javoblar Telegram orqali yuboriladi
          </p>
        </div>

        <div className="segmented">
          {([
            ['all', 'Barchasi'],
            ['open', 'Yangi'],
            ['answered', 'Javob berilgan'],
            ['closed', 'Yopilgan'],
          ] as const).map(([id, label]) => (
            <button key={id} className={statusFilter === id ? 'active' : ''} onClick={() => setStatusFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        {/* List pane */}
        <div className="glass-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading ? (
            <div className="skeleton" style={{ height: 180 }} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={MessageSquareText}
              title="Kelgan murojaatlar yo‘q"
              description="Foydalanuvchilar yoki hamkorlar yuborgan xabarlar shu yerda ko‘rinadi."
            />
          ) : (
            items.map((t) => {
              const isSelected = selected?.ticket.id === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => void openTicket(t.id)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: 13,
                    borderRadius: 15,
                    background: isSelected ? 'rgba(139,92,246,0.2)' : 'rgba(255,255,255,0.03)',
                    border: isSelected
                      ? '1px solid rgba(167,139,250,0.45)'
                      : t.unread_by_admin
                        ? '1px solid rgba(251,113,133,0.4)'
                        : '1px solid var(--glass-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    transition: 'all 0.2s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                      {t.full_name} {t.username ? <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>@{t.username}</span> : null}
                    </span>
                    <span
                      className={`badge ${
                        t.status === 'open' ? 'badge-rose' : t.status === 'answered' ? 'badge-emerald' : 'badge-muted'
                      }`}
                    >
                      {t.status === 'open' ? 'Yangi' : t.status === 'answered' ? 'Javob berildi' : 'Yopilgan'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: '#67e8f9', fontWeight: 600 }}>
                    {t.category === 'ad_inquiry' ? '📢 Reklama buyurtmasi' : t.category === 'payment' ? '💳 To‘lov' : '💬 Yordam'}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.last_message || t.subject}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {formatDateTime(t.last_message_at)} • {t.message_count} ta xabar
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Thread detail pane */}
        <div className="glass-card" style={{ padding: 16, minHeight: 320, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!selected ? (
            <EmptyState
              icon={MessageSquareText}
              title="Murojaatni tanlang"
              description="Chap tomondagi ro‘yxatdan murojaatni bosib yozishmalar tarixini ko‘ring va javob yozing."
            />
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, paddingBottom: 12, borderBottom: '1px solid var(--glass-border)' }}>
                <div>
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ marginBottom: 8 }}
                    onClick={() => setSelected(null)}
                  >
                    <ArrowLeft size={13} /> Yopish
                  </button>
                  <h3 style={{ fontSize: 16, fontWeight: 800 }}>{selected.ticket.full_name}</h3>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    ID: {selected.ticket.telegram_id}
                    {selected.ticket.username ? ` • @${selected.ticket.username}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {selected.ticket.username && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => openExternalUrl(`https://t.me/${selected.ticket.username}`)}
                    >
                      <ExternalLink size={13} /> Telegram
                    </button>
                  )}
                  {selected.ticket.status !== 'closed' && (
                    <button className="btn btn-emerald btn-sm" onClick={() => void handleClose(selected.ticket.id)}>
                      <CheckCircle2 size={13} /> Yopish
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 9, maxHeight: 360, overflowY: 'auto' }}>
                {selected.messages.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: m.sender_role === 'admin' ? 'flex-end' : 'flex-start',
                      maxWidth: '88%',
                      padding: '10px 13px',
                      borderRadius: 15,
                      background:
                        m.sender_role === 'admin'
                          ? 'linear-gradient(135deg, rgba(139,92,246,0.34), rgba(34,211,238,0.22))'
                          : 'rgba(255,255,255,0.06)',
                      border:
                        m.sender_role === 'admin'
                          ? '1px solid rgba(167,139,250,0.4)'
                          : '1px solid var(--glass-border)',
                    }}
                  >
                    <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{m.message_text}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4, display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <span>{formatDateTime(m.created_at)}</span>
                      {m.sender_role === 'admin' && (
                        <span style={{ color: m.delivery_status === 'delivered' ? '#6ee7b7' : '#fda4af' }}>
                          {m.delivery_status === 'delivered' ? 'Yetkazildi' : 'Yetkazilmadi'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid var(--glass-border)' }}>
                <textarea
                  className="textarea"
                  placeholder="Javob matnini yozing (Telegram orqali yetkaziladi)..."
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  style={{ minHeight: 74 }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    className="btn btn-primary"
                    disabled={sending || !replyText.trim()}
                    onClick={() => void handleReply()}
                  >
                    <Send size={15} /> {sending ? 'Yuborilmoqda...' : 'Javob yuborish'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
