import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export function ToastContainer({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: string) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-container" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.type}`}>
          {t.type === 'success' && <CheckCircle2 size={18} color="#34d399" style={{ flexShrink: 0 }} />}
          {t.type === 'error' && <AlertTriangle size={18} color="#fb7185" style={{ flexShrink: 0 }} />}
          {t.type === 'info' && <Info size={18} color="#22d3ee" style={{ flexShrink: 0 }} />}
          <span style={{ flex: 1 }}>{t.text}</span>
          <button onClick={() => onDismiss(t.id)} aria-label="Yopish" style={{ color: 'var(--text-muted)' }}>
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
