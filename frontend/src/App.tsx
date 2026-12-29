import { useCallback, useEffect, useState } from 'react';
import { Lock, ExternalLink, RefreshCw } from 'lucide-react';
import { initTelegramWebApp, openExternalUrl } from './lib/telegram';
import { apiRequest } from './lib/api';
import type { SessionResponse } from './types/api';
import { BrandMark } from './components/BrandMark';
import { ToastContainer, type ToastItem } from './components/Toast';
import { AdminShell } from './views/admin/AdminShell';
import { UserMiniApp } from './views/user/UserMiniApp';

export function App() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [adminViewMode, setAdminViewMode] = useState<'admin' | 'user'>('admin');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((type: ToastItem['type'], text: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const authenticate = useCallback(async () => {
    setLoading(true);
    setAuthError(null);
    try {
      const data = await apiRequest<SessionResponse>('/api/auth/session', { method: 'POST' });
      setSession(data);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Telegram orqali autentifikatsiya amalga oshmadi.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    initTelegramWebApp();
    void authenticate();
  }, [authenticate]);

  if (loading) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          padding: 24,
        }}
      >
        <BrandMark size={68} showText subtitle="Sun’iy intellekt bilan kino topish" />
        <div
          style={{
            width: 140,
            height: 4,
            borderRadius: 99,
            background: 'rgba(255,255,255,0.08)',
            overflow: 'hidden',
          }}
        >
          <div className="skeleton" style={{ width: '100%', height: '100%' }} />
        </div>
        <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          Xavfsiz ulanish tekshirilmoqda...
        </span>
      </div>
    );
  }

  if (authError || !session) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20,
        }}
      >
        <div
          className="glass-card"
          style={{
            maxWidth: 440,
            width: '100%',
            padding: 28,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 14,
          }}
        >
          <BrandMark size={62} />
          <div className="badge badge-rose">
            <Lock size={12} /> Telegram Mini App talab qilinadi
          </div>
          <h1 style={{ fontSize: 21, fontWeight: 800 }}>CineFinder AI</h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {authError ||
              'Xavfsizlik sababli bu ilova faqat Telegram Mini App ichida haqiqiy imzolangan sessiya bilan ochiladi.'}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
            <button className="btn btn-primary" onClick={() => openExternalUrl('https://t.me/CineFinderAIBot')}>
              <ExternalLink size={15} /> Telegramda ochish
            </button>
            <button className="btn btn-secondary" onClick={() => void authenticate()}>
              <RefreshCw size={15} /> Qayta urinish
            </button>
          </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  // STRICT ROLE GATE: AdminShell is ONLY rendered when server verified ADMIN_TELEGRAM_ID
  if (session.role === 'admin' && adminViewMode === 'admin') {
    return (
      <>
        <AdminShell
          session={session}
          toast={toast}
          onSwitchToUserView={() => setAdminViewMode('user')}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <UserMiniApp
        session={session}
        toast={toast}
        onReturnToAdmin={session.role === 'admin' ? () => setAdminViewMode('admin') : undefined}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default App;
