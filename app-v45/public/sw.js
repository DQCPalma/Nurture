/* Nurture V5.0 — Safe Offline App-Shell Service Worker + privacy-safe Web Push display
 * Security & isolation invariants:
 * - Precaches static shell + exact versioned Vite React assets from ./precache-manifest.json for offline startup.
 * - NEVER caches authenticated requests, API calls, Supabase endpoints, or non-GET requests.
 * - Cleans up ONLY Nurture-owned caches (prefix 'nurture-universal-shell-').
 */
const CACHE_PREFIX = 'nurture-universal-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v5.0.0-rc.1`;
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

// --- V5.0 Web Push (generic payloads only; see src/v44/notifications/webPush.js) ---
const PUSH_KINDS = ['family_update', 'feed_reminder', 'appointment_reminder', 'sleep_reminder'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const kind = PUSH_KINDS.includes(data.kind) ? data.kind : 'family_update';
  const body = typeof data.body === 'string' ? data.body.slice(0, 160) : 'Nurture';
  const deliveryId = typeof data.deliveryId === 'string' && UUID_RE.test(data.deliveryId) ? data.deliveryId : null;
  event.waitUntil(
    self.registration.showNotification('Nurture', {
      body,
      tag: `nurture-${kind}`,
      icon: './icon-192.png',
      badge: './icon-192.png',
      data: { deliveryId, kind },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data && event.notification.data.deliveryId;
  const target = new URL(id ? `./?ack=${encodeURIComponent(id)}` : './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
          c.postMessage({ type: 'NURTURE_PUSH_ACK', deliveryId: id || null });
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
