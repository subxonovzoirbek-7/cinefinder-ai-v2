import { useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Film,
  Crown,
  MessageSquareText,
  Send,
  Megaphone,
  Settings,
  Menu,
  X,
  ShieldCheck,
} from 'lucide-react';
import { BrandMark } from './BrandMark';

export type AdminSection =
  | 'dashboard'
  | 'users'
  | 'movies'
  | 'payments'
  | 'tickets'
  | 'broadcasts'
  | 'ads'
  | 'settings';

export const ADMIN_NAV_ITEMS: Array<{
  id: AdminSection;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Bosh sahifa', shortLabel: 'Asosiy', icon: LayoutDashboard },
  { id: 'users', label: 'Foydalanuvchilar', shortLabel: 'Odamlar', icon: Users },
  { id: 'movies', label: 'Kino qidiruvlari', shortLabel: 'Kinolar', icon: Film },
  { id: 'payments', label: 'Premium va to‘lovlar', shortLabel: 'To‘lovlar', icon: Crown },
  { id: 'tickets', label: 'Kelgan murojaatlar', shortLabel: 'Murojaat', icon: MessageSquareText },
  { id: 'broadcasts', label: 'Xabarnomalar', shortLabel: 'Xabarlar', icon: Send },
  { id: 'ads', label: 'Reklama boshqaruvi', shortLabel: 'Reklama', icon: Megaphone },
  { id: 'settings', label: 'Sozlamalar', shortLabel: 'Sozlama', icon: Settings },
];

interface AdminNavProps {
  active: AdminSection;
  onChange: (section: AdminSection) => void;
  badges?: Partial<Record<AdminSection, number>>;
  adminUsername?: string;
}

export function AdminSidebar({ active, onChange, badges = {}, adminUsername = '@zoirbek7' }: AdminNavProps) {
  return (
    <aside className="admin-sidebar">
      <div style={{ padding: '4px 8px 20px', borderBottom: '1px solid var(--glass-border)', marginBottom: 14 }}>
        <BrandMark size={40} showText subtitle="Maxfiy Admin Rejimi" />
      </div>

      <nav style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1 }}>
        {ADMIN_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          const count = badges[item.id] ?? 0;
          return (
            <button
              key={item.id}
              onClick={() => onChange(item.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 11,
                width: '100%',
                padding: '11px 13px',
                borderRadius: 14,
                fontSize: 13.5,
                fontWeight: isActive ? 700 : 500,
                color: isActive ? '#ffffff' : 'var(--text-secondary)',
                background: isActive
                  ? 'linear-gradient(135deg, rgba(139,92,246,0.34), rgba(34,211,238,0.18))'
                  : 'transparent',
                border: isActive ? '1px solid rgba(167,139,250,0.42)' : '1px solid transparent',
                boxShadow: isActive ? '0 8px 24px -10px rgba(139,92,246,0.55)' : 'none',
                transition: 'all 0.2s var(--ease-spring)',
                textAlign: 'left',
              }}
            >
              <Icon size={18} color={isActive ? '#67e8f9' : 'currentColor'} />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.label}
              </span>
              {count > 0 && (
                <span
                  style={{
                    minWidth: 20,
                    height: 20,
                    padding: '0 6px',
                    borderRadius: 999,
                    background: 'var(--rose)',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div
        className="glass-card"
        style={{
          padding: 12,
          marginTop: 14,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          borderRadius: 16,
        }}
      >
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 11,
            background: 'rgba(52,211,153,0.16)',
            border: '1px solid rgba(52,211,153,0.34)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#6ee7b7',
            flexShrink: 0,
          }}
        >
          <ShieldCheck size={17} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {adminUsername}
          </div>
          <div style={{ fontSize: 11, color: '#6ee7b7' }}>Tasdiqlangan admin</div>
        </div>
      </div>
    </aside>
  );
}

export function AdminMobileBottomNav({ active, onChange, badges = {} }: AdminNavProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const primaryIds: AdminSection[] = ['dashboard', 'users', 'ads', 'tickets'];
  const secondaryIds: AdminSection[] = ['movies', 'payments', 'broadcasts', 'settings'];
  const secondaryBadgeSum = secondaryIds.reduce((sum, id) => sum + (badges[id] ?? 0), 0);
  const isSecondaryActive = secondaryIds.includes(active);

  return (
    <>
      {drawerOpen && (
        <div
          className="overlay"
          style={{ alignItems: 'flex-end', zIndex: 55 }}
          onClick={() => setDrawerOpen(false)}
        >
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 15 }}>
                Barcha bo‘limlar
              </span>
              <button onClick={() => setDrawerOpen(false)} style={{ color: 'var(--text-muted)', padding: 4 }}>
                <X size={18} />
              </button>
            </div>
            <div className="grid-2" style={{ gap: 8, gridTemplateColumns: 'repeat(2, 1fr)' }}>
              {ADMIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = active === item.id;
                const count = badges[item.id] ?? 0;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onChange(item.id);
                      setDrawerOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                      padding: '12px 11px',
                      borderRadius: 14,
                      background: isActive
                        ? 'linear-gradient(135deg, rgba(139,92,246,0.34), rgba(34,211,238,0.2))'
                        : 'rgba(255,255,255,0.04)',
                      border: isActive ? '1px solid rgba(167,139,250,0.45)' : '1px solid var(--glass-border)',
                      color: isActive ? '#fff' : 'var(--text-secondary)',
                      fontSize: 12.5,
                      fontWeight: 600,
                      textAlign: 'left',
                      position: 'relative',
                    }}
                  >
                    <Icon size={17} color={isActive ? '#67e8f9' : 'currentColor'} />
                    <span style={{ flex: 1, lineHeight: 1.2 }}>{item.shortLabel}</span>
                    {count > 0 && (
                      <span
                        style={{
                          minWidth: 18,
                          height: 18,
                          padding: '0 5px',
                          borderRadius: 999,
                          background: 'var(--rose)',
                          color: '#fff',
                          fontSize: 10,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <nav className="bottom-nav" aria-label="Admin navigatsiya">
        {primaryIds.map((id) => {
          const item = ADMIN_NAV_ITEMS.find((i) => i.id === id)!;
          const Icon = item.icon;
          const isActive = active === id;
          const count = badges[id] ?? 0;
          return (
            <button
              key={id}
              className={isActive ? 'active' : ''}
              onClick={() => {
                setDrawerOpen(false);
                onChange(id);
              }}
            >
              <Icon size={19} />
              <span>{item.shortLabel}</span>
              {count > 0 && <span className="nav-dot">{count > 9 ? '9+' : count}</span>}
            </button>
          );
        })}
        <button
          className={drawerOpen || isSecondaryActive ? 'active' : ''}
          onClick={() => setDrawerOpen((v) => !v)}
        >
          <Menu size={19} />
          <span>Boshqa</span>
          {secondaryBadgeSum > 0 && <span className="nav-dot">{secondaryBadgeSum > 9 ? '9+' : secondaryBadgeSum}</span>}
        </button>
      </nav>
    </>
  );
}
