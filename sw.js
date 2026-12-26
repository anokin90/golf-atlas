// Only used when the app is hosted on its own address: keeps it working without signal on the course.
const V = 'golf-atlas-v8', TILES = 'golf-atlas-photos', KEEP = 2600, SHELL = ['./', 'index.html', 'app.js', 'golf.js', 'caddie.js', 'photos.js', 'formats.js', 'tools.js', 'swing.js', 'live.js', 'social.js', 'data/courses.json', 'data/aus.json'];
const PHOTO = /^https:\/\/(maps\.six\.nsw\.gov\.au|spatial-img\.information\.qld\.gov\.au|services\.thelist\.tas\.gov\.au)\/.*\/tile\//;
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== V && n !== TILES).map(n => caches.delete(n)))).then(() => clients.claim())));
// Photos: use the saved copy if there is one, and drop the oldest once there are too many
let added = 0;
async function photo(e) {
  const c = await caches.open(TILES), old = await c.match(e.request, { ignoreVary: true }); if (old) return old;
  const r = await fetch(e.request);
  if (r.ok) { const copy = r.clone(); e.waitUntil(c.put(e.request, copy).then(async () => { if (++added % 100 === 0) { const k = await c.keys(); await Promise.all(k.slice(0, Math.max(0, k.length - KEEP)).map(q => c.delete(q))); } }).catch(() => {})); }
  return r;
}
addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (PHOTO.test(e.request.url)) return e.respondWith(photo(e));
  // Scores, friends and weather must always be fresh, so only the app's own files and its font are kept
  const u = new URL(e.request.url); if (u.origin !== location.origin && !/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return;
  e.respondWith(caches.open(V).then(async c => {
    const old = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; });
    if (old) { e.waitUntil(net.catch(() => {})); return old; }
    return net;
  }));
});
