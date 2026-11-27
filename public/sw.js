const CACHE_NAME = 'ghosttalk-v2.4';
const PRECACHE = [
  '/',
  '/create',
  '/join',
  '/chat',
  '/404',
  '/500',
  '/offline',
  '/css/style.css',
  '/js/app.js',
  '/js/qr.js',
  '/js/create.js',
  '/js/join.js',
  '/js/image.js',
  '/js/chat.js',
  '/manifest.json',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Never cache API or WebSocket traffic
  if (url.pathname.startsWith('/api/') || event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Network-first for all same-origin assets & navigations so browsers never get stuck on stale caches
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => {
          if (cached) return cached;
          if (event.request.mode === 'navigate') {
            return caches.match('/offline');
          }
          return new Response('', { status: 503 });
        })
      )
  );
});
