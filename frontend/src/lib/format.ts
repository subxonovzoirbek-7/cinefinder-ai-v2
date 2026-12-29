export function formatNumber(n: number | string | null | undefined): string {
  const val = Number(n ?? 0);
  if (!Number.isFinite(val)) return '0';
  return new Intl.NumberFormat('uz-UZ').format(val);
}

export function formatUzs(amount: number | string | null | undefined): string {
  return `${formatNumber(amount)} so‘m`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('uz-UZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h >= 24) {
    const days = Math.floor(h / 24);
    return `${days} kun ${h % 24} soat`;
  }
  return `${h} soat ${m} daqiqa`;
}

export function searchTypeLabel(type: string): string {
  if (type === 'image') return 'Rasm orqali';
  if (type === 'video') return 'Video orqali';
  return 'Voqea tasviri';
}
