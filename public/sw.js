const CACHE_NAME = 'latte-coach-v10';
const RELATIVE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './samples/beginner-heart.jpg',
  './samples/classic-heart.jpg',
  './samples/three-tulip.jpg',
  './samples/pour-demo.mp4',
  './guides/solid-0.jpg',
  './guides/solid-1.jpg',
  './guides/solid-2.jpg',
  './guides/heart-0.jpg',
  './guides/heart-1.jpg',
  './guides/heart-2.jpg',
  './guides/heart-3.jpg',
  './guides/tulip-0.jpg',
  './guides/tulip-1.jpg',
  './guides/tulip-2.jpg',
  './guides/tulip-3.jpg',
  './guides/rosetta-0.jpg',
  './guides/rosetta-1.jpg',
  './guides/rosetta-2.jpg',
  './guides/rosetta-3.jpg'
];

self.addEventListener('install', (event) => {
  const base = self.registration.scope;
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(
          RELATIVE_ASSETS.map((p) => new Request(new URL(p, base).toString(), { cache: 'no-cache' }))
        )
      )
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.pathname.includes('/api/')) return;
  if (url.origin !== self.location.origin) return;

  const isHtmlNav =
    request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('.html');

  // Network-first (bypassing browser HTTP cache on HTML navigations), cache-fallback for full offline PWA operation
  event.respondWith(
    (isHtmlNav ? fetch(request.url, { cache: 'no-store' }) : fetch(request))
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => {
          if (cached) return cached;
          if (isHtmlNav) {
            return caches.match(new URL('./index.html', self.registration.scope).toString());
          }
          return undefined;
        })
      )
  );
});
