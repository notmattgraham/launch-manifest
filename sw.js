// App shell is cached so the app opens instantly and offline. Launch data is NOT cached here:
// app.js keeps its own copy in localStorage and decides when to refetch.
const VERSION = 'lm-v1';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest', 'fonts/D-DIN.otf', 'fonts/D-DIN-Bold.otf', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-512.png'];
const IMAGES = 'lm-images';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== IMAGES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // Network first for the shell (so updates arrive), falling back to the cache offline.
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
    return;
  }
  if (/thespacedevs-prod\..*digitaloceanspaces\.com$/.test(url.hostname)) {
    // Launch photos: cache first (they rarely change), keep the cache small.
    e.respondWith(caches.open(IMAGES).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') {
        c.put(e.request, res.clone());
        c.keys().then((keys) => keys.slice(0, Math.max(0, keys.length - 40)).forEach((k) => c.delete(k)));
      }
      return res;
    }));
  }
});
