'use strict';

// App-shell cache-first service worker, active only on remote deployments — on localhost it is
// never installed, so every request there goes straight to the server instead. CACHE and
// PRECACHE below are placeholders: server/service-worker.js's buildSwContent() rewrites both
// (a fingerprinted cache name, the full discovered asset list) before this file is ever served —
// see GET /sw.js in server/routes/static.js, which regenerates it dynamically on every request.

// auto updated if anything changes
const CACHE = 'racemaster-20260625145805';

// auto computed when the server sees a request for this file
const PRECACHE = [];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)));
});

self.addEventListener('message', e => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (e.data?.type === 'VERIFY_PRECACHE') e.waitUntil(verifyPrecache(e.source));
});

// Paranoia check, run once per page load (see js/connect.js's startPrecacheCheck): cache.addAll
// in 'install' above is meant to be all-or-nothing, so this only guards against an entry going
// missing from the cache anyway. It reports back to the page whenever asked, while there's still a
// connection to do something about it (e.g. reload, redeploy). (The field report of print forms
// losing their styling offline was NOT a missing entry — every file was cached. The print popup
// and iframe are script-created about:blank documents, which Chrome does not put under this
// service worker, so their stylesheet links bypassed the cache; js/forms/preview.js now fetches
// the CSS from the main page instead.)
async function verifyPrecache(client) {
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const url of PRECACHE) {
    if (!(await cache.match(url))) missing.push(url);
  }
  client?.postMessage({ type: 'PRECACHE_CHECK_RESULT', missing });
}

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

const DEV_MODE = false; // set false for production cache-first behaviour

self.addEventListener('fetch', e => {
  // Only cache GET requests for same origin
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  // Never cache API requests — auth headers are added by the client and
  // responses must always be fresh from the server
  if (url.pathname.startsWith('/api/')) return;

  // In dev mode: network-first (always fetch fresh, fall back to cache)
  if (DEV_MODE) {
    e.respondWith(
      fetch(e.request).then(response => {
        if (!response || response.status !== 200 || response.type !== 'basic') return response;
        const clone = response.clone();
        caches.open(CACHE).then(cache => cache.put(e.request, clone));
        return response;
      }).catch(() => caches.match(e.request).then(cached => {
        if (cached) return cached;
        if (e.request.mode === 'navigate') return caches.match('/index.html');
      }))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(response => {
        if (!response || response.status !== 200 || response.type !== 'basic') return response;
        const clone = response.clone();
        caches.open(CACHE).then(cache => cache.put(e.request, clone));
        return response;
      }).catch(() => {
        // Fallback to index for navigation
        if (e.request.mode === 'navigate') return caches.match('/index.html');
      });
    })
  );
});