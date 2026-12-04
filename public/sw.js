/* Minimal service worker: makes the app installable and shows a friendly page when offline.
   It caches NO account data, API responses or app pages: money screens must always be live. */
const CACHE = 'hifreety-shell-v1';
const SHELL = ['/offline.html', '/logo-mark.png', '/icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.mode !== 'navigate') return; // everything else goes straight to the network
  e.respondWith(fetch(r).catch(() => caches.match('/offline.html')));
});
