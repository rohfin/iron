/* Service worker for Obstetric Iron Sucrose Dose Calculator
   - Precaches the app shell + the CDN libraries the app depends on
   - Navigations: network-first (so updates arrive), cache fallback offline
   - Everything else: stale-while-revalidate
   Bump CACHE_VERSION whenever you change index.html or other shell files. */

const CACHE_VERSION = 'v1';
const CACHE = `iron-calc-${CACHE_VERSION}`;

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

const CDN = [
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/react@18/umd/react.production.min.js',
  'https://cdn.jsdelivr.net/npm/react-dom@18/umd/react-dom.production.min.js',
  'https://cdn.jsdelivr.net/npm/@babel/standalone@7/babel.min.js',
];

const FONT_CSS =
  'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap';

/* Fetch with CORS first (gives a readable response), fall back to opaque. */
async function fetchAny(url) {
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (res.ok) return res;
  } catch (_) {}
  return fetch(new Request(url, { mode: 'no-cors', credentials: 'omit' }));
}

async function precacheUrl(cache, url) {
  try {
    const res = await fetchAny(url);
    if (res && (res.ok || res.type === 'opaque')) await cache.put(url, res.clone());
    return res;
  } catch (_) {
    return null; // never fail install because a CDN was unreachable
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);

      // App shell is required; if it fails, the install should fail and retry later.
      await cache.addAll(SHELL);

      // CDN libs are best-effort.
      await Promise.all(CDN.map((u) => precacheUrl(cache, u)));

      // Fonts: cache the CSS and every font file it references.
      const cssRes = await precacheUrl(cache, FONT_CSS);
      if (cssRes && cssRes.type !== 'opaque') {
        try {
          const css = await cssRes.clone().text();
          const urls = [...css.matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]);
          await Promise.all(urls.map((u) => precacheUrl(cache, u)));
        } catch (_) {}
      }

      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('iron-calc-') && k !== CACHE).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Page navigations: network-first, fall back to cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(CACHE);
          cache.put('./index.html', fresh.clone());
          return fresh;
        } catch (_) {
          const cache = await caches.open(CACHE);
          return (
            (await cache.match(req, { ignoreSearch: true })) ||
            (await cache.match('./index.html')) ||
            Response.error()
          );
        }
      })()
    );
    return;
  }

  // Everything else: stale-while-revalidate.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      return cached || (await network) || Response.error();
    })()
  );
});
