import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaStatusSnapshot {
  isInstalled: boolean;
  isInstallable: boolean;
  isIOS: boolean;
  isOnline: boolean;
  swRegistered: boolean;
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIosDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let swRegistered = false;
const listeners = new Set<(snap: PwaStatusSnapshot) => void>();

function getSnapshot(): PwaStatusSnapshot {
  return {
    isInstalled: isStandaloneMode(),
    isInstallable: deferredPrompt !== null,
    isIOS: isIosDevice(),
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    swRegistered,
  };
}

function notifyAll() {
  const snap = getSnapshot();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function initPwaRuntime() {
  if (typeof window === 'undefined') return;

  try {
    registerSW({
      immediate: true,
      onRegisteredSW() {
        swRegistered = true;
        notifyAll();
      },
      onRegisterError() {
        swRegistered = false;
        notifyAll();
      },
    });
  } catch {
    // Ignore registration error if unsupported
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notifyAll();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifyAll();
  });

  window.addEventListener('online', notifyAll);
  window.addEventListener('offline', notifyAll);
}

export function subscribePwaStatus(fn: (snap: PwaStatusSnapshot) => void) {
  listeners.add(fn);
  fn(getSnapshot());
  return () => listeners.delete(fn);
}

export async function triggerPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  await deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  if (outcome === 'accepted') {
    deferredPrompt = null;
    notifyAll();
  }
  return outcome;
}

if (typeof window !== 'undefined') {
  initPwaRuntime();
  (window as any).__pjPwa = {
    getSnapshot,
    subscribe: subscribePwaStatus,
    triggerInstall: triggerPwaInstall,
  };
}
