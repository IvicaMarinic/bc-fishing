// Keeps the app and its saved DFO data available with no signal. Network first, saved copy second.
const NAME = 'bcfish-1';
const FILES = ['./', 'index.html', 'css/app.css', 'lib/leaflet.css', 'lib/leaflet.js', 'js/geo.js', 'js/rules.js', 'js/feeds.js', 'js/depth.js', 'js/app.js', 'icon.png', 'manifest.webmanifest', 'data/zones.json', 'data/closures.json', 'data/stations.json', 'data/rules.json', 'data/notices.json', 'data/insights.json', 'data/depth.bin', 'data/depth10.json'];
self.addEventListener('install', e => { e.waitUntil(caches.open(NAME).then(async c => { await c.addAll(FILES); await c.addAll((await (await c.match('data/depth10.json')).json()).map(f => 'data/depth10/' + f)); })); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== NAME && x !== 'tiles' && x !== 'charts').map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(NAME).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  else if (u.hostname === 'server.arcgisonline.com') e.respondWith(caches.open('tiles').then(async c => (await c.match(e.request, { ignoreVary: true })) || fetch(e.request).then(r => { c.put(e.request, r.clone()).then(() => c.keys()).then(k => k.slice(0, Math.max(0, k.length - 500)).forEach(x => c.delete(x))).catch(() => {}); return r; })));
  // marine charts: always the current chart when there is signal, the last 150 viewed pieces when there is not
  else if (u.hostname === 'egisp.dfo-mpo.gc.ca') e.respondWith(caches.open('charts').then(c => fetch(e.request).then(r => { if (r.ok && /^image/.test(r.headers.get('content-type') || '')) c.put(e.request, r.clone()).then(() => c.keys()).then(k => k.slice(0, Math.max(0, k.length - 150)).forEach(x => c.delete(x))).catch(() => {}); return r; }).catch(async () => (await c.match(e.request, { ignoreVary: true })) || Response.error())));
});
