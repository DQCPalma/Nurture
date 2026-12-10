/* Nurture V4.7 — Safe Offline App-Shell Service Worker
 * Security invariant: NEVER cache authenticated requests, API calls, Supabase endpoints,
 * or sensitive user data. Only static UI shell assets are cached.
 */
const CACHE_NAME = 'nurture-universal-shell-v4.7.0';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
];

function isSensitiveOrApiRequest(request, url) {
  if (request.method !== 'GET') return true;
  if (request.headers && request.headers.has('Authorization')) return true;
  if (request.headers && request.headers.has('apikey')) return true;
  if (url.origin !== self.location.origin) return true;
  const p = url.pathname.toLowerCase();
  if (p.includes('/api/') || p.includes('/auth/') || p.includes('/rest/') || p.includes('supabase')) return true;
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (isSensitiveOrApiRequest(event.request, url)) {
    return; // Always network-only, never cached
  }

  // Navigation requests: network-first with offline index.html shell fallback
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Static same-origin shell assets: stale-while-revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
