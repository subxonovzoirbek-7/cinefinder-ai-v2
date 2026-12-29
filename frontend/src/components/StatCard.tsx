import type { LucideIcon } from 'lucide-react';

interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: 'violet' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'indigo';
  onClick?: () => void;
}

const TONE_MAP = {
  violet: { bg: 'rgba(139,92,246,0.18)', border: 'rgba(167,139,250,0.34)', color: '#c4b5fd' },
  cyan: { bg: 'rgba(34,211,238,0.16)', border: 'rgba(34,211,238,0.34)', color: '#67e8f9' },
  emerald: { bg: 'rgba(52,211,153,0.15)', border: 'rgba(52,211,153,0.34)', color: '#6ee7b7' },
  amber: { bg: 'rgba(251,191,36,0.14)', border: 'rgba(251,191,36,0.34)', color: '#fcd34d' },
  rose: { bg: 'rgba(251,113,133,0.14)', border: 'rgba(251,113,133,0.34)', color: '#fda4af' },
  indigo: { bg: 'rgba(99,102,241,0.18)', border: 'rgba(129,140,248,0.34)', color: '#a5b4fc' },
};

export function StatCard({ label, value, hint, icon: Icon, tone = 'violet', onClick }: StatCardProps) {
  const t = TONE_MAP[tone];
  return (
    <div
      className={`glass-card ${onClick ? 'interactive' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      style={{
        padding: '15px 15px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        cursor: onClick ? 'pointer' : 'default',
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
          {label}
        </span>
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 11,
            background: t.bg,
            border: `1px solid ${t.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: t.color,
            flexShrink: 0,
          }}
        >
          <Icon size={17} strokeWidth={2.1} />
        </div>
      </div>

      <div
        className="tabular"
        style={{
          fontFamily: 'var(--font-display)',
          fontSize: 'clamp(1.28rem, 3.8vw, 1.72rem)',
          fontWeight: 800,
          letterSpacing: '-0.03em',
          color: '#F8FAFC',
          lineHeight: 1.08,
          overflowWrap: 'anywhere',
        }}
      >
        {value}
      </div>

      {hint && (
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.3 }}>{hint}</span>
      )}
    </div>
  );
}
