// Only used when the app is hosted on its own address: keeps it working without signal on the course.
const V = 'golf-atlas-v3', SHELL = ['./', 'index.html', 'app.js', 'golf.js', 'caddie.js', 'data/courses.json', 'data/aus.json'];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== V).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(V).then(async c => {
    const old = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok || r.type === "opaque") c.put(e.request, r.clone()); return r; });
    if (old) { e.waitUntil(net.catch(() => {})); return old; }
    return net;
  }));
});
