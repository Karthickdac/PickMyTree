import { useCallback, useEffect, useState } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';
import { useSiteLanguage } from '@/components/site/language';

/* Installable PWA: Android one-tap install (beforeinstallprompt), iOS Safari
   Add-to-Home-Screen guidance, update-ready prompt, and a footer/header entry
   point via the `pickmytree:install` window event. Hidden entirely when the
   app is already running installed (standalone display mode). */

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const DISMISS_KEY = 'pickmytree-install-dismissed-at';
const DISMISS_DAYS = 14;

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true;
}
function isIos() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
}
function recentlyDismissed() {
  try {
    const at = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
    return Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch { return false; }
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;

export function registerServiceWorker(onUpdate: () => void) {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) onUpdate();
        });
      });
    }).catch(() => { /* PWA is progressive enhancement; site works without it */ });
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  });
}

export function PwaInstall() {
  const { t } = useSiteLanguage();
  const [mode, setMode] = useState<'hidden' | 'android' | 'ios' | 'update'>('hidden');
  const [forced, setForced] = useState(false);

  const dismiss = useCallback(() => {
    setMode('hidden');
    setForced(false);
    try { window.localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* private mode */ }
  }, []);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      if (isStandalone()) return;
      e.preventDefault();
      deferredPrompt = e as BeforeInstallPromptEvent;
      if (!recentlyDismissed()) setMode('android');
    };
    const onInstalled = () => { deferredPrompt = null; setMode('hidden'); };
    const onAsk = () => {
      if (isStandalone()) return;
      setForced(true);
      setMode(deferredPrompt ? 'android' : 'ios');
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('pickmytree:install', onAsk);
    // iOS has no install prompt API: show guidance once, gently, after a delay.
    let timer: number | undefined;
    if (isIos() && !isStandalone() && !recentlyDismissed()) {
      timer = window.setTimeout(() => setMode((m) => (m === 'hidden' ? 'ios' : m)), 6000);
    }
    const onUpdate = () => setMode('update');
    window.addEventListener('pickmytree:update-ready', onUpdate);
    registerServiceWorker(onUpdate);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('pickmytree:install', onAsk);
      window.removeEventListener('pickmytree:update-ready', onUpdate);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (mode === 'hidden') return null;

  const install = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice.catch(() => null);
    deferredPrompt = null;
    if (choice?.outcome === 'accepted') setMode('hidden');
    else dismiss();
  };

  const applyUpdate = async () => {
    const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
    reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    setMode('hidden');
  };

  return (
    <div className="fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md lg:inset-x-auto lg:right-6 lg:bottom-6" role="dialog" aria-label={t('Install the PickMyTree app')} data-testid="pwa-install-card">
      <div className="overflow-hidden rounded-3xl bg-emerald text-ivory shadow-2xl ring-1 ring-black/20">
        <div className="flex items-start gap-3.5 p-4">
          <img src="/icons/icon-192.png" alt="" className="h-14 w-14 shrink-0 rounded-2xl ring-1 ring-white/25" />
          <div className="min-w-0 flex-1">
            <p className="font-display text-[17px] font-bold leading-snug">
              {mode === 'update' ? t('A new version is ready') : t('Install the PickMyTree app')}
            </p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ivory/75">
              {mode === 'update'
                ? t('Refresh to get the latest PickMyTree.')
                : t('Your tree on your home screen — faster, full-screen, one tap away.')}
            </p>
            {mode === 'ios' && (
              <ol className="mt-2.5 space-y-1.5 text-[13px] font-medium text-ivory/90">
                <li className="flex items-center gap-2"><Share className="h-4 w-4 shrink-0 text-harvest" />{t('Tap Share in Safari')}</li>
                <li className="flex items-center gap-2"><SquarePlus className="h-4 w-4 shrink-0 text-harvest" />{t('Choose “Add to Home Screen”')}</li>
              </ol>
            )}
          </div>
          <button type="button" onClick={dismiss} aria-label={t('Not now')} className="shrink-0 rounded-full p-1.5 text-ivory/70 transition-colors hover:bg-white/10 hover:text-ivory" data-testid="button-pwa-dismiss">
            <X className="h-5 w-5" />
          </button>
        </div>
        {mode !== 'ios' && (
          <div className="flex gap-2 px-4 pb-4">
            <button type="button" onClick={mode === 'update' ? applyUpdate : install} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-harvest px-5 py-3 text-[15px] font-bold text-emerald shadow-md transition-transform active:scale-[0.98]" data-testid="button-pwa-install">
              <Download className="h-5 w-5" />
              {mode === 'update' ? t('Refresh now') : t('Install app')}
            </button>
            <button type="button" onClick={dismiss} className="rounded-full px-4 py-3 text-[15px] font-semibold text-ivory/80 transition-colors hover:bg-white/10" data-testid="button-pwa-later">
              {t('Not now')}
            </button>
          </div>
        )}
        {mode === 'ios' && forced && (
          <div className="px-4 pb-4">
            <button type="button" onClick={dismiss} className="w-full rounded-full bg-harvest px-5 py-3 text-[15px] font-bold text-emerald" data-testid="button-pwa-ios-done">
              {t('Got it')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function requestInstall() {
  window.dispatchEvent(new Event('pickmytree:install'));
}
