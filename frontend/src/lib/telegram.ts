declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        initDataUnsafe?: {
          user?: {
            id: number;
            first_name: string;
            last_name?: string;
            username?: string;
          };
        };
        ready: () => void;
        expand: () => void;
        setHeaderColor?: (color: string) => void;
        setBackgroundColor?: (color: string) => void;
        openTelegramLink?: (url: string) => void;
        openLink?: (url: string) => void;
        HapticFeedback?: {
          impactOccurred: (style: 'light' | 'medium' | 'heavy') => void;
          notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
          selectionChanged: () => void;
        };
      };
    };
  }
}

export function getTelegramWebApp() {
  return typeof window !== 'undefined' ? window.Telegram?.WebApp : undefined;
}

export function initTelegramWebApp() {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.setHeaderColor?.('#050916');
    tg.setBackgroundColor?.('#040712');
  } catch {
    // Ignore outside Telegram
  }
}

export function getTelegramInitData(): string {
  const tg = getTelegramWebApp();
  if (tg?.initData && tg.initData.length > 0) {
    return tg.initData;
  }
  return '';
}

export function haptic(type: 'light' | 'medium' | 'success' | 'error' = 'light') {
  const hf = getTelegramWebApp()?.HapticFeedback;
  if (!hf) return;
  try {
    if (type === 'success' || type === 'error') {
      hf.notificationOccurred(type);
    } else {
      hf.impactOccurred(type);
    }
  } catch {
    // Ignore
  }
}

export function openExternalUrl(url: string) {
  const tg = getTelegramWebApp();
  if (url.startsWith('https://t.me/') && tg?.openTelegramLink) {
    tg.openTelegramLink(url);
    return;
  }
  if (tg?.openLink) {
    tg.openLink(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
