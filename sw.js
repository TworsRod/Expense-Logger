// Keeps the page on the phone so it opens without waiting for the network, and refreshes it in the background.
const NAME = 'expense-logger-shell-v1';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('expense-logger-') && k !== NAME).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Google calls never go through here
  const got = caches.open(NAME).then(c => c.match(e.request, { ignoreSearch: true }).then(hit => {
    const fresh = fetch(e.request, { cache: 'no-cache' }).then(r => r.ok ? c.put(u.origin + u.pathname, r.clone()).then(() => r, () => r) : r).catch(() => hit);
    return { hit, fresh };
  }));
  e.respondWith(got.then(x => x.hit || x.fresh));
  e.waitUntil(got.then(x => x.fresh));   // let the background refresh finish writing the cache
});
