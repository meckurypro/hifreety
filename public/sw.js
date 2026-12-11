/* Minimal service worker: makes the app installable and keeps people from being locked out on a weak connection.
   It caches NO account data, API responses or app pages: money screens must always be live.
   Navigation: wait for the network (slow is not offline), try twice, and only then show the offline page.
   The offline page and its logo are served from the cache, and the offline page reconnects by itself. */
const CACHE = 'hifreety-shell-v2';
const SHELL = ['/offline.html', '/logo-mark.png', '/icons/icon-192.png'];
const WAIT_MS = 12000;

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

const wait = (p, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('slow')), ms); p.then(v => { clearTimeout(t); res(v); }, x => { clearTimeout(t); rej(x); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function navigate(request) {
  for (let i = 0; i < 2; i++) {
    try { return await wait(fetch(request.clone()), WAIT_MS); } catch (_) { if (i === 0) await sleep(1000); }
  }
  return (await caches.match('/offline.html')) || new Response('You are offline. Please check your connection.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (r.mode === 'navigate') { e.respondWith(navigate(r)); return; }
  if (url.origin === self.location.origin && SHELL.includes(url.pathname)) { e.respondWith(caches.match(r).then(hit => hit || fetch(r))); return; } // so the offline page always has its logo
});
