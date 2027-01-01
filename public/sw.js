// Dokan Service Worker — Precache build assets + RSC caching + Push + Offline-first
// M6: single source of truth for cache versioning — bump CACHE_VERSION on every
// SW change so old caches are evicted by activate() (matched by prefix).
const CACHE_VERSION = 'v26';
const CACHE_SHELL = `dokan-shell-${CACHE_VERSION}`;
const CACHE_IMAGES = `dokan-images-${CACHE_VERSION}`;
const CACHE_STATIC = `dokan-static-${CACHE_VERSION}`;
const CACHE_PAGES = `dokan-pages-${CACHE_VERSION}`;
// H6 (audit 2026-11-30): the catch-all bucket used to be CACHE_SHELL, so a menu with ~115
// product images (every one of them a /_next/image URL that the extension test below misses)
// filled the shell cache and trimCache evicted '/', '/offline.html' and the app icons.
const CACHE_RUNTIME = `dokan-runtime-${CACHE_VERSION}`;

// M6: cap on the runtime caches (images/pages grow unbounded on iOS's stricter
// storage quota). LRU-ish: evict oldest entries past the cap.
const MAX_CACHE_ENTRIES = 120;
// A 503 beats `respondWith(undefined)` — which threw TypeError offline once the
// offline page had been evicted from the shell cache.
const OFFLINE_FALLBACK = () => new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

const SHELL_ASSETS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
];

/* ========== INSTALL ========== */
self.addEventListener('install', (event) => {
  // M6: take over as soon as the new SW is installed instead of waiting for
  // all tabs to close. The app-side (service-worker-register.tsx) prompts the
  // user to reload — we never reload pages ourselves.
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      // 1. Cache the static shell
      try {
        const cache = await caches.open(CACHE_SHELL);
        await cache.addAll(SHELL_ASSETS);
      } catch (e) {}

      // 2. Precache Next.js build assets discovered from the home page HTML.
      //    This makes the app fully offline after the first visit (no dep on serwist).
      try {
        const res = await fetch('/');
        const html = await res.text();
        const assetUrls = [
          ...html.matchAll(/\/_next\/static\/[^"']+\.(?:js|css)/g),
        ].map((m) => m[0]);
        const unique = [...new Set(assetUrls)];
        if (unique.length) {
          const staticCache = await caches.open(CACHE_STATIC);
          await Promise.allSettled(
            unique.map((u) =>
              fetch(u).then((r) => {
                if (r.ok) staticCache.put(u, r);
              })
            )
          );
        }
      } catch (e) {}
    })()
  );
});

/* ========== ACTIVATE ========== */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((k) => {
          // M6: evict anything not under the current versioned prefixes.
          if (
            k === CACHE_SHELL ||
            k === CACHE_IMAGES ||
            k === CACHE_STATIC ||
            k === CACHE_PAGES ||
            // H6 wrote runtime assets (brand fonts, misc same-origin files) here;
            // leaving it off this list deleted the CURRENT version's bucket on
            // every activation, so the fonts were re-downloaded after each update
            // and an offline revisit rendered without them.
            k === CACHE_RUNTIME
          ) return;
          return caches.delete(k);
        })
      )
    )
  );
  self.clients.claim();
});

/* ========== PUSH NOTIFICATIONS ========== */
self.addEventListener('push', (event) => {
  // H6: a malformed or empty payload used to throw inside the handler (invalid JSON is a
  // SyntaxError), which surfaced as an unhandled error on every such push.
  let data = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch (e) {
    return;
  }
  if (!data) return;

  const { title, body, url, tag } = data;
  // A new-order alert on the cook's phone must not slide away after a few
  // seconds: Android auto-dismisses anything without requireInteraction, and a
  // missed ticket is a missed sale. Guest «طلبك جاهز» alerts keep the default
  // behaviour (they are a courtesy, not an obligation).
  const isNewOrder = typeof tag === 'string' && tag.startsWith('order-');
  // The customer's «جاهز» is the one alert they may be holding the phone in a pocket
  // for, so it behaves like a pager: it stays on the lock screen until dismissed and
  // rings a longer pattern. It still needs the page to have been visited once and the
  // PWA installed on iOS — that is the platform's rule, not ours.
  const isGuestReady = typeof tag === 'string' && tag.startsWith('ready-');

  const options = {
    body: body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    vibrate: [200, 100, 200],
    tag: tag || 'dokan-order',
    renotify: true,
    data: { url: url || '/' },
    silent: false,
    timestamp: Date.now(),
    ...(isNewOrder
      ? { requireInteraction: true, actions: [{ action: 'open', title: 'فتح' }] }
      : isGuestReady
        ? { requireInteraction: true, vibrate: [500, 200, 500, 200, 500, 200, 800] }
        : {}),
  };

  event.waitUntil(
    self.registration.showNotification(title || 'دكان', options)
  );
});

/**
 * Audit 2026-12-27 §7 — the push service can rotate the endpoint without asking anyone
 * (browser update, long silence, cache clear). The old code had no handler at all, so the
 * server kept POSTing to an endpoint that no longer existed: the dashboard said
 * «الإشعارات مفعّلة» and the merchant received nothing, with no error anywhere.
 *
 * Re-subscribe with the same applicationServerKey, then move the stored rows onto the new
 * endpoint. `credentials: 'include'` matters: the route authenticates on the session cookie,
 * and without it the update is a 401 the user never sees.
 */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const oldSub = event.oldSubscription || null;
        const appKey = oldSub && oldSub.options ? oldSub.options.applicationServerKey : null;
        const sub =
          event.newSubscription ||
          (appKey
            ? await self.registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: appKey,
              })
            : await self.registration.pushManager.getSubscription());
        if (!sub) return;
        await fetch('/api/push/resubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            oldEndpoint: oldSub ? oldSub.endpoint : null,
            subscription: sub.toJSON(),
          }),
        });
      } catch (e) {
        // Nothing to notify: the next visit re-subscribes through the settings toggle.
      }
    })()
  );
});

/* Open the app when user clicks the notification */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const urlToOpen = event.notification.data?.url || '/dashboard/kitchen';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (let i = 0; i < clients.length; i++) {
        const client = clients[i];
        if (client.url.indexOf(self.location.host) !== -1 && 'focus' in client) {
          client.focus();
          client.navigate(urlToOpen);
          return;
        }
      }
      return self.clients.openWindow(urlToOpen);
    })
  );
});

/* ========== MESSAGE HANDLER ========== */
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* ========== FETCH — CACHING STRATEGIES ========== */
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1. Skip non-GET and Supabase requests
  if (event.request.method !== 'GET' || url.hostname.includes('supabase')) {
    return;
  }

  // API data is never cached. A cached authenticated JSON response can expose
  // the previous operator's data on a shared iOS PWA, and an HTML offline page
  // is not a valid API response.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request).catch(() =>
        new Response(JSON.stringify({ error: 'offline' }), {
          status: 503,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        })
      )
    );
    return;
  }

  // Authenticated, account, and credential pages are network-only, including
  // their RSC payloads. Logout cache purging remains defence in depth; privacy
  // must not depend on logout completing successfully.
  if (isPrivatePath(url.pathname)) {
    event.respondWith(
      fetch(event.request).catch(() =>
        event.request.mode === 'navigate'
          ? caches.match('/offline.html').then(
              (response) => response || new Response('Offline', { status: 503 })
            )
          : new Response('', { status: 503, headers: { 'Cache-Control': 'no-store' } })
      )
    );
    return;
  }

  // 2. Image caching (icons, storage images, etc.)
  //    H6: Next's optimizer URL is /_next/image?url=… — no file extension to match, so these
  //    fell through to the catch-all and were stored in the shell cache.
  if (url.pathname === '/_next/image' || url.pathname.match(/\.(png|jpg|jpeg|gif|svg|webp|avif|ico)(\?.*)?$/i)) {
    event.respondWith(cacheFirst(event.request, CACHE_IMAGES));
    return;
  }

  // 3. Next.js static chunks (_next/static/) — cache-first, never stale
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(event.request, CACHE_STATIC));
    return;
  }

  // 4. RSC payloads (?_rsc=...) — network-first so client navigations work offline
  if (url.searchParams.has('_rsc')) {
    event.respondWith(networkFirst(event.request, CACHE_PAGES));
    return;
  }

  // 5. Navigation requests — network first with offline fallback
  if (event.request.mode === 'navigate') {
    // Audit 2026-12-27 §8: navigations live in CACHE_SHELL, and without pinning, the trim
    // eventually evicted '/', '/offline.html' and the icons — the offline fallback then
    // degraded to a bare 503 and every offline icon 404'd.
    event.respondWith(networkFirst(event.request, CACHE_SHELL, SHELL_ASSETS));
    return;
  }

  // 6. Everything else — stale-while-revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_RUNTIME).then((cache) => {
            cache.put(event.request, clone);
            trimCache(cache, MAX_CACHE_ENTRIES);
          });
        }
        return response;
      }).catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

function isPrivatePath(pathname) {
  return [
    '/dashboard',
    '/super-admin',
    '/onboarding',
    '/login',
    '/register',
    '/reset-password',
    '/update-password',
    // Audit 2026-12-27 §9: a receipt shows a customer's basket and a ticket shows the
    // kitchen copy. Cached, they stayed readable on a shared counter device after the
    // session ended — the cache outlived the login.
    '/receipt',
    '/ticket',
  ].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * M6: LRU-ish trim — keep the most recent MAX_CACHE_ENTRIES in a cache.
 *
 * `pinned` (optional) are URLs that must survive the trim no matter how old they
 * are: navigations are stored in CACHE_SHELL, whose precached entries were
 * inserted FIRST at install, so after ~120 navigations the trim evicted '/',
 * '/offline.html' and the icons — the offline fallback silently degraded to a
 * plain 503 and the icons 404'd offline.
 */
async function trimCache(cache, maxEntries, pinned) {
  try {
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const pinnedPaths = new Set((pinned || []).map((u) => new URL(u, self.location.origin).pathname));
    const evictable = keys.filter((k) => !pinnedPaths.has(new URL(k.url).pathname));
    const excess = keys.length - maxEntries;
    if (excess <= 0) return;
    // keys() returns insertion order; delete the oldest evictable first.
    await Promise.all(
      evictable.slice(0, excess).map((k) => cache.delete(k))
    );
  } catch (e) {}
}

/** Cache-first: serve from cache, fall back to network, store response */
function cacheFirst(request, cacheName) {
  return caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      if (response.ok && response.type === 'basic') {
        const clone = response.clone();
        caches.open(cacheName).then((cache) => {
          cache.put(request, clone);
          trimCache(cache, MAX_CACHE_ENTRIES);
        });
      }
      return response;
    }).catch(() => {
      if (cacheName === CACHE_IMAGES) {
        return new Response('', { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      // A JS/CSS chunk must never be answered with the offline HTML page: the
      // browser rejects a text/html module (MIME error) and the route dies
      // instead of degrading. Navigation requests get the branded page; assets
      // get a plain 503 so the failure stays a network error.
      if (request.mode === 'navigate') {
        return caches.match('/offline.html').then((cached) => cached || OFFLINE_FALLBACK());
      }
      return OFFLINE_FALLBACK();
    });
  });
}

/** Network-first: try network, fall back to cache, then offline page */
function networkFirst(request, cacheName, pinned) {
  return fetch(request).then((response) => {
    // H6: a printed QR link carries the table token in the query (`?k=`). Caching that URL
    // stored the store's scan token in the shell cache, where any later script could read it.
    const carriesScanToken = new URL(request.url).searchParams.has('k');
    if (!carriesScanToken && response.ok && response.type === 'basic') {
      const clone = response.clone();
      caches.open(cacheName).then((cache) => {
        cache.put(request, clone);
        trimCache(cache, MAX_CACHE_ENTRIES, pinned);
      });
    }
    return response;
  }).catch(() => {
    return caches.match(request).then((cached) => {
      if (cached) return cached;
      return caches.match('/offline.html').then((offline) => offline || OFFLINE_FALLBACK());
    });
  });
}

/* ==========================================================================
   FIX-W-002: Background Sync — orders submitted while offline are queued
   in IndexedDB and retried when connectivity returns (Chromium only —
   Safari/Firefox lack the API; the client-side retry button covers them).
   ========================================================================== */
const PENDING_DB = 'dokan-pending-orders';
const PENDING_STORE = 'orders';
/** A queued cart is only meaningful for the shift it was built in. */
const PENDING_ORDER_TTL_MS = 15 * 60 * 1000;
/** 408/425/429 are "try again", not "this order is invalid". */
const RETRYABLE_STATUS = new Set([408, 425, 429]);

function openPendingDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PENDING_DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PENDING_STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function submitPendingOrders() {
  const all = await readPendingOrders();
  let shouldRetry = false;

  for (const order of all) {
    try {
      // An order queued before closing time must never reach the kitchen the
      // next morning. Records written before 2026-12-06 have no queuedAt and
      // replay as they always did.
      if (order.queuedAt && Date.now() - order.queuedAt > PENDING_ORDER_TTL_MS) {
        await deletePendingOrder(order.id);
        await notifyCustomer({
          type: 'PENDING_ORDER_FAILED',
          id: order.id,
          error: 'انتهت صلاحية الطلب المؤجل — أعد إرسال طلبك',
          url: '/',
        });
        continue;
      }
      const res = await fetch('/api/public/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(order.payload),
      });
      if (res.ok) {
        const result = await readJsonResponse(res);
        await deletePendingOrder(order.id);
        await notifyWindowClients({
          type: 'PENDING_ORDER_SUBMITTED',
          id: order.id,
          order: result?.order || null,
        });
      } else {
        // 429 is the rate limiter, not a verdict on the order: the cap resets
        // in under a minute, so deleting here destroyed real orders exactly
        // when the shop was busiest (and the 4xx branch used to do that).
        if (res.status >= 400 && res.status < 500 && !RETRYABLE_STATUS.has(res.status)) {
          const result = await readJsonResponse(res);
          await deletePendingOrder(order.id);
          await notifyCustomer({
            type: 'PENDING_ORDER_FAILED',
            id: order.id,
            error: result?.error || 'تعذّر إرسال الطلب المؤجل',
            url: '/',
          });
        } else {
          shouldRetry = true;
        }
      }
    } catch {
      shouldRetry = true;
    }
  }

  // Rejecting the sync promise asks the browser to schedule another attempt.
  // Resolving while retryable entries remain would strand them indefinitely.
  if (shouldRetry) throw new Error('pending orders still require retry');
}

async function readPendingOrders() {
  const db = await openPendingDb();
  try {
    const tx = db.transaction(PENDING_STORE, 'readonly');
    const store = tx.objectStore(PENDING_STORE);
    return await new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function deletePendingOrder(id) {
  const db = await openPendingDb();
  try {
    const tx = db.transaction(PENDING_STORE, 'readwrite');
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      tx.objectStore(PENDING_STORE).delete(id);
    });
  } finally {
    db.close();
  }
}

async function readJsonResponse(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function notifyWindowClients(message) {
  const clients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  let sent = 0;
  for (const client of clients) {
    try {
      client.postMessage(message);
      sent += 1;
    } catch {
      // A window can close between matchAll() and postMessage().
    }
  }
  return sent;
}

/**
 * The queued-order outcome must reach the customer even when the tab is gone —
 * which is the normal state for an order waiting on Background Sync. With no
 * window listening, show it as a notification instead of dropping it.
 */
async function notifyCustomer(message) {
  // The window message contract stays exactly as it was (the page listens for
  // type/id/error); `url` is only for the notification fallback.
  const { url, ...windowMessage } = message;
  const sent = await notifyWindowClients(windowMessage);
  if (sent > 0) return;
  try {
    await self.registration.showNotification('دكان', {
      body: message.error,
      tag: 'dokan-pending-order',
      data: { url: url || '/' },
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
    });
  } catch {
    // Notification permission revoked: nothing else can be done from here.
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === 'submit-pending-order') {
    event.waitUntil(submitPendingOrders());
  }
});
