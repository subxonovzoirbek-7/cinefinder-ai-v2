import { useState, useCallback } from 'react';
import { Eye, ShieldCheck } from 'lucide-react';
import { AdminSidebar, AdminMobileBottomNav, ADMIN_NAV_ITEMS, type AdminSection } from '../../components/AdminNav';
import { BrandMark } from '../../components/BrandMark';
import type { DashboardStats, SessionResponse } from '../../types/api';
import { DashboardPage } from './DashboardPage';
import { UsersPage } from './UsersPage';
import { MoviesPage } from './MoviesPage';
import { PaymentsPage } from './PaymentsPage';
import { TicketsPage } from './TicketsPage';
import { BroadcastsPage } from './BroadcastsPage';
import { AdsPage } from './AdsPage';
import { SettingsPage } from './SettingsPage';

interface AdminShellProps {
  session: SessionResponse;
  toast: (type: 'success' | 'error' | 'info', text: string) => void;
  onSwitchToUserView: () => void;
}

export function AdminShell({ session, toast, onSwitchToUserView }: AdminShellProps) {
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [badges, setBadges] = useState<Partial<Record<AdminSection, number>>>({});
  const [adsEnabled, setAdsEnabled] = useState<boolean | null>(null);

  const handleStatsLoaded = useCallback((stats: DashboardStats) => {
    setAdsEnabled(stats.adsEnabled);
    setBadges({
      tickets: stats.inbox.newTickets,
      ads: stats.inbox.newAdOrders,
      payments: stats.inbox.pendingPayments,
    });
  }, []);

  const currentLabel = ADMIN_NAV_ITEMS.find((i) => i.id === section)?.label ?? 'Bosh sahifa';

  return (
    <div className="admin-shell">
      <AdminSidebar
        active={section}
        onChange={setSection}
        badges={badges}
        adminUsername={session.adminContact}
      />

      <div className="admin-main">
        <header className="admin-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <BrandMark size={34} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 15, lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {currentLabel}
              </div>
              <div style={{ fontSize: 11, color: '#6ee7b7', display: 'flex', alignItems: 'center', gap: 4 }}>
                <ShieldCheck size={11} /> Admin rejim
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {adsEnabled !== null && (
              <button
                className={`badge ${adsEnabled ? 'badge-emerald' : 'badge-rose'}`}
                onClick={() => setSection('ads')}
                title="Reklama boshqaruviga o‘tish"
              >
                Reklama: {adsEnabled ? 'ON' : 'OFF'}
              </button>
            )}
            <button
              className="btn btn-secondary btn-sm"
              onClick={onSwitchToUserView}
              title="Oddiy foydalanuvchi ko‘rinishi"
            >
              <Eye size={14} />
              <span>Ilova</span>
            </button>
          </div>
        </header>

        <main className="admin-content">
          {section === 'dashboard' && (
            <DashboardPage
              onNavigate={setSection}
              onStatsLoaded={handleStatsLoaded}
              toast={toast}
            />
          )}
          {section === 'users' && <UsersPage toast={toast} />}
          {section === 'movies' && <MoviesPage toast={toast} />}
          {section === 'payments' && <PaymentsPage toast={toast} />}
          {section === 'tickets' && <TicketsPage toast={toast} />}
          {section === 'broadcasts' && <BroadcastsPage toast={toast} />}
          {section === 'ads' && (
            <AdsPage
              toast={toast}
              onToggleGlobal={(enabled) => setAdsEnabled(enabled)}
            />
          )}
          {section === 'settings' && <SettingsPage toast={toast} />}
        </main>
      </div>

      <AdminMobileBottomNav
        active={section}
        onChange={setSection}
        badges={badges}
      />
    </div>
  );
}
