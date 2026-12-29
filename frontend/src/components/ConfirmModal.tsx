import { X } from 'lucide-react';
import type { ReactNode } from 'react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description?: string;
  children?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  children,
  confirmText = 'Tasdiqlash',
  cancelText = 'Bekor qilish',
  danger = false,
  loading = false,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  if (!open) return null;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 12 }}>
          <div>
            <h3 style={{ fontSize: 18, fontWeight: 800 }}>{title}</h3>
            {description && (
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>{description}</p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Yopish"
            style={{ color: 'var(--text-muted)', padding: 4, borderRadius: 8 }}
          >
            <X size={19} />
          </button>
        </div>

        {children && <div style={{ marginBottom: 16 }}>{children}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={onClose} disabled={loading}>
            {cancelText}
          </button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={loading}>
            {loading ? 'Bajarilmoqda...' : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
