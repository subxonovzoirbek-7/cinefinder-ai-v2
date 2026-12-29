import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '38px 20px',
        gap: 10,
      }}
    >
      <div
        style={{
          width: 52,
          height: 52,
          borderRadius: 16,
          background: 'rgba(139, 92, 246, 0.14)',
          border: '1px solid rgba(167, 139, 250, 0.28)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#a78bfa',
          marginBottom: 4,
        }}
      >
        <Icon size={24} />
      </div>
      <h4 style={{ fontSize: 15, fontWeight: 700 }}>{title}</h4>
      <p style={{ fontSize: 13, color: 'var(--text-muted)', maxWidth: 360 }}>{description}</p>
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
}
