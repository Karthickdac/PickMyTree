/* PickMyTree PWA service worker.
   Money/state rule: API, auth, checkout, payment and portal responses are
   NEVER cached — they always go to the network so orders, sessions and
   payments are live. Only the app shell and static assets are cached so the
   installed app opens fast and shows a branded offline page without signal. */
const VERSION = 'pickmytree-pwa-v1';
const SHELL_CACHE = VERSION + '-shell';
const STATIC_CACHE = VERSION + '-static';
const PRECACHE = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon-180.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await cache.addAll(PRECACHE);
      // Also precache the hashed JS/CSS referenced by the shell so a cold
      // offline launch works even before a second online visit.
      try {
        const html = await (await fetch('/')).text();
        const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
        if (assets.length) await cache.addAll(assets);
      } catch (e) { /* shell precache already stored */ }
    }).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The page shows an "update ready" prompt; only skip waiting on user action
// so an in-progress checkout is never interrupted by a surprise reload.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // mutations: network only
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Auth0/Razorpay/fonts: untouched
  if (url.pathname.startsWith('/api/')) return; // auth/orders/payments/portal: live network only, never cached

  // Page navigations: network-first, fall back to cached shell, then offline page.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put('/', copy)).catch(() => {});
          return res;
        })
        .catch(async () => (await caches.match('/', { ignoreSearch: true })) || caches.match('/offline.html'))
    );
    return;
  }

  // Static assets (hashed JS/CSS, icons, images, media): cache-first + revalidate.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') ||
      url.pathname.startsWith('/splash/') || url.pathname.startsWith('/images/') ||
      url.pathname.startsWith('/media/') ||
      url.pathname === '/favicon.svg' || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        }).catch(() => cached);
        return cached || network;
      })
    );
  }
});
