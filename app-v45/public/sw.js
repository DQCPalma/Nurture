/* Nurture V4.8 — Safe Offline App-Shell Service Worker
 * Security & isolation invariants:
 * - Precaches static shell + exact versioned Vite React assets from ./precache-manifest.json for offline startup.
 * - NEVER caches authenticated requests, API calls, Supabase endpoints, or non-GET requests.
 * - Cleans up ONLY Nurture-owned caches (prefix 'nurture-universal-shell-').
 */
const CACHE_PREFIX = 'nurture-universal-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v4.9.1`;
const SHELL_ASSETS = [
  './',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
];

async function cleanResponse(res) {
  if (!res || !res.redirected) return res;
  const body = await res.arrayBuffer();
  return new Response(body, { status: 200, statusText: 'OK', headers: res.headers });
}

function isNurtureStaticAsset(request, url) {
  if (request.method !== 'GET') return false;
  if (request.headers && (request.headers.has('Authorization') || request.headers.has('apikey'))) return false;
  if (url.origin !== self.location.origin) return false;
  const p = url.pathname.toLowerCase();
  if (p.includes('/api/') || p.includes('/auth/') || p.includes('/rest/') || p.includes('supabase')) return false;
  if (request.mode === 'navigate') return true;
  return (
    p.endsWith('/') ||
    /\.(html|js|css|png|svg|ico|webmanifest|json)$/.test(p)
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(SHELL_ASSETS);
      try {
        const res = await fetch('./precache-manifest.json', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.assets) && data.assets.length) {
            await cache.addAll(data.assets);
          }
        }
      } catch {
        // Manifest optional in dev mode
      }
    }).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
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
  if (!isNurtureStaticAsset(event.request, url)) {
    return; // Always network-only, never cached
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(async (res) => {
          if (res && res.ok && res.type === 'basic') {
            const clean = await cleanResponse(res.clone());
            caches.open(CACHE_NAME).then((c) => c.put('./', clean)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const hit = (await caches.match('./')) || (await caches.match(event.request));
          return hit ? cleanResponse(hit) : Response.error();
        })
    );
    return;
  }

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
