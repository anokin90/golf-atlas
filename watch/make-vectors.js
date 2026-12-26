// Works out answers with the web app's own code, for the watch apps to match: node watch/make-vectors.js
// Distances to the green, which data file a course is in, and the starting card for a course nobody has mapped.
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), Golf = require('../golf.js');
const src = fs.readFileSync(root + '/app.js', 'utf8'), cut = (a, b) => { const i = src.indexOf(a); if (i < 0) throw Error('app.js no longer has ' + a); return src.slice(i, src.indexOf(b, i)); };
const A = new Function(`${cut('const shard =', '\n')}\n${cut('const centre =', '\n')}\n${cut('const inside =', '\n')}\n${cut('const D =', '\n')}\n${cut('const nearest =', '\n')}\nreturn { shard, centre, inside, D, nearest };`)();
const read = f => JSON.parse(fs.readFileSync(f, 'utf8')), rows = read(root + '/data/courses.json'), pick = rows.filter(r => /^(Royal Melbourne Golf Club|Kingston Heath Golf Club|The Australian Golf Club|Barnbougle)/.test(r[1])).slice(0, 4);
const out = { shards: rows.filter((_, i) => i % 97 === 0).map(r => [r[0], A.shard(r[0])]), cards: [[18, 72], [18, 0], [9, 34], [18, 69], [12, 45]].map(([h, p]) => { const c = Golf.defaultCard(h, p); return { h, p, par: c.par, si: c.si }; }), courses: [] };
for (const r of pick) {
  const g = read(`${root}/data/geo/${String(A.shard(r[0])).padStart(2, '0')}.json`).find(v => v.i === r[0]); if (!g?.k?.length) continue; const raw = { i: g.i, c: g.c, g: g.g, k: g.k };
  const un = a => { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) o.push([x += a[i], y += a[i + 1]]); return o; }, G = { g: g.g.map(un) }; G.mid = G.g.map(A.centre); const k = g.k[0], checks = [];
  k.p.forEach((_, h) => { const c = k.g?.[h]; if (!c) return; const n = A.nearest(G, c, 45), poly = n < 0 ? [c] : G.g[n], mid = n < 0 ? c : G.mid[n], line = k.l?.[h] || [c]; line.slice(0, 2).forEach(([x, y]) => { x += 7; y -= 4; const lat = g.c[0] + y / 110600, lon = g.c[1] + x / (111320 * Math.cos(g.c[0] * Math.PI / 180)), d = poly.map(q => A.D(q, [x, y])); checks.push({ h, lat, lon, mid: Math.round(A.D(mid, [x, y])), front: poly.length > 2 ? Math.round(Math.min(...d)) : null, back: poly.length > 2 ? Math.round(Math.max(...d)) : null }); }); });
  out.courses.push({ entry: raw, checks });
}
fs.writeFileSync(__dirname + '/vectors/course.json', JSON.stringify(out)); console.log(out.courses.map(c => c.entry.i + ' ' + c.checks.length + ' distances').join(', '), out.shards.length, 'shards', fs.statSync(__dirname + '/vectors/course.json').size, 'bytes');
