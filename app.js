{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o)), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pad = n => String(n).padStart(2, '0'), today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const nice = s => { const [y, m, d] = s.split('-'); return new Date(+y, m - 1, +d).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
const sg = v => v > 0 ? '+' + v : v < 0 ? '−' + -v : 'E';
const css = n => { const e = css.e ||= document.body.appendChild(Object.assign(document.createElement('i'), { hidden: true })); e.style.color = `var(${n})`; return getComputedStyle(e).color; };
// Location works when the app is hosted on its own address; the claude.ai frame does not allow it
// Sites that show this page in a frame, claude.ai included, refuse location. If one ever allows it, findMe turns this on
let GPS = 'geolocation' in navigator && window === window.top && isSecureContext;
// In a frame taller than the screen, keep the header and tabs inside the part that is showing. Four strips cover the
// frame, because an observer only reports when the visible share of something changes
const strips = window === window.top ? [] : [0, 1, 2, 3].map(i => { const e = document.createElement('i'); e.style.cssText = `position:absolute;left:0;width:1px;height:25%;top:${i * 25}%;visibility:hidden`; document.documentElement.append(e); return e; }), shown = new Map();
const seen = new IntersectionObserver(a => {
  for (const e of a) shown.set(e.target, e.intersectionRect); const v = [...shown.values()].filter(r => r.height > 0), t = document.documentElement.style;
  const y0 = Math.min(...v.map(r => r.top)), y1 = Math.max(...v.map(r => r.bottom)); if (!v.length || y1 - y0 < 200) return;
  t.setProperty('--vt', Math.max(0, Math.round(y0)) + 'px'); t.setProperty('--vb', Math.max(0, Math.round(innerHeight - y1)) + 'px');
}, { threshold: Array.from({ length: 101 }, (_, i) => i / 100) }); strips.forEach(e => seen.observe(e));

/* ---------- storage: this device first, then the account ---------- */
const KEY = 'golf-atlas-1';
const S = { docs: {}, dirty: {}, uid: null, col: null, busy: new Set(), state: 'local' };
try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) { S.docs = v.docs || {}; S.dirty = v.dirty || {}; S.uid = v.uid || null; } } catch {}
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ docs: S.docs, dirty: S.dirty, uid: S.uid })); return true; } catch { return false; } };
function put(id, doc) { doc.u = Date.now(); S.docs[id] = doc; S.dirty[id] = 1; const ok = keep(); if (!ok && !S.col) toast('This browser is not saving. Copy your backup from Settings.'); flush(id); }
function drop(id) { delete S.docs[id]; S.dirty[id] = 2; keep(); flush(id); }
async function flush(id) {
  if (!S.col || S.busy.has(id) || !S.dirty[id]) return;
  S.busy.add(id);
  try {
    while (S.dirty[id]) {
      const d = S.docs[id], u = d?.u;
      if (d) await S.col.doc(id).set(clone(d)); else await S.col.doc(id).delete();
      if (S.docs[id]?.u === u) { delete S.dirty[id]; keep(); }
    }
    S.state = 'synced';
  } catch (e) { S.state = e?.code === 'quota_exceeded' ? 'full' : 'waiting'; }
  S.busy.delete(id);
}
const flushAll = () => Object.keys(S.dirty).forEach(flush);
async function connect() {
  const c = window.claude; if (!c?.use) return;
  const [db, user] = await Promise.all([c.use('db'), c.use('user')]).catch(() => []);
  const me = db && user && await user.id(); if (!me) return;
  if (S.uid && S.uid !== me) { S.docs = {}; S.dirty = {}; }
  S.uid = me; keep();
  S.col = db.collection('data/users/' + me);
  S.col.onSnapshot(q => {
    const seen = new Set();
    let ch = false;
    for (const d of q.docs) {
      seen.add(d.id); if (S.dirty[d.id]) continue;
      const v = d.data(); if (S.docs[d.id]?.u !== v.u) { S.docs[d.id] = clone(v); ch = true; }
    }
    if (!q.metadata.fromCache) {
      for (const id in S.docs) if (!seen.has(id) && !S.dirty[id]) { delete S.docs[id]; ch = true; }
      if (S.state === 'local') S.state = 'synced';
    }
    if (ch) { keep(); changed(); }
  }, () => { S.col = null; S.state = 'waiting'; });
  flushAll();
}
addEventListener('online', flushAll); setInterval(flushAll, 30000);

const profile = () => S.docs.profile || { name: '', sex: 'm', ga: '' };
const rounds = () => Object.entries(S.docs).filter(([k]) => k.startsWith('r_')).map(([, v]) => v).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.t || 0) - (a.t || 0));
const done = () => rounds().filter(r => r.done), live = () => rounds().filter(r => !r.done);
const saved = id => S.docs['c_' + id] || { cards: [] };
let social = null; // friends and live rounds, set up at the end
const saveRound = r => { put('r_' + r.id, r); social?.saved(r); };
const myHcp = () => { const p = profile(); return p.ga !== '' && p.ga != null ? { v: +p.ga, own: true } : { v: Golf.handicap(done(), p.sex).value, own: false }; };

/* ---------- courses ---------- */
let C = [], byId = {}, AUS = [], failed = false;
const STATES = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'];
const NAMES = { NSW: 'New South Wales', VIC: 'Victoria', QLD: 'Queensland', WA: 'Western Australia', SA: 'South Australia', TAS: 'Tasmania', ACT: 'Australian Capital Territory', NT: 'Northern Territory', NF: 'Norfolk Island', CX: 'Christmas Island' };
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f']/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\bsaint\b/g, 'st').replace(/\bmount\b/g, 'mt').trim();
const mx = lon => lon * Math.PI / 180, my = lat => -Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
function shape(a) { const [id, name, st, sub, lat, lon, h, par, web, ph, fl, al] = a; return { id, name, st, sub, lat, lon, h, par, web, ph, fl, al, x: lon == null ? null : mx(lon), y: lat == null ? null : my(lat), q: ' ' + norm([name, al, sub, st, NAMES[st]].join(' ')) }; }
let BASE = [];
function custom() {
  const mine = Object.entries(S.docs).filter(([k]) => k.startsWith('x_')).map(([k, v]) => ({ ...shape([k, v.name, v.st, v.sub, v.lat ?? null, v.lon ?? null, v.h || 0, v.par || 0, '', '', 32, '']) }));
  C = BASE.concat(mine).sort((a, b) => a.name.localeCompare(b.name)); byId = Object.fromEntries(C.map(c => [c.id, c]));
}
const noMap = new Set(), mapped = id => !noMap.has(id) && !!byId[id] && (!!(byId[id].fl & 4) || (!!Photos.source(byId[id].st) && byId[id].lat != null));
const geoCache = {};
const shard = i => { let h = 0; for (const ch of i) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 48; };
async function geo(id) {
  const c = byId[id]; if (!c || !(c.fl & 12)) return null;
  const n = shard(id);
  geoCache[n] ||= fetch(`data/geo/${pad(n)}.json`).then(r => r.ok ? r.json() : Promise.reject()).catch(() => { delete geoCache[n]; return []; });
  const g = (await geoCache[n]).find(v => v.i === id); if (!g) return null;
  if (!g.ready) {
    for (const l of 'ofgbtwrd') g[l] = (g[l] || []).map(a => { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) o.push([x += a[i], y += a[i + 1]]); return o; });
    g.mid = g.g.map(centre); g.k ||= [];
    const pts = [...g.f, ...g.g, ...g.t, ...g.b, ...g.k.flatMap(k => k.l || []).filter(Boolean)].flat(), all = pts.length ? pts : g.o.flat();
    g.box = box(all); g.ready = 1;
  }
  return g;
}
// A course nobody has drawn still has a map wherever there are aerial photos
async function land(id) {
  const g = await geo(id), c = byId[id]; if (g || !c || c.lat == null || !Photos.source(c.st)) return g;
  return geoCache['b' + id] ||= { i: id, c: [c.lat, c.lon], o: [], f: [], g: [], b: [], t: [], w: [], r: [], d: [], k: [], mid: [], box: [-1300, -1300, 1300, 1300], ready: 1, bare: true };
}
const centre = p => { let a = 0, x = 0, y = 0; p.forEach(([x0, y0], i) => { const [x1, y1] = p[(i + 1) % p.length], c = x0 * y1 - x1 * y0; a += c; x += (x0 + x1) * c; y += (y0 + y1) * c; }); return a ? [x / 3 / a, y / 3 / a] : p[0]; };
const box = p => p.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [1e9, 1e9, -1e9, -1e9]);
const inside = ([x, y], p) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Cards for a course: the player's own first, then any mapped card, then a default to correct
async function cardsFor(id) {
  const own = saved(id).cards || [], used = own.map(k => k.src), g = await geo(id), c = byId[id] || {};
  // A card nobody has corrected yet is only a guess, so mapped pars go ahead of it
  const plain = k => !k.sr && String(k.par) === String(Golf.defaultCard(k.par.length, Golf.sum(k.par)).par);
  if (g?.k.length) return own.filter(k => !plain(k)).concat(g.k.map((k, i) => ({ id: 'map' + i, name: k.n || 'From the map', par: k.p, si: k.s.some(Boolean) ? k.s : Golf.defaultCard(k.p.length).si, m: k.m, g: k.g || [], sr: 0, slope: 0, map: true, est: k.e, noi: !k.s.some(Boolean) })).filter(k => !used.includes(k.id)), own.filter(plain));
  if (own.length) return own;
  return [{ id: 'def', g: [], ...Golf.defaultCard(c.h, c.par) }];
}
function saveCard(cid, card) {
  const doc = clone(saved(cid)); doc.cards ||= [];
  if (/^map/.test(card.id)) card.src = card.id;
  if (!card.id || card.id === 'def' || card.src === card.id) card.id = uid();
  const i = doc.cards.findIndex(k => k.id === card.id); if (i < 0) doc.cards.push(clone(card)); else doc.cards[i] = clone(card);
  put('c_' + cid, doc); return card;
}

/* ---------- pan and zoom canvas ---------- */
class View {
  constructor(cv, o) {
    Object.assign(this, { cv, o, x: 0, y: 0, k: 1, k0: 1, co: 1, si: 0, p: new Map() });
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(cv);
    const at = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    cv.addEventListener('pointerdown', e => { const q = at(e); this.p.set(e.pointerId, q); try { cv.setPointerCapture(e.pointerId); } catch {} this.mv = this.p.size > 1 ? 99 : 0; this.hold = this.p.size === 1 ? o.grab?.(q, this) : null; });
    cv.addEventListener('pointermove', e => {
      const a = this.p.get(e.pointerId); if (!a) return;
      const b = at(e), q = [...this.p.values()];
      if (q.length > 1) {
        const o = q.find(v => v !== a); if (!o) return;
        const f = D(b, o) / (D(a, o) || 1); this.zoom(f, (a[0] + o[0]) / 2, (a[1] + o[1]) / 2);
        this.slide(a, b, .5);
      } else { this.mv += D(a, b); if (this.mv > 6 && this.hold) { this.p.set(e.pointerId, b); return this.hold(b); } if (this.mv > 6 && !this.home) this.slide(a, b, 1); }
      this.p.set(e.pointerId, b); this.clamp(); this.draw();
    });
    const up = e => { const a = this.p.get(e.pointerId); this.p.delete(e.pointerId); this.hold = null; if (a && e.type === 'pointerup' && this.mv < 7) o.tap?.(a, this); else o.moved?.(this); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { if (this.home && !e.ctrlKey && !o.wheel) return; if (this.home && e.deltaY > 0) return; e.preventDefault(); this.zoom(Math.exp(-e.deltaY * .0022), ...at(e)); this.draw(); clearTimeout(this.wt); this.wt = setTimeout(() => o.moved?.(this), 160); }, { passive: false });
    cv.style.touchAction = 'pan-y';
  }
  get home() { return this.k <= this.k0 * 1.02; }
  size() { const w = this.cv.clientWidth, h = this.cv.clientHeight; if (!w || !h) return; const f = !this.w || this.home; this.w = w; this.h = h; this.d = Math.min(devicePixelRatio || 1, 2.5); this.cv.width = w * this.d; this.cv.height = h * this.d; if (f && this.r) this.fit(this.r, this.pd); if (this.want) { this.fit(...this.want, false); this.want = null; } if (this.lk) this.look(...this.lk); this.draw(true); }
  fit(r, pd = 14, base = true) { if (base) { this.r = r; this.pd = pd; } if (!this.w) { if (!base) this.want = [r, pd]; return; } this.k = Math.min((this.w - 2 * pd) / Math.max(r[2] - r[0], 1e-6), (this.h - 2 * pd) / Math.max(r[3] - r[1], 1e-6)); if (base) this.k0 = this.k; this.x = (r[0] + r[2]) / 2; this.y = (r[1] + r[3]) / 2; this.touch(); this.draw(); }
  touch() { this.cv.style.touchAction = this.home && !this.o.fixed ? 'pan-y' : 'none'; }
  slide(a, b, f) { const p = this.inv(...a), q = this.inv(...b); this.x += (p[0] - q[0]) * f; this.y += (p[1] - q[1]) * f; this.lk = null; }
  turn(a) { this.co = Math.cos(a); this.si = Math.sin(a); }
  // Turn the map by an angle and frame some points, leaving room [top, right, bottom, left] for what sits on top
  look(pts, a, pd) {
    this.lk = [pts, a, pd]; if (!this.w) return; this.turn(a); const { co, si, w, h } = this, [t, r, b, l] = pd, q = box(pts.map(([x, y]) => [x * co - y * si, x * si + y * co]));
    this.k = Math.min(Math.max(Math.min((w - l - r) / Math.max(q[2] - q[0], 1e-6), (h - t - b) / Math.max(q[3] - q[1], 1e-6)), this.k0), this.k0 * (this.o.max || 12));
    const X = (q[0] + q[2]) / 2 - (l - r) / 2 / this.k, Y = (q[1] + q[3]) / 2 - (t - b) / 2 / this.k; this.x = X * co + Y * si; this.y = Y * co - X * si; this.touch(); this.draw();
  }
  zoom(f, px = this.w / 2, py = this.h / 2) { this.lk = null; const [a, b] = this.inv(px, py); this.k = Math.min(Math.max(this.k * f, this.k0), this.k0 * (this.o.max || 12)); const [c, d] = this.inv(px, py); this.x += a - c; this.y += b - d; if (this.home && this.r) { this.k = this.k0; this.x = (this.r[0] + this.r[2]) / 2; this.y = (this.r[1] + this.r[3]) / 2; } this.touch(); }
  clamp() { if (!this.r) return; this.x = Math.min(Math.max(this.x, this.r[0]), this.r[2]); this.y = Math.min(Math.max(this.y, this.r[1]), this.r[3]); }
  at(x, y) { const a = (x - this.x) * this.k, b = (y - this.y) * this.k; return [a * this.co - b * this.si + this.w / 2, a * this.si + b * this.co + this.h / 2]; }
  inv(px, py) { const a = px - this.w / 2, b = py - this.h / 2; return [(a * this.co + b * this.si) / this.k + this.x, (b * this.co - a * this.si) / this.k + this.y]; }
  draw(now) { if (now) return this.paint(); this.q ||= requestAnimationFrame(() => { this.q = 0; this.paint(); }); }
  paint() { if (!this.w) return; const g = this.cv.getContext('2d'); g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, this.w, this.h); this.o.draw(g, this); }
  end() { this.ro.disconnect(); }
}

/* ---------- Australia map and course list ---------- */
const TOWNS = [['Perth', -31.95, 115.86, 1], ['Adelaide', -34.93, 138.6, 1], ['Melbourne', -37.81, 144.96, 1], ['Hobart', -42.88, 147.33, 1], ['Sydney', -33.87, 151.21, 1], ['Brisbane', -27.47, 153.03, 1], ['Darwin', -12.46, 130.84, 1], ['Alice Springs', -23.7, 133.88, 1], ['Cairns', -16.92, 145.77, 1], ['Canberra', -35.28, 149.13, 2], ['Townsville', -19.26, 146.82, 2], ['Broome', -17.96, 122.24, 2], ['Kalgoorlie', -30.75, 121.47, 2], ['Launceston', -41.43, 147.14, 3], ['Newcastle', -32.93, 151.78, 3], ['Gold Coast', -28.02, 153.4, 3], ['Geelong', -38.15, 144.36, 4], ['Ballarat', -37.56, 143.85, 3], ['Bendigo', -36.76, 144.28, 3], ['Albany', -35.02, 117.88, 3], ['Mildura', -34.19, 142.16, 3], ['Dubbo', -32.25, 148.6, 3], ['Tamworth', -31.09, 150.93, 3], ['Wagga Wagga', -35.11, 147.37, 3], ['Rockhampton', -23.38, 150.51, 3], ['Mackay', -21.14, 149.19, 3], ['Toowoomba', -27.56, 151.95, 4], ['Port Lincoln', -34.72, 135.86, 3], ['Mount Gambier', -37.83, 140.78, 3], ['Mount Isa', -20.73, 139.49, 2], ['Coffs Harbour', -30.3, 153.11, 3], ['Bunbury', -33.33, 115.64, 3], ['Geraldton', -28.77, 114.61, 2], ['Wollongong', -34.42, 150.89, 4], ['Sunshine Coast', -26.65, 153.07, 4], ['Port Hedland', -20.31, 118.6, 2], ['Longreach', -23.44, 144.25, 2], ['Broken Hill', -31.95, 141.45, 2]];
const F = { q: '', st: '', kind: 'all', n: 40, view: null }, HOME = [mx(112.6), my(-9.6), mx(154.4), my(-44.2)];
let playedSet = new Set(), wish = new Set(), sel = null, col = {}, hit = [];
const flagAt = (g, x, y, s) => { g.strokeStyle = col.on; g.lineWidth = Math.max(1.5, s * .16); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - s * 2); g.stroke(); g.fillStyle = col.flag; g.beginPath(); g.moveTo(x, y - s * 2); g.lineTo(x + s * 1.35, y - s * 1.5); g.lineTo(x, y - s); g.closePath(); g.fill(); g.lineWidth = 1; g.stroke(); };
const paints = () => col = { sea: css('--sea'), land: css('--land'), edge: css('--edge'), flag: '#ffd60a', on: '#0e2a30' };
const atlas = new View($('#aus'), {
  max: 900, wheel: true,
  draw(g, v) {
    $('.tally').hidden = !!sel || !v.home;
    for (const [, rs] of AUS) for (const r of rs) {
      g.beginPath(); for (let i = 0; i < r.length; i += 2) { const [a, b] = v.at(r[i], r[i + 1]); i ? g.lineTo(a, b) : g.moveTo(a, b); }
      g.closePath(); g.fillStyle = col.land; g.fill(); g.strokeStyle = col.edge; g.lineWidth = 1; g.stroke();
    }
    const z = v.k / v.k0, r = Math.min(7, 1.5 + Math.log2(z) * .75 + (v.w > 700 ? .5 : 0)), on = new Set(hit.map(c => c.id)), dim = F.q || F.st || F.kind !== 'all', vis = [], flags = [];
    for (const c of C) {
      if (c.x == null) continue; const [x, y] = v.at(c.x, c.y); if (x < -20 || y < -20 || x > v.w + 20 || y > v.h + 20) continue;
      const m = !dim || on.has(c.id); if (m) vis.push([c, x, y]);
      if (playedSet.has(c.id)) { flags.push([x, y, c]); continue; }
      g.globalAlpha = m ? 1 : .22; g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = '#fff'; g.fill();
      if (wish.has(c.id)) { g.lineWidth = 2; g.strokeStyle = col.flag; g.beginPath(); g.arc(x, y, r + 2.5, 0, 7); g.stroke(); }
    }
    g.globalAlpha = 1; flags.sort((a, b) => a[1] - b[1]).forEach(([x, y]) => flagAt(g, x, y, Math.min(13, 7 + Math.log2(z))));
    if (me.pos) { const [x, y] = v.at(mx(me.pos[1]), my(me.pos[0])); g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = '#0e2a30'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); }
    const used = [], text = (t, x, y, f, a) => { g.font = f; const w = g.measureText(t).width, X = a === 'r' ? x - w : x, b = [X - 3, y - 12, X + w + 3, y + 5]; if (used.some(u => u[0] < b[2] && u[2] > b[0] && u[1] < b[3] && u[3] > b[1]) || b[0] < 0 || b[2] > v.w) return false; used.push(b); g.lineJoin = 'round'; g.strokeStyle = '#0e2a30cc'; g.lineWidth = 3.5; g.strokeText(t, X, y); g.fillStyle = '#fff'; g.fillText(t, X, y); return true; };
    const s = sel && byId[sel]; if (s?.x != null) { const [x, y] = v.at(s.x, s.y); g.lineWidth = 3; g.strokeStyle = col.flag; g.beginPath(); g.arc(x, y, r + 6, 0, 7); g.stroke(); text(s.name, x + r + 10, y + 4, '800 15px Overpass,sans-serif') || text(s.name, x - r - 10, y + 4, '800 15px Overpass,sans-serif', 'r'); }
    if (vis.length <= 45 && z > 4) for (const [c, x, y] of vis) c.id !== sel && text(c.name, x + r + 5, y + 4, '600 13px Overpass,sans-serif');
    const lvl = z < 1.7 ? 1 : z < 3 ? 2 : z < 8 ? 3 : 4;
    if (z < 60) for (const [n, la, lo, l] of TOWNS) if (l <= lvl) { const [x, y] = v.at(mx(lo), my(la)); if (x > 0 && y > 0 && x < v.w && y < v.h) { const west = lo < 122 || (lo > 137 && lo < 140) || (la < -37 && lo < 145.5 && z < 3); text(n, west ? x - 7 : x + 7, y + 4, '600 13px Overpass,sans-serif', west ? 'r' : '') || text(n, west ? x + 7 : x - 7, y + 4, '600 13px Overpass,sans-serif', west ? '' : 'r'); } }
  },
  tap([px, py], v) {
    const near = C.filter(c => c.x != null).map(c => { const [x, y] = v.at(c.x, c.y); return [Math.hypot(x - px, y - py), c]; }).filter(a => a[0] < 24).sort((a, b) => a[0] - b[0]);
    if (near.length > 5 && v.k < v.k0 * 200) { v.zoom(4, px, py); v.draw(); sel = null; } else sel = near[0]?.[1].id || null;
    pop(); v.draw(); list();
  },
  moved() { me.list = false; F.n = 40; list(); }
});
function pop() { const c = byId[sel], p = $('#pop'); p.hidden = !c; $('.tally').hidden = !!c; if (c) p.innerHTML = `<div><b>${esc(c.name)}</b><br><span class="sm dim">${esc(where(c))}</span></div><a class="btn go" href="#course-${esc(c.id)}">Open</a>`; }
const where = c => [c.sub, c.st in NAMES && c.st.length === 2 && !STATES.includes(c.st) ? NAMES[c.st] : c.st].filter(Boolean).join(', ');
const best = id => { const s = done().filter(r => r.course.id === id && r.idx.length === 18 && Golf.complete(r)).map(r => Golf.tally(r, r.players[0]).gross); return s.length ? Math.min(...s) : null; };
function row(c, mine) {
  const b = best(c.id), i = [c.h && c.h + ' holes', c.par && 'par ' + c.par].filter(Boolean).join(', ');
  return `<li><a href="#course-${esc(c.id)}"><i class="pin ${playedSet.has(c.id) ? 'p' : wish.has(c.id) ? 'w' : ''}"></i><span class="grow"><b>${esc(c.name)}</b><span class="sm dim">${esc(where(c))}${i ? ' · ' + esc(i) : ''}${mine ? ' · ' + (far(c) < .05 ? 'you’re here' : kms(far(c))) : ''}</span></span>${b ? `<span class="big num">${b}<br><span class="sm dim" style="font-weight:400">best</span></span>` : ''}</a></li>`;
}
function list() {
  const w = norm(F.q).split(' ').filter(Boolean), v = atlas, mine = me.pos && me.list && !w.length && !F.st, zoomed = v.w && !v.home && !w.length && !F.st && !mine;
  let a = C;
  if (F.st) a = a.filter(c => c.st === F.st || (F.st === 'NSW' && c.st === 'NF') || (F.st === 'WA' && c.st === 'CX'));
  if (F.kind === 'played') a = a.filter(c => playedSet.has(c.id)); if (F.kind === 'wish') a = a.filter(c => wish.has(c.id));
  if (F.kind === '18') a = a.filter(c => c.h >= 18); if (F.kind === '9') a = a.filter(c => c.h && c.h < 18); if (F.kind === 'map') a = a.filter(c => c.fl & 4);
  if (w.length) { a = a.filter(c => w.every(t => c.q.includes(' ' + t))); const n = norm(F.q), s = c => { return Math.min(...[c.name, ...c.al.split('; ')].filter(Boolean).map((x, i) => { const k = norm(x); return (k === n ? 0 : k.startsWith(n) ? 1 : (' ' + k).includes(' ' + n) ? 2 : 3) + (i ? .5 : 0); })); }; a = a.map(c => [s(c), c]).sort((x, y) => x[0] - y[0]).map(x => x[1]); }
  hit = a;
  if (zoomed) { const [x0, y0] = v.inv(0, 0), [x1, y1] = v.inv(v.w, v.h), cx = v.x, cy = v.y; a = a.filter(c => c.x != null && c.x > x0 && c.x < x1 && c.y > y0 && c.y < y1).sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy)); }
  if (mine) a = a.filter(c => c.lat != null).map(c => [far(c), c]).sort((p, q) => p[0] - q[0]).map(x => x[1]);
  $('#count').textContent = failed ? 'The course list did not load. Check your connection and open the app again.' : !C.length ? 'Loading courses…' : a.length ? `${a.length.toLocaleString()} ${a.length === 1 ? 'course' : 'courses'}${zoomed ? ' in this part of the map' : mine ? ', nearest first' : ''}` : F.kind === 'played' ? 'No rounds here yet. Courses you play get a yellow flag.' : F.kind === 'wish' ? 'Open a course and choose “Want to play” to keep it here.' : zoomed ? 'No courses in this part of the map.' : 'No course matches. Try the town name, or add it below.';
  $('#clist').innerHTML = a.slice(0, F.n).map(c => row(c, mine)).join(''); $('#more').hidden = a.length <= F.n; atlas.draw();
}
const me = { pos: null, st: '', at: 0, near: [] }, far = c => me.near.find(n => n.c === c)?.d ?? kmTo(c), kms = d => (d < 10 ? d.toFixed(1) : Math.round(d).toLocaleString()) + ' km';
function chips() {
  const of = s => C.filter(c => c.st === s), pl = [...playedSet].filter(id => byId[id]);
  $('#played').textContent = pl.length; $('#ofall').textContent = `of ${C.length.toLocaleString()} courses played`;
  $('#f-st').innerHTML = [['', 'All states'], ...STATES.map(s => [s, `${s}, ${of(s).filter(c => playedSet.has(c.id)).length} of ${of(s).length} played`])].map(([k, n]) => `<option value="${k}">${n}</option>`).join(''); $('#f-st').value = F.st;
  $('#f-kind').innerHTML = [['all', 'Every course'], ['played', 'Played'], ['wish', 'Want to play'], ['18', '18 holes'], ['9', '9 holes'], ['map', 'Has a hole map']].map(([k, n]) => `<option value="${k}">${n}</option>`).join(''); $('#f-kind').value = F.kind;
  $('#near').hidden = !GPS;
}
/* ---------- where you are ---------- */
const kmTo = c => Math.hypot((c.lon - me.pos[1]) * 111.32 * Math.cos(me.pos[0] * Math.PI / 180), (c.lat - me.pos[0]) * 110.6);
// Runs when the app opens, when it comes back after a while, and from the Near me button
function findMe(asked) {
  if (!('geolocation' in navigator) || !isSecureContext) return; me.at = Date.now(); if (GPS && !me.pos) { me.st = 'ask'; here(); }
  navigator.geolocation.getCurrentPosition(async p => {
    GPS = true; me.pos = [p.coords.latitude, p.coords.longitude]; me.st = ''; if (!C.length) return;
    const near = C.filter(c => c.lat != null).map(c => [kmTo(c), c]).sort((a, b) => a[0] - b[0]).slice(0, 8);
    // Close by, measure to the edge of the course rather than its middle, so neighbouring clubs are told apart
    me.near = (await Promise.all(near.map(async ([d, c]) => {
      const g = d < 4 && await geo(c.id).catch(() => null); if (!g) return { d, c, on: d < .7 };
      const w = [(me.pos[1] - g.c[1]) * 111320 * Math.cos(g.c[0] * Math.PI / 180), (me.pos[0] - g.c[0]) * 110600], m = Math.min(...(g.o.length ? g.o : [...g.f, ...g.g, ...g.t]).map(q => Caddie.toPoly(w, q))) / 1000;
      return { d: m, c, on: m < .15 };
    }))).sort((a, b) => a.d - b.d);
    me.list = true; if (!F.q && !F.st) { atlas.fit(HOME); atlas.fit(box([[mx(me.pos[1]), my(me.pos[0])], ...near.map(([, c]) => [c.x, c.y])]), 34, false); atlas.touch(); }
    here(); chips(); list(); if (route()[0] === 'play' && !R()) play();
  }, e => { me.st = GPS && !me.pos ? 'off' : ''; here(); if (asked) toast(e.code === 1 ? 'Location is turned off for this app' : 'Your phone could not get a location. Try again outside'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
}
function here() {
  const el = $('#here'), n = me.near[0]; el.hidden = !(me.st || n); if (el.hidden) return;
  if (me.st) { el.className = 'note row'; el.innerHTML = me.st === 'ask' ? 'Finding the course you’re at…' : '<span class="grow">Location is off, so the app can’t tell which course you’re at. Allow it for this site, then try again.</span><button data-a="near">Try again</button>'; return; }
  const c = n.c, on = live().find(r => r.course.id === c.id);
  el.className = 'sug row'; el.innerHTML = `<div class="grow"><span>${n.on ? 'You’re at' : `Nearest course, ${kms(n.d)} away`}</span><b><a href="#course-${esc(c.id)}">${esc(c.name)}</a></b></div>${on ? `<button data-a="resume" data-id="${esc(on.id)}">Resume round</button>` : `<button data-a="setup" data-id="${esc(c.id)}">Start a round</button>`}`;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && GPS && Date.now() - me.at > 3e5) findMe(); });
function toState() { if (!F.st) return atlas.fit(HOME); const p = C.filter(c => c.st === F.st && c.x != null); atlas.fit(HOME); atlas.fit(box(p.map(c => [c.x, c.y])), 40, false); atlas.touch(); }

/* ---------- course drawing ---------- */
const TURF = { o: '#55843f', r: '#4b7a38', f: '#7fb35a', t: '#a5d07b', g: '#bfeb92', b: '#f3e2b3', w: '#3b9cc0', d: '#6ba04e' };
const EDGE = { g: ['#8cc566', 2.6], b: ['#cdb27a', 1], w: ['#8ccbe0', 1.2], t: ['#6d9c4b', .8] };
// Drawn map: polygons with rounded corners, mown stripes on the fairways, and a fringe, lip or bank where there is one
function turf(g, v, G) {
  g.fillStyle = '#3f6f33'; g.fillRect(0, 0, v.w, v.h);
  for (const l of 'ordfwtbg') {
    if (!G[l].length) continue; g.beginPath();
    for (const p of G[l]) {
      const q = p.map(([x, y]) => v.at(x, -y)), n = q.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (l === 'o' || l === 't' || n < 4) q.forEach((a, i) => i ? g.lineTo(...a) : g.moveTo(...a));
      else { g.moveTo(...mid(q[n - 1], q[0])); q.forEach((a, i) => g.quadraticCurveTo(...a, ...mid(a, q[(i + 1) % n]))); }
      g.closePath();
    }
    const e = EDGE[l]; if (e && v.k > .25) { g.strokeStyle = e[0]; g.lineJoin = 'round'; g.lineWidth = e[1] * 2 * v.k; g.stroke(); }
    g.fillStyle = TURF[l]; g.fill();
    if (l === 'f' && v.k > .45) { g.save(); g.clip(); g.fillStyle = '#ffffff14'; const s = 9 * v.k, o = v.at(0, 0)[1] % (2 * s) - 2 * s; for (let y = o; y < v.h; y += 2 * s) g.fillRect(0, y, v.w, s); g.restore(); }
  }
}
// One set of photos is kept at a time, for the course being looked at
let lay = null;
function layer(id, g) {
  if (lay?.id === id) return lay; const s = byId[id] && Photos.source(byId[id].st); if (!s) return null;
  lay = new Photos.Layer(s, g.c, () => { cView?.draw(); hView?.draw(); }); lay.id = id; return lay;
}
const lit = L => !!L && photo && !L.dead;
function ground(x, v, g, L) {
  if (!lit(L)) return turf(x, v, g);
  if (L.full !== 1) g.bare ? (x.fillStyle = '#31452b', x.fillRect(0, 0, v.w, v.h)) : turf(x, v, g);
  L.full = L.draw(x, v);
}
const tag = (g, t, x, y, bg = '#ffd60a', fg = '#0e2a30') => { g.font = '800 14px Overpass,sans-serif'; const w = Math.max(22, g.measureText(t).width + 10); g.fillStyle = bg; g.beginPath(); g.roundRect(x - w / 2, y - 11, w, 22, 6); g.fill(); g.fillStyle = fg; g.textAlign = 'center'; g.fillText(t, x, y + 5); g.textAlign = 'left'; };
const scaleBar = (g, v) => { const m = [50, 100, 200, 500, 1000, 2000, 5000].find(m => m * v.k > 56) || 5000, w = m * v.k; g.fillStyle = '#fff'; g.fillRect(12, v.h - 14, w, 3); g.font = '600 13px Overpass,sans-serif'; g.fillText(m < 1000 ? m + ' m' : m / 1000 + ' km', 12, v.h - 20); };
const flip = b => [b[0], -b[3], b[2], -b[1]];
let cView = null, hView = null;

/* ---------- course page ---------- */
async function course(id) {
  const c = byId[id], el = $('#v-course'); if (!c) { el.innerHTML = `<div class="pad"><h1>${C.length ? 'Course not found' : 'Loading…'}</h1><a href="#courses">Back to all courses</a></div>`; return; }
  const mine = done().filter(r => r.course.id === id), full = mine.filter(r => r.idx.length === 18 && Golf.complete(r)).map(r => Golf.tally(r, r.players[0]).gross), doc = saved(id), url = /^https:\/\//.test(c.web) ? c.web : '';
  const facts = [[c.h, 'holes' + (c.fl & 2 ? ' (counted from the map)' : '')], [c.par, 'par'], [mine.length, mine.length === 1 ? 'round here' : 'rounds here'], [full.length && Math.min(...full), 'best 18'], [full.length > 1 && Golf.r1(Golf.sum(full) / full.length), 'average']].filter(f => f[0]);
  el.innerHTML = `${c.fl & 12 || (Photos.source(c.st) && c.lat != null) ? '<div class="map hero"><canvas id="cmap" role="img" aria-label="Map of the course"></canvas><div class="zoom"><button data-a="czin" aria-label="Zoom in">+</button><button data-a="czout" aria-label="Zoom out">−</button><button id="cph" data-a="photo" hidden></button></div><p class="by" id="cby"></p></div>' : ''}
  <div class="pad"><div class="f"><h1>${esc(c.name)}</h1><p class="dim">${esc(where(c))}${c.al ? ` · also listed as ${esc(c.al)}` : ''}</p></div>
  <div class="row"><button class="go" data-a="setup" data-id="${esc(id)}">Start a round</button><button data-a="past" data-id="${esc(id)}">Add a past round</button><button data-a="wish" data-id="${esc(id)}" aria-pressed="${!!doc.fav}">${doc.fav ? 'On your want-to-play list' : 'Want to play'}</button></div>
  ${facts.length ? `<div class="facts num">${facts.map(f => `<div><b>${esc(f[0])}</b><span class="sm dim">${esc(f[1])}</span></div>`).join('')}</div>` : ''}
  ${c.fl & 1 ? '<p class="note">This club comes from a business directory and is not on the map yet, so check that it is still open.</p>' : ''}${c.fl & 16 ? `<p class="note">The map shows a course here but gives no name, so this one is named after the locality.</p>` : ''}
  <div class="duo"><div class="f"><h2>Scorecards</h2><div id="cards" class="dim">Loading…</div></div>
  <div class="f"><h2>Your rounds here</h2>${mine.length ? `<ul class="list">${mine.map(rrow).join('')}</ul>` : '<p class="dim">None yet.</p>'}</div></div>
  <div class="row sm">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">Club website</a>` : ''}${c.ph ? `<a href="tel:${esc(c.ph.split(/[;,/]/)[0].replace(/[^+\d]/g, ''))}">${esc(c.ph.split(/[;]/)[0])}</a>` : ''}${c.lat != null ? `<a href="https://www.google.com/maps/search/?api=1&query=${+c.lat},${+c.lon}" target="_blank" rel="noopener">Directions</a>` : ''}${c.lat != null && !Photos.source(c.st) ? `<a href="https://www.google.com/maps/@?api=1&map_action=map&center=${+c.lat},${+c.lon}&zoom=17&basemap=satellite" target="_blank" rel="noopener">Satellite view in Google Maps</a>` : ''}${c.fl & 32 ? `<button class="bad" data-a="delcourse" data-id="${esc(id)}">Remove this course</button>` : ''}</div></div>`;
  const cards = await cardsFor(id), box_ = $('#cards'); if (route()[1] !== id || !box_) return;
  box_.className = 'f'; box_.innerHTML = cards.map(k => `<div class="row nw"><div class="grow"><b>${esc(k.name)}</b><br><span class="sm dim">${k.par.length} holes, par ${Golf.sum(k.par)}${k.sr && k.slope ? `, rating ${esc(k.sr)} / slope ${esc(k.slope)}` : ', no rating yet'}${k.guess ? '. Starting guess: check it against the club card' : k.map ? `. From OpenStreetMap${k.est ? `, ${k.est === k.par.length ? 'pars' : `${k.est} pars`} estimated from hole length` : ''}${k.noi ? `${k.est ? ' and' : ','} index is a guess` : ''}` : ''}</span></div><button data-a="card" data-id="${esc(id)}" data-k="${esc(k.id)}">Edit</button></div>`).join('') + `<div><button data-a="card" data-id="${esc(id)}" data-k="">Add another card</button></div>`;
  cView?.end(); cView = null; const cv = $('#cmap'), g = await land(id);
  if (!cv?.isConnected) return; const L = g && layer(id, g); if (!g || (g.bare && !L)) { cv.closest('.map').hidden = true; return; }
  const by = () => { const b = $('#cph'); if (!b) return; const on = L && !L.dead; b.hidden = !on || g.bare; b.textContent = photo ? 'Drawn' : 'Photo'; b.style.fontSize = '13px'; $('#cby').textContent = on && photo ? L.src.by : '© OpenStreetMap contributors'; if (g.bare && !on) cv.closest('.map').hidden = true; };
  cView = new View(cv, { max: 14, draw(x, v) { ground(x, v, g, L); by(); const k = cards.find(k => k.g?.some(Boolean)); (k?.g || []).forEach((p, i) => { if (p) { const [a, b] = v.at(p[0], -p[1]); tag(x, String(i + 1), a, b); } }); scaleBar(x, v); } }); cView.fit(g.bare ? [-650, -650, 650, 650] : flip(g.box), 22); by();
}

/* ---------- rounds ---------- */
function rrow(r) {
  const t = Golf.tally(r, r.players[0]), n = Golf.complete(r);
  return `<li><a href="#${r.done ? 'round-' + esc(r.id) : 'play'}"><span class="grow"><b>${esc(r.course.name)}</b><span class="sm dim">${nice(r.date)} · ${r.idx.length} holes${n ? '' : `, ${t.thru} scored`}${t.pts != null && r.players[0].dh != null ? ` · ${t.pts} points` : ''}</span></span><span class="big num">${t.gross || '–'}<br><span class="sm dim" style="font-weight:600">${t.thru ? sg(t.to) : ''}</span></span></a></li>`;
}
function roundsView() {
  const a = done(), l = live(), y = {}; a.forEach(r => (y[r.date.slice(0, 4)] ||= []).push(r));
  $('#v-rounds').innerHTML = `<div class="pad"><div class="row"><h1 class="grow">Your rounds</h1><button class="go" data-a="past" data-id="">Add a past round</button></div>
  ${l.length ? `<div class="f"><h2>In progress</h2><ul class="list">${l.map(r => rrow(r).replace('href="#play"', `href="#play" data-a="resume" data-id="${esc(r.id)}"`)).join('')}</ul></div>` : ''}
  ${a.length ? Object.keys(y).sort().reverse().map(k => `<div class="f"><h2>${k} <span class="dim" style="font-weight:400">${y[k].length} ${y[k].length === 1 ? 'round' : 'rounds'}</span></h2><ul class="list">${y[k].map(rrow).join('')}</ul></div>`).join('') : l.length ? '' : '<div class="empty"><p>Finished rounds land here, newest first. Already have scores in another app? Add each one with its date and total, and it counts towards your handicap estimate and your map.</p><a class="btn" href="#courses">Find a course</a></div>'}</div>`;
}
const mark = (g, p) => { if (!g) return '<span class="dim">–</span>'; if (g < 0) return '<span class="s dim">P</span>'; const d = g - p; return `<span class="s ${d <= -2 ? 'u2' : d === -1 ? 'u1' : d === 1 ? 'o1' : d > 1 ? 'o2' : ''}">${g}</span>`; };
function table(r) {
  const par = Golf.parOf(r), P = r.players, sh = P.map(p => Golf.shotsFor(r, p.dh)), putts = P[0].p?.some(v => v != null), solo = P.length === 1, h = P[0].dh != null;
  const line = (a, b, n) => { const s = f => { let t = 0; for (let k = a; k < b; k++) t += f(k) || 0; return t; }; return `<tr class="t"><td>${n}</td><td>${s(k => par[k])}</td><td></td>${P.map((p, i) => `<td>${s(k => p.s[k] < 0 ? par[k] + 2 + sh[i][k] : p.s[k]) || '–'}</td>`).join('')}${solo && h ? `<td>${s(k => Golf.points(P[0].s[k], par[k], sh[0][k]))}</td>` : ''}${putts ? `<td>${s(k => P[0].p?.[k])}</td>` : ''}</tr>`; };
  const n = r.idx.length, rows = r.idx.map((_, k) => `<tr><td>${label(r, k)}</td><td>${par[k]}</td><td class="dim">${r.card.si[r.idx[k]] || ''}</td>${P.map(p => `<td>${mark(p.s[k], par[k])}</td>`).join('')}${solo && h ? `<td>${P[0].s[k] ? Golf.points(P[0].s[k], par[k], sh[0][k]) : ''}</td>` : ''}${putts ? `<td>${P[0].p?.[k] ?? ''}</td>` : ''}</tr>` + (n === 18 && k === 8 ? line(0, 9, 'Out') : n === 18 && k === 17 ? line(9, 18, 'In') : ''));
  return `<div class="scroll"><table class="score"><thead><tr><th>Hole</th><th>Par</th><th>Index</th>${P.map((p, i) => `<th>${esc(i ? p.name : solo ? 'Score' : p.name || 'You')}</th>`).join('')}${solo && h ? '<th>Points</th>' : ''}${putts ? '<th>Putts</th>' : ''}</tr></thead><tbody>${rows.join('')}${line(0, n, 'Total')}</tbody></table></div>`;
}
const label = (r, k) => r.card.par.length === 9 && r.idx.length === 18 ? k + 1 : r.idx[k] + 1;
// Games are worked out in the order the group shares, which on a live round is not the order on this phone
const names = r => { const v = Live.view(r); return i => esc(v.players[i] === r.players[0] ? r.players[0].name || 'You' : v.players[i].name || 'Player ' + (i + 1)); };
const chosen = r => r.games || ['skins', ...(r.players.length === 2 ? ['match'] : [])];
function gamesHtml(r) {
  if (r.players.length < 2 || r.total || r.team) return ''; const v = { ...Live.view(r), games: chosen(r) }, nm = names(r), pts = v.players.map(p => Golf.tally(r, p).pts), top = Math.max(...pts), g = Formats.play(v, nm), row = (n, a) => { const m = Math.max(...a); return `<tr><td>${n}</td>${a.map(p => `<td>${m > 0 && p === m ? `<b>${Golf.r1(p)}</b>` : Golf.r1(p)}</td>`).join('')}</tr>`; };
  return `<div class="f"><h2>Games</h2><table><thead><tr><th>${r.gross ? 'Without handicaps' : 'Net of handicap'}</th>${v.players.map((_, i) => `<th>${nm(i)}</th>`).join('')}</tr></thead><tbody>${row('Stableford', pts)}${g.filter(x => x.pts).map(x => row(x.n, x.pts)).join('')}</tbody></table>${g.filter(x => x.lines.length).map(x => `<p><b>${x.n}:</b> ${x.lines.join('. ')}</p>`).join('')}</div>`;
}
// Wolf and Dots need a decision on each hole
function gamePick(r) {
  if (r.players.length < 2 || r.team) return ''; const g = chosen(r), v = Live.view(r), nm = names(r), n = v.players.length; let h = '';
  if (g.includes('wolf') && Formats.fits('wolf', n)) { const w = Formats.wolfOf(v, H), c = r.wolf?.[H]; h += `<div class="f"><span>Wolf on this hole: ${nm(w)}</span><div class="pick lies" role="group" aria-label="Wolf’s choice">${n > 3 ? v.players.map((_, i) => i === w ? '' : `<button data-a="wolf" data-v="${i}" aria-pressed="${c === i}">With ${nm(i)}</button>`).join('') : ''}<button data-a="wolf" data-v="-1" aria-pressed="${c === -1}">Alone</button><button data-a="wolf" data-v="-2" aria-pressed="${c === -2}">Alone, called early</button></div></div>`; }
  if (g.includes('dots') && Formats.fits('dots', n)) { const par = Golf.parOf(r)[H], on = (i, d) => (r.dots?.[H] || []).some(x => x[0] === i && x[1] === d); h += `<div class="f"><span>Dots. Birdies count by themselves</span>${Formats.DOTS.filter(([d]) => d === 'ctp' ? par === 3 : d === 'long' ? par > 3 : true).map(([d, t]) => `<div class="ln dt"><span class="sm">${t}</span><div class="seg">${v.players.map((_, i) => `<button data-a="dot" data-v="${i}" data-d="${d}" aria-pressed="${on(i, d)}">${nm(i)}</button>`).join('')}</div></div>`).join('')}</div>`; }
  return h;
}
// What you have done on this hole before, and anything you wrote down about it
function holeInfo(r) {
  const ci = r.idx[H], id = r.course.id, a = r.team ? [] : done().filter(x => x.id !== r.id && x.course.id === id && !x.total && !x.team && x.card.par.length === r.card.par.length).flatMap(x => x.idx.map((c, k) => c === ci ? x.players[0].s[k] : 0)).filter(v => v > 0), n = saved(id).hn?.[ci] || '';
  return `<div class="f">${a.length ? `<p class="sm dim">You’ve played this hole ${a.length} ${a.length === 1 ? 'time' : 'times'}: average ${(Golf.sum(a) / a.length).toFixed(1)}, best ${Math.min(...a)}.</p>` : ''}<label for="hn">Your note for this hole<input id="hn" value="${esc(n)}" maxlength="200" placeholder="Aim left of the bunker, green slopes back…"></label></div>`;
}
function round(id) {
  const r = S.docs['r_' + id], el = $('#v-round'); if (!r) { el.innerHTML = '<div class="pad"><h1>That round is no longer saved</h1><a href="#rounds">Back to your rounds</a></div>'; return; }
  const p = r.players[0], t = Golf.tally(r, p), h = Golf.handicap(done(), profile().sex), d = h.per[r.id], o = Golf.stats([r]);
  const k = [[t.gross, 'gross'], [sg(t.to), 'to par ' + t.par], p.dh != null && t.pts != null && [t.pts, 'Stableford points off ' + p.dh], d != null && [d.toFixed(1), `${Golf.isNine(r) ? 'nine-hole ' : ''}differential${h.used.includes(r.id) ? ', counts in your handicap' : ''}`], o.putts[1] && [o.putts[0], 'putts'], o.gir[1] && [`${o.gir[0]}/${o.gir[1]}`, 'greens in regulation'], o.fw[0] && [`${o.fw[2]}/${o.fw[0]}`, 'fairways hit'], o.pen && [o.pen, 'penalties']].filter(Boolean);
  el.innerHTML = `<div class="pad"><div class="f"><h1>${esc(r.course.name)}</h1><p class="dim">${nice(r.date)} · ${esc(r.card.name)}${r.card.sr && r.card.slope ? `, rating ${esc(r.card.sr)} / slope ${esc(r.card.slope)}` : ''}</p></div>
  <div class="kp num">${k.map(x => `<div><b>${x[0]}</b>${x[1]}</div>`).join('')}</div>
  ${r.team ? `<p class="note">${esc(Formats.TEAM[r.team]?.n || 'Team round')}, played as ${esc(p.name)}. Team scores don’t count towards your handicap estimate or statistics.</p>` : ''}${social?.roundBar(r) || ''}
  ${Golf.complete(r) || r.team ? '' : `<p class="note">${t.thru} of ${r.idx.length} holes have scores, so this round does not count towards your handicap estimate.</p>`}
  ${r.total ? '' : table(r)}${gamesHtml(r)}${sgHtml([r], true)}${keyShots(r)}
  <label for="notes">Notes<textarea id="notes" rows="3" data-id="${esc(id)}" placeholder="Wind, new driver, that putt on 7…">${esc(r.notes)}</textarea></label>
  <div class="row"><button data-a="edit" data-id="${esc(id)}">${r.total ? 'Edit this round' : 'Edit scores'}</button><button data-a="copy" data-id="${esc(id)}">Copy summary</button><a class="btn" href="#course-${esc(r.course.id)}">Course page</a><button class="bad" data-a="del" data-id="${esc(id)}">Delete round</button></div></div>`;
}

/* ---------- playing ---------- */
let cur = null, H = 0, gpsWatch = null, pm = GPS ? 'shot' : 'score';
try { pm = localStorage.getItem('golf-pm') || pm; } catch {}
// The shot being planned: ball, target, lie, club. Starts fresh on every hole and after every logged shot
let more = false; const pref = (k, v) => { try { localStorage.setItem(k, v ? 'on' : 'off'); } catch {} }, had = k => { try { return localStorage.getItem(k) !== 'off'; } catch { return true; } };
let K = {}, arcs = had('golf-arcs'), photo = had('golf-photo'); const fresh = (keep = {}) => K = { stand: null, target: null, tap: 'ball', lie: null, club: null, man: null, pn: false, adj: 0, manual: false, ...keep };
const R = () => cur && S.docs['r_' + cur];
function play() {
  const el = $('#v-play'); let r = R(); if (!r) { r = live()[0]; cur = r?.id || null; H = r ? Math.min(Math.max(0, r.idx.findIndex((_, k) => !r.players[0].s[k])), r.idx.length - 1) : 0; }
  if (!r) {
    el.classList.remove('full'); hView?.end(); hView = null; const seen = [...new Map(done().map(x => [x.course.id, x.course])).keys()].map(i => byId[i]).filter(Boolean).slice(0, 5), w = [...wish].map(i => byId[i]).filter(c => c && !seen.includes(c)).slice(0, 5);
    el.innerHTML = `<div class="pad"><div class="empty"><h1>Where are you playing?</h1><p>Pick a course, choose Start a round, and score each hole as you go. Scores save after every tap.</p><div class="row"><a class="btn go" href="#courses">Find a course</a><button data-a="joinform">Join a round</button></div></div>${me.near.length ? `<div class="f"><h2>Near you</h2><ul class="list">${me.near.slice(0, 3).map(n => row(n.c, true)).join('')}</ul></div>` : ''}${seen.length ? `<div class="f"><h2>Played before</h2><ul class="list">${seen.map(c => row(c)).join('')}</ul></div>` : ''}${w.length ? `<div class="f"><h2>Want to play</h2><ul class="list">${w.map(c => row(c)).join('')}</ul></div>` : ''}</div>`; return;
  }
  const par = Golf.parOf(r), p = r.players[0], pr = par[H], ci = r.idx[H], g = p.s[H], n = r.idx.length, t = Golf.tally(r, p), sh = Golf.shotsFor(r, p.dh)[H];
  const lo = Math.max(1, pr - 2), nm = d => ({ '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double', 3: 'Triple' }[d] || '+' + d), opts = Array.from({ length: 6 }, (_, i) => lo + i), big = g > lo + 5;
  const m = r.card.m?.[ci], oldMap = $('#hmapbox'), logged = SG.usable(p.sh?.[H], g), F0 = Fill.get(r) || {}, sug = (k, v, now) => now == null && F0[k] === v ? ' data-s aria-description="Filled in for you"' : ''; Fill.shown = JSON.stringify(Fill.get(r));
  const full = pm === 'shot' && mapped(r.course.id); el.classList.toggle('full', full);
  el.innerHTML = `<div class="mini"><b class="num">${label(r, H)}</b><span>Par ${pr}${m ? `, ${m} m` : ''}<br>Index ${r.card.si[ci]}${sh > 0 ? `, ${sh} ${sh === 1 ? 'shot' : 'shots'}` : ''}</span><div class="seg" role="group" aria-label="View"><button data-a="pm" data-v="score" aria-pressed="false">Score</button><button data-a="pm" data-v="shot" aria-pressed="true">Map</button></div></div>
  <div class="holes" role="group" aria-label="Holes">${r.idx.map((_, k) => `<button data-a="hole" data-v="${k}" ${k === H ? 'aria-current="true"' : ''} aria-label="Hole ${label(r, k)}${p.s[k] ? ', scored ' + (p.s[k] < 0 ? 'pick up' : p.s[k]) : ''}">${label(r, k)}<b>${p.s[k] < 0 ? 'P' : p.s[k] ? p.s[k] + (p.q?.[k] ? '?' : '') : '·'}</b></button>`).join('')}</div>
  <div class="pad" style="padding-bottom:24px;gap:16px"><div class="sign ${pm}"><b class="num">${label(r, H)}</b><div class="f"><div class="row"><button data-a="par" aria-label="Par ${pr}, tap to change">Par ${pr}</button><button data-a="si" aria-label="Stroke index ${r.card.si[ci]}, tap to change">Index ${r.card.si[ci]}</button></div><p class="sm dim">${esc(r.course.name)}${m ? ` · ${m} m` : ''}${sh ? ` · ${sh > 0 ? `you get ${sh} ${sh === 1 ? 'shot' : 'shots'}` : `you give ${-sh}`}` : ''}</p></div></div>
   <div class="seg pmode" role="group" aria-label="View"><button data-a="pm" data-v="score" aria-pressed="${pm === 'score'}">Score</button><button data-a="pm" data-v="shot" aria-pressed="${pm === 'shot'}">Map</button></div>
   <div class="duo" data-m="${pm}"><div class="f scorecol" style="gap:16px">
   ${F0.s ? `<p class="note">${F0.felt ? 'Filled in from the shots your watch felt.' : F0.p > .5 ? 'Filled in from where you walked.' : 'A best guess from where you walked.'} Fix anything that’s wrong, then tap ${H < n - 1 ? 'Next hole' : 'Finish'}.</p>` : p.q?.[H] ? '<div class="note row nw"><span class="grow">Filled in as you walked on. Fix anything that’s wrong.</span><button data-a="ok">Looks right</button></div>' : ''}
   <div class="pick num" role="group" aria-label="Your score">${opts.map(v => `<button data-a="score" data-v="${v}" aria-pressed="${g === v}"${sug('s', v, g)}><b>${v}</b>${nm(v - pr)}</button>`).join('')}<button data-a="score" data-v="${big ? g + 1 : lo + 6}" aria-pressed="${big}"${g == null && F0.s > lo + 5 ? ' data-s' : ''}><b>${big ? g : g == null && F0.s > lo + 5 ? F0.s : lo + 6 + '+'}</b>${big ? 'tap for +1' : 'More'}</button><button data-a="score" data-v="-1" aria-pressed="${g === -1}"><b>P</b>Pick up</button></div>
   <div class="f ln"><span>Putts</span><div class="seg" role="group" aria-label="Putts">${[0, 1, 2, 3, 4].map(v => `<button data-a="putts" data-v="${v}" aria-pressed="${p.p?.[H] === v}"${sug('u', v, p.p?.[H])}>${v === 4 ? '4+' : v}</button>`).join('')}</div></div>
   ${logged ? `<p class="note">Filled in from your ${p.sh[H].length} logged shots.</p>` : `<div class="f ln"><span>First putt, metres</span><div class="seg" role="group" aria-label="First putt in metres">${[1, 2, 4, 6, 9, 15].map(v => `<button data-a="fp" data-v="${v}" aria-pressed="${p.fp?.[H] === v}"${sug('fp', v, p.fp?.[H])}>${v}</button>`).join('')}</div></div>`}
   ${pr > 3 ? `<div class="f ln"><span>Tee shot</span><div class="seg" role="group" aria-label="Tee shot">${[[1, 'Left'], [2, 'Fairway'], [3, 'Right']].map(([v, l]) => `<button data-a="fw" data-v="${v}" aria-pressed="${p.f?.[H] === v}"${sug('f', v, p.f?.[H])}>${l}</button>`).join('')}</div></div>` : ''}
   <div class="two"><div class="f"><span>Bunker</span><button data-a="bunk" class="segb" aria-pressed="${!!p.b?.[H]}"${sug('b', 1, p.b?.[H])}>${p.b?.[H] || p.b?.[H] == null && F0.b ? 'In a bunker' : 'None'}</button></div><div class="f"><span>Penalty shots</span><div class="step"><button data-a="pen" data-v="-1" aria-label="Fewer penalties">−</button><b class="num">${p.x?.[H] || 0}</b><button data-a="pen" data-v="1" aria-label="More penalties">+</button></div></div></div>
   ${r.players.slice(1).map((q, i) => { const s = q.s[H]; return `<div class="row nw"><span class="grow"><b>${esc(q.name)}</b><br><span class="sm dim num">${tline(r, q)}</span></span><div class="step"><button data-a="mate" data-i="${i + 1}" data-v="-1" aria-label="Lower ${esc(q.name)}’s score">−</button><b class="num">${s < 0 ? 'P' : s || '–'}</b><button data-a="mate" data-i="${i + 1}" data-v="1" aria-label="Raise ${esc(q.name)}’s score">+</button></div></div>`; }).join('')}${gamePick(r)}${trackBar(r)}${holeInfo(r)}
  </div><div class="cadcol"><div id="hmapslot"></div><div id="cad"></div></div></div>
  <details><summary style="cursor:pointer;font-weight:600;min-height:44px;align-content:center">Full scorecard</summary>${table(r)}${gamesHtml(r)}</details>
  ${social?.playBar(r) || ''}
  <div class="row"><button data-a="finish">Finish and save round</button><button class="bad" data-a="del" data-id="${esc(r.id)}">Discard round</button></div></div>
  <div class="tot num"><div><b>${t.gross || 0}</b>gross</div><div><b>${sg(t.to)}</b>to par</div>${p.dh != null ? `<div><b>${t.pts}</b>points</div>` : ''}<span class="grow"></span><button data-a="hole" data-v="${H - 1}" aria-label="Previous hole" ${H ? '' : 'disabled'}>‹</button>${H < n - 1 ? `<button class="go" data-a="hole" data-v="${H + 1}" data-take>Next hole</button>` : '<button class="go" data-a="finish">Finish</button>'}</div>`;
  if (Track.on || Track.sw.length) Track.look(r);
  if (oldMap && oldMap.dataset.k === r.id + ':' + H) { $('#hmapslot').replaceWith(oldMap); hView?.draw(); cad(); } else holeMap(r);
}
const tline = (r, q) => { const t = Golf.tally(r, q); return t.thru ? `${t.gross} (${sg(t.to)})${q.dh != null ? `, ${t.pts} points` : ''}` : q.dh != null ? 'Daily Handicap ' + q.dh : 'Not started'; };
const along = (line, from, m) => { // the point m metres on from the ball, following the hole
  let best = 0, bd = 1e9; line.forEach((p, i) => { if (i && D(from, line[i]) + D(line[i], line.at(-1)) < bd) { bd = D(from, line[i]) + D(line[i], line.at(-1)); best = i; } });
  const ps = [from, ...line.slice(Math.max(1, best))]; for (let i = 1; i < ps.length; i++) { const s = D(ps[i - 1], ps[i]); if (m <= s || i === ps.length - 1) { const t = Math.min(1, m / (s || 1)); return [ps[i - 1][0] + (ps[i][0] - ps[i - 1][0]) * t, ps[i - 1][1] + (ps[i][1] - ps[i - 1][1]) * t]; } m -= s; }
};
// Bunkers and water that matter from here: near the line you are playing, with the metres to reach and to clear each one
function hazards(g, ball, green, via) {
  const path = via ? [ball, via, green] : [ball, green], full = D(ball, green), o = [];
  for (const l of 'bw') for (const p of g[l]) {
    const ds = p.map(q => D(ball, q)), near = Math.min(...ds), far = Math.max(...ds); if (near < 25 || near > full + 12) continue;
    const off = Math.min(...p.concat([centre(p)]).map(q => Math.min(...path.slice(1).map((e, i) => Caddie.toPoly(q, [path[i], e]))))); if (off > (l === 'w' ? 30 : 26)) continue;
    o.push({ l, near: Math.round(near), far: Math.round(Math.min(far, 999)), at: p[ds.indexOf(far)], mid: centre(p), off });
  }
  return o.sort((a, b) => a.off - b.off).slice(0, 7);
}
const pill = (g, t, x, y, bg, fg, s = 13) => { g.font = `800 ${s}px Overpass,sans-serif`; const w = g.measureText(t).width + s * .9, h = s * 1.55; g.fillStyle = bg; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, h / 2); g.fill(); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + 1); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; return [x - w / 2, y - h / 2, x + w / 2, y + h / 2]; };
const phone = () => matchMedia('(max-width:759px)').matches;
// Turn the hole so the green is at the top, leaving room for the numbers on the left and the buttons on the right
function frame() {
  if (!hView) return; const t = K.green, b = K.stand || K.tee, f = p => [p[0], -p[1]];
  if (!t) { // choosing a green: the ones closest to you, or all of them
    const m = K.g.mid, q = b ? [...around(b, 200), ...[...m].sort((u, v) => D(b, u) - D(b, v)).slice(0, 4)] : m.length ? m.flatMap(c => around(c, 40)) : around([0, 0], 600);
    hView.look(q.map(f), 0, [24, 24, 64, 24]); return;
  }
  const from = K.tee || b, a = from && D(from, t.c) > 15 ? -Math.PI / 2 - Math.atan2(-(t.c[1] - from[1]), t.c[0] - from[0]) : 0;
  if (K.zg) return hView.look([...t.p, ...around(t.c, 14)].map(f), a, [40, 70, 50, 70]);
  if (!b) return hView.look(around(t.c, 330).map(f), 0, [20, 20, 20, 20]);
  // Early in the hole show all of it. After that, only what is left to play
  const s = K.stand && K.tee && D(K.stand, t.c) < D(K.tee, t.c) * .72 ? [K.stand] : [b, ...(K.line || []), ...(K.stand ? [K.stand] : [])];
  hView.look([...s, ...t.p].map(f), a, [46, 62, 44, 62]); K.near = b;
}
function setTee(w) { const rr = R(), ci = rr.idx[H]; rr.card.t ||= []; rr.card.t[ci] = w.map(Math.round); for (let j = 0; j < rr.card.t.length; j++) rr.card.t[j] ??= null; saveRound(rr); linkCard(rr); K.tee = rr.card.t[ci]; }
const ICON = { point: '<circle cx="12" cy="12" r="9"/><path d="M15.500 8.500l-2 5-5 2 2-5z"/>', gzoom: '<circle cx="12" cy="13" r="7"/><path d="M12 13V4l5 2-5 2"/>', arcs: '<path d="M4 9c5-4 11-4 16 0M6 14c4-3 8-3 12 0M9 19c2-1.500 4-1.500 6 0"/>', photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/>', ball: '<circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>' };
async function holeMap(r) {
  hView?.end(); hView = null; fresh(); const key = r.id + ':' + H, ci = r.idx[H], id = r.course.id; K.key = key; cad();
  const g = await land(id), slot = $('#hmapslot'); if (!slot || K.key !== key || R()?.id !== r.id) return;
  const L = g && layer(id, g), none = !g || (!g.g.length && !g.k.length && (!L || L.dead)); if (none) { if (mapped(id)) { noMap.add(id); return play(); } return cad(); }
  if (!mapped(id)) { noMap.delete(id); if (mapped(id) && pm === 'shot') return play(); }
  const mk = mapCard(g, r); if (!r.card.g?.[ci] && mk?.g[ci]) setGreen(r, ci, mk.g[ci]);
  r0 = r; Air.load(id, g);
  K.g = g; K.lay = L; K.line = mapLine(g, r, ci); K.green = greenOf(g, r, ci); K.tee = K.line?.[0].map(Math.round) || r.card.t?.[ci] || null; K.stand = !(r.players[0].sh?.[H] || []).length && K.tee || null;
  K.tap = !K.green ? 'green' : K.stand ? 'target' : 'ball';
  const b = document.createElement('div'); b.id = 'hmapbox'; b.dataset.k = key; b.className = 'frame';
  b.innerHTML = '<div class="map holemap"><canvas aria-label="Hole map. Tap to aim, or to place your ball or the green."></canvas><div class="yds num" id="yds"></div><div class="tools" id="tools"></div><p class="hint" id="hint" role="status"></p><p class="by" id="hby"></p></div>'; slot.replaceWith(b);
  const dot = (x, q, c, n) => { x.fillStyle = c; x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.arc(...q, n, 0, 7); x.fill(); x.stroke(); };
  hView = new View($('canvas', b), {
    max: 40, fixed: true, draw(x, v) {
      const wasLit = K.lit; ground(x, v, g, L); K.lit = lit(L); if (L?.dead && g.bare && !g.k.length) { noMap.add(id); return setTimeout(play); } if (wasLit !== undefined && wasLit !== K.lit) setTimeout(cad);
      const t = K.green, at = p => v.at(p[0], -p[1]), sh = (R()?.players[0].sh?.[H] || []).filter(q => q.x != null).map(q => [q.x, q.y]), used = [];
      const path = (ps, c, w, d = []) => { x.setLineDash(d); x.strokeStyle = c; x.lineWidth = w; x.lineJoin = 'round'; x.beginPath(); ps.forEach((p, i) => i ? x.lineTo(...at(p)) : x.moveTo(...at(p))); x.stroke(); x.setLineDash([]); };
      if (t?.p.length > 2) { path([...t.p, t.p[0]], '#fff', K.lit ? 2 : 1.5); }
      if (K.tap === 'green') for (const m of g.mid) { x.strokeStyle = '#fff'; x.lineWidth = 2.5; x.beginPath(); x.arc(...at(m), Math.max(12, 17 * v.k), 0, 7); x.stroke(); }
      if (sh.length) { path(K.stand ? sh.concat([K.stand]) : sh, '#ffffffcc', 2, [3, 5]); sh.forEach(q => dot(x, at(q), '#0e2a30', 5)); }
      const aim = K.target || K.aim, s = K.stand;
      if (s && t) {
        const [sx, sy] = at(s), [tx, ty] = at(aim || t.c), full = D(s, t.c), a0 = Math.atan2(ty - sy, tx - sx);
        if (arcs && !K.zg && full > 60) for (let m = 50; m < full + 20 && m <= 350; m += 50) {
          const q = m * v.k, w = Math.min(.62, 62 / m); x.lineWidth = 3.5; x.strokeStyle = '#0e2a3066'; x.beginPath(); x.arc(sx, sy, q, a0 - w, a0 + w); x.stroke(); x.lineWidth = 1.5; x.strokeStyle = '#ffffffd9'; x.stroke();
          const lx = sx + q * Math.cos(a0 + w), ly = sy + q * Math.sin(a0 + w); x.font = '600 13px Overpass,sans-serif'; x.lineWidth = 3.5; x.strokeStyle = '#0e2a30b3'; x.strokeText(m, lx + 4, ly + 5); x.fillStyle = '#fff'; x.fillText(m, lx + 4, ly + 5);
        }
        path(aim ? [s, aim, t.c] : [s, t.c], '#0e2a3080', 5); path(aim ? [s, aim, t.c] : [s, t.c], '#fff', 2.5);
        const free = r => !used.some(u => u[0] < r[2] && u[2] > r[0] && u[1] < r[3] && u[3] > r[1]);
        if (aim) {
          const [ax, ay] = at(aim), [gx, gy] = at(t.c); x.lineWidth = 6; x.strokeStyle = '#0e2a3080'; x.beginPath(); x.arc(ax, ay, 17, 0, 7); x.stroke(); x.lineWidth = 3; x.strokeStyle = '#ffd60a'; x.stroke(); x.fillStyle = '#ffd60a'; x.beginPath(); x.arc(ax, ay, 3, 0, 7); x.fill();
          const lb = (a, b, m) => { const n = Math.hypot(b[0] - a[0], b[1] - a[1]); if (n > 54) used.push(pill(x, m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, '#ffd60a', '#0e2a30', 17)); };
          lb([sx, sy], [ax, ay], Math.round(D(s, aim)) + ''); lb([ax, ay], [gx, gy], Math.round(D(aim, t.c)) + ''); used.push([ax - 20, ay - 20, ax + 20, ay + 20]);
        }
        for (const h of hazards(g, s, t.c, aim)) {
          if (h.near > 290 && !K.zg) continue; // out of reach from here
          const [hx, hy] = at(h.at), r = [hx - 18, hy - 11, hx + 18, hy + 11]; if (hx < 20 || hy < 12 || hx > v.w - 20 || hy > v.h - 26 || (hx < 112 && hy < 172) || (hx > v.w - 80 && hy < 236) || !free(r)) continue; used.push(r); pill(x, h.far + '', hx, hy, h.l === 'w' ? '#0a4f74e6' : '#4a3a16e6', '#fff');
        }
      }
      if (s) dot(x, at(s), '#0a7482', 8); if (t) flagAt(x, ...at(t.c), 12);
    },
    // Pick up the aiming ring, or the ball when it is not following your location
    grab(q, v) {
      const on = (p, r) => p && D(v.at(p[0], -p[1]), q) < r, aim = K.target || K.aim, set = f => { let w8 = 0; return b => { const [x, y] = v.inv(...b); f([Math.round(x), Math.round(-y)]); v.draw(); w8 ||= requestAnimationFrame(() => { w8 = 0; cad(); }); }; };
      if (K.tap === 'green' || !K.green) return null; if (K.stand && on(aim, 30)) return set(w => K.target = w); if (on(K.stand, 24) && !(K.gps && !K.manual)) return set(w => { K.stand = w; K.lie = null; });
      return null;
    },
    tap(q, v) {
      const [x, y] = v.inv(...q), w = [Math.round(x), Math.round(-y)];
      if (K.tap === 'green') {
        const i = nearest(g, w, Math.max(45, 26 / v.k)), pt = i < 0 ? K.lit || g.bare ? w : null : g.mid[i].map(Math.round); if (!pt) return toast('Tap one of the circled greens'); const rr = R(); setGreen(rr, ci, pt);
        K.green = greenOf(g, rr, ci); K.line = mapLine(g, rr, ci); K.tee = K.line?.[0].map(Math.round) || K.tee; if (K.gps && !K.manual) near(K.gps); K.stand ||= K.tee; K.tap = K.stand ? 'target' : 'ball'; if (K.stand) frame();
      } else if (K.tap === 'ball' || !K.stand) {
        K.stand = w; K.manual = true; K.lie = null; K.target = null; K.start = null; K.tap = 'target';
        if (!K.tee && !(R().players[0].sh?.[H] || []).length) { setTee(w); frame(); }
      } else K.target = K.green && (D(w, K.green.c) < 9 || inside(w, K.green.p)) ? null : w;
      cad(); v.draw();
    }
  });
  col.flag || paints(); hView.fit(flip(g.box), 16); frame(); if (GPS) locate(); cad(); Fill.nudge();
  // Keep this course's photos on the phone, so they are there where the signal is not
  if (L && !L.saved && photo && navigator.serviceWorker?.controller && !navigator.connection?.saveData) { L.saved = 1; const m = 60; const q = g.bare ? [-600, -600, 600, 600] : g.box; setTimeout(() => L.save([q[0] - m, q[1] - m, q[2] + m, q[3] + m]).then(ok => { if (!ok) L.saved = 0; }), 3000); }
}
const around = (c, r) => [[c[0] - r, c[1] - r], [c[0] + r, c[1] + r]];
const nearest = (g, w, tol = 90) => { let b = -1, d = tol; g.g.forEach((p, i) => { const v = inside(w, p) ? 0 : D(w, g.mid[i]); if (v < d) { d = v; b = i; } }); return b; };
const greenOf = (g, r, ci) => { const c = r.card.g?.[ci]; if (!c) return null; const i = nearest(g, c, 45); return i < 0 ? { c, p: [c] } : { c: g.mid[i], p: g.g[i] }; };
// The mapped course this card is for: the only one with that many holes, or the one whose greens you have been using
const mapCard = (g, r) => { const same = g.k.filter(k => k.l && k.p.length === r.card.par.length), hit = k => (r.card.g || []).filter((c, j) => c && k.g[j] && D(c, k.g[j]) < 60).length; return same.length < 2 ? same[0] : same.filter(hit).sort((a, b) => hit(b) - hit(a))[0]; };
const mapLine = (g, r, ci) => { const k = mapCard(g, r), l = k?.l[ci], c = r.card.g?.[ci]; return l?.length > 1 && c && D(k.g[ci], c) < 60 ? l : null; };
const setGreen = (rr, ci, pt) => { rr.card.g ||= []; rr.card.g[ci] = pt; for (let j = 0; j < rr.card.g.length; j++) rr.card.g[j] ??= null; saveRound(rr); linkCard(rr); };
// Use a location only when it is somewhere near this hole, so the tee view stays put while you are at home
const near = w => { const t = K.green?.c; if (t && D(w, t) > 900) return false; K.stand = w; return true; };
let stay = '';
function locate() {
  if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch);
  gpsWatch = navigator.geolocation.watchPosition(p => {
    const g = K.g, r = R(); if (!g || !r) return; const { latitude: a, longitude: o } = p.coords, w = [Math.round((o - g.c[1]) * 111320 * Math.cos(g.c[0] * Math.PI / 180)), Math.round((a - g.c[0]) * 110600)];
    if (D(w, [(g.box[0] + g.box[2]) / 2, (g.box[1] + g.box[3]) / 2]) > 6000) return; K.gps = w; Track.add(p, w); Fill.nudge(); if (K.manual) return cad();
    // Walked to the next tee with this hole played: move on, once
    const nx = r.idx[H + 1], nt = nx != null && K.green && (mapCard(g, r)?.l[nx]?.[0] || r.card.t?.[nx]), me0 = r.players[0];
    if (nt && stay !== K.key && D(w, nt) < 28 && D(w, nt) < D(w, K.green.c)) { const was = H, k = K.key, had = me0.s[H], un = Fill.take(r); if (!me0.s[H]) { stay = k; return; } if (!had) { setAt(me0, 'q', H, 1); saveRound(r); } H++; play(); return toast(had ? `On to hole ${label(r, H)}` : `Hole ${label(r, was)} filled in: ${me0.s[was]}, ${me0.p[was]} ${me0.p[was] === 1 ? 'putt' : 'putts'}`, () => { stay = k; H = was; un?.(); play(); }); }
    const first = !K.stand || !K.near || D(K.near, w) > 60; if (!near(w)) return cad(); if (K.tap === 'ball') K.tap = 'target'; if (first) frame(); cad();
  }, () => {}, { enableHighAccuracy: true, maximumAge: 3000 });
}
const LIE = [['tee', 'Tee'], ['fairway', 'Fairway'], ['rough', 'Rough'], ['sand', 'Bunker'], ['recovery', 'Trees'], ['green', 'Green']], lieName = l => LIE.find(x => x[0] === l)?.[1].toLowerCase() || l;
const bag = () => S.docs.bag?.clubs || Caddie.SET.map(([n], i) => ({ id: 'c' + i, n, d: 0 })), clubName = id => bag().find(c => c.id === id)?.n || '';
const lieAt = (g, w) => { const on = l => g[l].some(p => inside(w, p)); return on('g') ? 'green' : on('b') ? 'sand' : on('t') ? 'tee' : on('f') ? 'fairway' : g.f.length ? 'rough' : null; }; // no fairways drawn: can't tell
// Same distance, but a little left or right if the middle of the fairway is sand or water there
function dodge(p, ball, fw) {
  const bad = [...K.g.b, ...K.g.w], ok = q => fw.some(f => inside(q, f)) && !bad.some(b => inside(q, b) || Caddie.toPoly(q, b) < 9);
  for (let i = 0; i < 25; i++) { const a = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * .02, c = Math.cos(a), s = Math.sin(a), x = p[0] - ball[0], y = p[1] - ball[1], q = [ball[0] + x * c - y * s, ball[1] + x * s + y * c]; if (ok(q)) return q; }
  return p;
}
// Everything the shot panel needs, worked out from the ball, the green and the bag
function plan() {
  const r = R(), p = r.players[0], ci = r.idx[H], par = r.card.par[ci], sh = p.sh?.[H] || [], t = K.green, onMap = K.stand && t;
  // Until a shot is logged the ball is on the tee, unless the map says otherwise or it has clearly moved on
  if (K.stand) K.start ||= K.stand; const on = K.stand && K.g ? t && t.p.length < 3 && D(K.stand, t.c) < 12 ? 'green' : lieAt(K.g, K.stand) : null, moved = K.stand && D(K.start, K.stand) > 60;
  const lie = K.lie || (!sh.length && !moved && (!on || ['rough', 'tee'].includes(on)) ? 'tee' : on === 'tee' ? 'fairway' : on || 'fairway'), d = onMap ? D(K.stand, t.c) : K.man ?? (sh.length ? null : r.card.m?.[ci] || null), clubs = r.comp ? [] : bag().filter(c => c.d > 0);
  const o = { r, p, par, sh, t, lie, d, clubs, holed: SG.usable(sh, p.s[H]) };
  o.pl = !r.comp && onMap && lie !== 'green' ? Air.plays(K.stand, K.target || t.c) : null;
  if (onMap && par > 3 && lie !== 'green' && d > 150) { o.fw = Caddie.fairways(K.stand, t.c, K.g.f); o.span = Caddie.span(K.stand, t.c, o.fw); }
  const td = K.target && K.stand ? D(K.stand, K.target) : null; o.td = td;
  if (lie !== 'green' && (td || d)) o.sug = Caddie.suggest({ d: td || d, lie, clubs, adj: K.adj + (o.pl ? o.pl.plays - o.pl.d : 0), ball: K.stand, green: t?.c, fw: o.fw || [], target: !!td });
  const mid = o.sug?.land || (o.span && !o.sug ? Caddie.landing(K.stand, t.c, Math.min((o.span.from + o.span.to) / 2, 230), o.fw) : null);
  K.aim = !td && mid && (!o.sug || o.sug.land) ? dodge(mid.p, K.stand, o.fw || []) : !td && onMap && d > 230 ? along(K.line && !sh.length ? K.line : [K.stand, t.c], K.stand, o.sug?.club.e || 200) : null; o.mid = o.span && Math.round((o.span.from + o.span.to) / 2); return o;
}
const DIRS = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
// Wind, temperature and the lie of the land. Weather by Open-Meteo, for the middle of the course and never for where you are standing
const Air = {
  id: null, w: null, h: null, on: had('golf-air'),
  async load(id, g) {
    if (window.claude || !g || r0.comp) return; const c = byId[id], at = Date.now(); if (this.id !== id) { this.id = id; this.w = this.h = null; this.t = 0; }
    const lat = (c?.lat ?? g.c[0]).toFixed(3), lon = (c?.lon ?? g.c[1]).toFixed(3), get = u => fetch('https://api.open-meteo.com/v1/' + u).then(r => r.ok ? r.json() : Promise.reject());
    if (at - (this.t || 0) > 9e5) { this.t = at; get(`forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=ms`).then(v => { const q = v.current; if (this.id === id && isFinite(q?.wind_speed_10m)) { this.w = { temp: q.temperature_2m, ms: q.wind_speed_10m, from: q.wind_direction_10m, gust: q.wind_gusts_10m }; cad(); } }).catch(() => { this.t = at - 84e4; }); }
    if (!this.h && !g.bare) { const m = 40, box = [g.box[0] - m, g.box[1] - m, g.box[2] + m, g.box[3] + m], q = Tools.grid(box, g.c); try { const s = JSON.parse(localStorage.getItem('golf-h-' + id)); if (s?.length === 100) { this.h = { ...q, h: s }; return; } } catch {} get(`elevation?latitude=${q.pts.map(p => p[0].toFixed(5))}&longitude=${q.pts.map(p => p[1].toFixed(5))}`).then(v => { if (v.elevation?.length !== 100 || !v.elevation.every(isFinite)) return; if (this.id === id) { this.h = { ...q, h: v.elevation }; cad(); } try { localStorage.setItem('golf-h-' + id, JSON.stringify(v.elevation.map(Math.round))); } catch {} }).catch(() => {}); }
  },
  plays(a, b) {
    if (!this.on || (!this.w && !this.h)) return null; const d = Math.round(D(a, b)), w = this.w, br = Tools.bearing(a, b), c = w ? { ...Tools.windOn(br, w.from, w.ms), temp: w.temp } : {}, ha = this.h && Tools.height(this.h, a), hb = this.h && Tools.height(this.h, b); if (ha != null && hb != null) { c.up = Math.round(hb - ha); c.alt = ha; }
    const o = Tools.playsLike(d, c, bag().find(k => /driver/i.test(k.n))?.d || 0); return o && { ...o, d, br };
  },
  say(o) {
    const p = [[o.wind, 'wind'], [o.slope, 'slope'], [o.temp, 'temperature'], [o.alt, 'altitude']].filter(x => x[0]).map(x => `${x[1]} ${sg(x[0])}`), w = this.w;
    return `${p.length ? `Plays like ${o.plays} m: ${p.join(', ')}.` : 'Plays its distance.'}${w ? ` Wind ${Math.round(w.ms * 3.6)} km/h from the ${DIRS[Tools.compass(w.from)]}, ${Math.round(w.temp)}°.${Math.abs(o.drift) > 4 ? ` Pushes the ball about ${Math.abs(o.drift)} m ${o.drift > 0 ? 'right' : 'left'}.` : ''}` : ''}`;
  }
};
let r0 = {}; // the round the map was opened for
const cells = a => `<div class="dist num">${a.map(([v, n]) => `<div><b>${v}</b><span>${n}</span></div>`).join('')}</div>`;
function cad() {
  const el = $('#cad'); if (!R() || !el || (document.activeElement?.id === 'cad-d' && el.contains(document.activeElement))) return;
  const o = plan(), { lie, d, sug, t } = o, map = !!K.g, M = v => Math.round(v), shot = (q, i) => `<li><div class="item" style="min-height:44px;padding:4px 2px"><span class="grow">${i + 1}. ${q.l === 'green' ? `Putt from ${q.d} m` : `${esc(clubName(q.c) || (q.gc ? 'Probably ' + clubName(q.gc).toLowerCase() : 'Shot'))} from the ${lieName(q.l)}, ${q.d} m to go`}${q.pn ? ', penalty' : ''}</span><button data-a="unshot" data-v="${i}" aria-label="Remove shot ${i + 1}">×</button></div></li>`;
  let why = ''; if (sug) {
    const c = sug.club, w = M(sug.want), from = lie === 'fairway' || lie === 'tee' ? '' : ` from the ${lieName(lie)}`;
    why = sug.part ? `About a ${sug.part}% swing. A full one goes ${c.e} m${from} and you need ${w} m.` : sug.land ? `Goes ${c.e} m, to where the fairway is about ${M(sug.land.w)} m wide. That leaves ${sug.left} m.${sug.skip ? ` ${esc(sug.skip.n)} would land where it is tighter.` : ''}` : sug.lay ? `Your longest${from} at ${c.e} m. That leaves about ${sug.left} m.` : `Goes ${c.e} m${from} and you need ${w} m.${sug.alt ? ` The next choice is ${esc(sug.alt.n)}, ${sug.alt.e} m.` : ''}`;
  }
  // Numbers and buttons that sit on the map
  const y = $('#yds'), edge = t?.p.length > 2 && K.stand ? t.p.map(p => D(p, K.stand)) : null;
  if (y) {
    y.hidden = !(t && K.stand); y.innerHTML = y.hidden ? '' : `${edge ? `<span>Back<b>${M(Math.max(...edge))}</b></span>` : ''}<span class="mid">${edge ? 'Middle' : 'To green'}<b>${M(D(K.stand, t.c))}</b></span>${edge ? `<span>Front<b>${M(Math.min(...edge))}</b></span>` : ''}${o.span && o.mid ? `<span class="fw">Mid fairway<b>${o.mid}</b></span>` : ''}${o.pl && !o.td && o.pl.plays !== o.pl.d ? `<span class="fw">Plays like<b>${o.pl.plays}</b></span>` : ''}`;
    const T = (a, n, on, x = '') => `<button data-a="${a}" ${x} aria-pressed="${!!on}"><svg viewBox="0 0 24 24">${ICON[x ? 'ball' : a]}</svg>${n}</button>`;
    $('#tools').innerHTML = `${t ? T('gzoom', K.zg ? 'Hole' : 'Green', K.zg) : ''}${t && K.stand ? T('arcs', 'Arcs', arcs) : ''}${t && K.stand && 'DeviceOrientationEvent' in window && GPS ? T('point', 'Point') : ''}${K.lay && !K.lay.dead && !K.g.bare ? T('photo', photo ? 'Drawn' : 'Photo') : ''}${t && K.stand ? T('tap', 'Ball', K.tap === 'ball', 'data-v="ball"') : ''}${K.manual && K.gps ? T('regps', 'GPS', false, ' ') : ''}<button class="zb" data-a="hzin" aria-label="Zoom in">+</button><button class="zb" data-a="hzout" aria-label="Zoom out">−</button>`;
    const h = K.tap === 'green' ? K.g.g.length ? `Tap the green for hole ${label(o.r, H)}` : `Drag to hole ${label(o.r, H)} and tap its green` : !K.stand && !t ? '' : K.tap === 'ball' || !K.stand ? (K.stand || o.sh.length ? 'Tap where your ball is' : 'Now tap the tee you’re playing from') : ''; $('#hint').textContent = h; $('#hint').hidden = !h; $('#hby').textContent = lit(K.lay) ? K.lay.src.by : '© OpenStreetMap contributors';
  }
  const full = map && mapped(o.r.course.id), open = !full || !phone() || more || lie === 'green', from = LIE.find(l => l[0] === lie)[1];
  const say = o.holed ? '<b>Hole finished</b><p>Your score is filled in. Go to the next hole when you’re ready.</p>' : map && !t ? '<b>Find the green</b><p>Tap it on the map. The app remembers it for next time.</p>' : lie === 'green' ? '<b>Putting</b><p>Tap the length of each putt you hit.</p>' : sug ? `<b>${esc(sug.club.n)}</b><p>${why}</p>` : o.r.comp && t ? `<b>${d ? M(d) + ' m' : 'To the green'}</b><p>Competition round: distances only.</p>` : !o.clubs.length && (d || !map) ? '<b>Which club?</b><p><a href="#bag">Add your club distances</a> and the app will suggest one for every shot.</p>' : map ? `<b>Place your ball</b><p>Tap the map to see distances${o.clubs.length ? ' and a club' : ''}.</p>` : '<b>How far?</b><p>Enter the distance to the hole below.</p>';
  const fw = !o.td && o.span ? o.span.from ? `Fairway from ${o.span.from} to ${o.span.to} m, middle at ${o.mid} m.` : `This fairway ends in ${o.span.to} m.` : '';
  el.innerHTML = `<div class="now"><div class="say">${say}${o.td && lie !== 'green' ? `<button class="lnk" data-a="notarget">Clear target</button>` : ''}</div>${o.holed ? '' : `<div class="act">${lie === 'green' ? '' : `<button class="go" data-a="log" ${d ? '' : 'disabled'}>Log shot</button>`}${o.sh.length ? `<button class="${lie === 'green' ? 'go' : ''}" data-a="holed">Holed out</button>` : ''}${full && lie !== 'green' ? `<button class="cm" data-a="cmore" aria-expanded="${more}">${from} ${more ? '▴' : '▾'}</button>` : ''}</div>`}</div>
  ${!open ? '' : `<div class="det">${o.pl ? `<p class="sm">${Air.say(o.pl)}${Air.w ? ' <a class="dim" href="https://open-meteo.com/" target="_blank" rel="noopener">Weather by Open-Meteo</a>' : ''}</p>` : ''}${fw ? `<p class="sm dim">${fw}</p>` : ''}
  ${o.holed ? '' : `${lie !== 'green' && (!map || !t || !K.stand) ? `<label for="cad-d">Distance to the hole, metres<input id="cad-d" inputmode="numeric" value="${d ? M(d) : ''}" placeholder="e.g. 140"></label>` : ''}
  ${lie === 'green' ? `<div class="pick num putts" role="group" aria-label="Putt length in metres">${[.5, 1, 1.5, 2, 3, 5, 9, 15].map(v => `<button data-a="putt" data-v="${v}"><b>${v}</b></button>`).join('')}</div>` : ''}
  <div class="f"><span>Your ball is on</span><div class="pick lies" role="group" aria-label="Lie">${LIE.map(([v, n]) => `<button data-a="lie" data-v="${v}" aria-pressed="${lie === v}">${n}</button>`).join('')}</div></div>
  ${lie === 'green' ? '' : `<div class="two">${o.r.comp ? '' : `<div class="f"><span>${o.pl ? 'Your own adjustment' : 'Wind and slope'}</span><div class="step"><button data-a="adj" data-v="-5" aria-label="Plays 5 metres shorter">−</button><b class="num" style="min-width:52px">${K.adj ? sg(K.adj) + ' m' : '0'}</b><button data-a="adj" data-v="5" aria-label="Plays 5 metres longer">+</button></div></div>`}<label for="cad-c">Club you hit<select id="cad-c"><option value="">Not recorded</option>${bag().map(c => `<option value="${esc(c.id)}" ${(K.club ?? sug?.club.id) === c.id ? 'selected' : ''}>${esc(c.n)}</option>`).join('')}</select></label></div>`}
  <div class="row"><button data-a="pnl" aria-pressed="${K.pn}">${K.pn ? 'Penalty: yes' : 'Penalty'}</button>${t ? `<button data-a="tap" data-v="green">${K.tap === 'green' ? 'Keep this green' : 'Wrong green?'}</button>` : ''}</div>`}
  ${o.sh.length ? `<div class="f"><span>${o.holed ? 'Shots on this hole' : 'Logged so far'}</span><ul class="list">${o.sh.map(shot).join('')}</ul></div>` : `<p class="sm dim">${map && K.g.b.length + K.g.w.length ? 'Numbers on bunkers and water are the metres to clear them. ' : ''}Log each shot and the app works out your strokes gained and real club distances.</p>`}</div>`}`;
  hView?.draw();
}
function logShot(q) { const r = R(), p = r.players[0]; setAt(p, 'sh', H, [...(p.sh?.[H] || []), { ...q, ...(K.pn ? { pn: 1 } : {}) }]); for (let i = 0; i < p.sh.length; i++) p.sh[i] ??= []; saveRound(r); }
function holeOut() {
  const r = R(), p = r.players[0], sh = p.sh?.[H] || [], par = Golf.parOf(r)[H], pn = sh.reduce((t, q) => t + (q.pn || 0), 0), pu = sh.filter(q => q.l === 'green'), n = sh[1]; if (!sh.length) return;
  setAt(p, 's', H, sh.length + pn); setAt(p, 'p', H, pu.length); setAt(p, 'x', H, pn); setAt(p, 'b', H, sh.some(q => q.l === 'sand') ? 1 : 0); setAt(p, 'fp', H, pu[0]?.d ?? null);
  if (par > 3 && n) { const a = sh[0], t = K.green?.c; if (['fairway', 'green'].includes(n.l)) setAt(p, 'f', H, 2); else if (a.x != null && n.x != null && t) setAt(p, 'f', H, (t[0] - a.x) * (n.y - a.y) - (t[1] - a.y) * (n.x - a.x) > 0 ? 1 : 3); }
  saveRound(r); pm = 'score'; play(); toast(`Hole ${label(r, H)}: ${sh.length + pn}, ${pu.length} ${pu.length === 1 ? 'putt' : 'putts'}`);
}
/* ---------- filling in the hole for you ----------
   Works out the score, putts, tee shot, bunker and first putt from where you walked, what your watch felt and how you usually play.
   Shown dashed until you accept them with Next hole. Anything you tap yourself is never changed. */
const Fill = {
  // Shots to the green over regulation you usually need, from your own rounds, or from your handicap until there are enough
  habit(p, par) {
    const v0 = done().length; if (!this.h || this.hn !== v0) { const o = { 3: [0, 0], 4: [0, 0], 5: [0, 0] }; for (const r of done().slice(0, 20)) { if (r.total || r.team) continue; const q = r.players[0], pars = Golf.parOf(r); pars.forEach((v, k) => { const s = q.s[k], u = q.p?.[k]; if (s > 0 && u != null && o[v]) { o[v][0] += s - u - (q.x?.[k] || 0) - (v - 2); o[v][1]++; } }); } this.h = o; this.hn = v0; }
    const [t, n] = this.h[par] || [0, 0], base = .45 + Math.max(0, p.dh ?? 18) * .045; return (t + base * 12) / (n + 12);
  },
  get(r) {
    const p = r.players[0]; if (r.team || r.total || r.old || p.s[H] < 0) return null; const old = p.sh?.[H] || []; if (old.length && !old.every(q => q.auto)) return null;
    const ci = r.idx[H], par = Golf.parOf(r)[H], score = p.s[H] || null, putt = p.p?.[H] ?? null, pen = p.x?.[H] || 0, map = K.g && K.key === r.id + ':' + H && K.green && mapped(r.course.id), base = { par, extra: this.habit(p, par), pen, score, putt: putt === 4 ? null : putt };
    if (!map) { if (!score || putt != null) return null; const k = Swing.likely(base); return k && { u: k.u, p: k.p }; }
    const g = K.g, gr = K.green, on = q => gr.p.length > 2 ? inside(q, gr.p) || D(q, gr.c) < 5 : D(q, gr.c) < 14, by = q => on(q) || gr.p.some(e => D(e, q) < 5), all = Track.felt(g), marks = Track.marks(g, ci), last = Math.max(0, ...marks.filter(m => m.swing).map(m => m.t)), tm = p.tm || [], putts = all.filter(q => q.putt && q.t > Math.max(last, ...tm.slice(0, H)) && q.t <= (tm[H] || 9e9) && by([q.x, q.y]));
    const here = (Track.at[Track.key()] || []).filter(f => f.r <= 20 && by([f.x, f.y])), there = putts.length > 0 || here.length > 2 && here.at(-1).t - here[0].t > 20; if (!score && !(there && marks.length)) return null;
    // First putt: from where you first stood on the green to where you last did, which is by the hole
    const st = Swing.stops(here, { still: 3.5, wait: 7 }), a = putts[0] || st[0], z = putts.length > 1 ? putts.at(-1) : st.at(-1), first = a && z && z.t - a.t > 8 ? Math.max(.5, D([a.x, a.y], [z.x, z.y])) : null, far = Math.max(...bag().map(c => c.d || 0)) || 230;
    const c = marks.length ? Swing.tally({ marks, tee: K.tee, green: gr.c, onGreen: on, longest: far }) : { n: null, felt: false }, k = Swing.likely({ ...base, shots: c.n, felt: c.felt, strokes: putts.length || null, first }); if (!k) return null;
    const o = { p: k.p, felt: c.felt, seen: marks.length > 0 }; if (!score) o.s = k.s; if (putt == null) o.u = k.u;
    if (first && k.u && p.fp?.[H] == null) o.fp = [1, 2, 4, 6, 9, 15].reduce((x, v) => Math.abs(Math.log(v / first)) < Math.abs(Math.log(x / first)) ? v : x);
    if (marks.length) {
      const at = Swing.place({ n: k.n, marks, tee: K.tee, green: gr.c, onGreen: on }), two = at[1], w = two && [two.x, two.y], l = w && lieAt(g, w);
      if (par > 3 && p.f?.[H] == null) { if (k.n === 1) o.f = 2; else if (two && !two.made && l) { if (['fairway', 'green'].includes(l)) o.f = 2; else if (K.line?.length > 1) o.f = Swing.side(w, K.line) < 0 ? 1 : 3; } }
      if (p.b?.[H] == null && at.slice(1).some(q => !q.made && lieAt(g, [q.x, q.y]) === 'sand')) o.b = 1;
    }
    return o;
  },
  sw(p) { if (!Track.sw.length || p.tm?.[H]) return false; setAt(p, 'tm', H, Math.max(...Track.sw.map(q => q.t))); return true; },
  // Accept what is showing. Returns what was filled in, so it can be undone
  take(r) {
    const o = this.get(r), p = r.players[0]; if (this.sw(p)) saveRound(r); if (!o) return null; const put = []; for (const [k, v] of [['s', o.s], ['p', o.u], ['f', o.f], ['b', o.b], ['fp', o.fp]]) if (v != null) { put.push([k, p[k]?.[H] ?? null]); setAt(p, k, H, v); }
    if (!put.length) return null; const h = H, was = p.sh?.[H]; if (Track.on || Track.sw.length) Track.look(r); saveRound(r); return () => { for (const [k, v] of put) p[k][h] = v; if (p.sh) p.sh[h] = was || []; if (p.q) p.q[h] = 0; if (p.tm) p.tm[h] = null; saveRound(r); };
  },
  // Something new was seen: show it, unless the player is in the middle of something
  nudge() { const r = R(); if (!r || pm !== 'score' || dlg.open || document.hidden || location.hash.slice(1) !== 'play') return; const n = JSON.stringify(this.get(r)); if (n !== this.shown) play(); }
};
/* ---------- finding shots without tapping ----------
   Notes where you stop, and any swings your watch felt. When the score and putts are in, picks the places that explain them. */
const Track = {
  on: had('golf-track'), at: {}, sw: [], n: 0,
  key: () => cur + ':' + H,
  add(p, w) { if (!this.on || !R() || R().old) return; const a = this.at[this.key()] ||= [], t = p.timestamp / 1000; if (a.length && t - a.at(-1).t < 2) return; a.push({ t: Math.round(t), x: w[0], y: w[1], r: Math.round(p.coords.accuracy || 9) }); if (a.length > 1500) a.splice(0, 300); if (++this.n % 15 === 0) this.keep(); },
  keep() { try { const k = Object.keys(this.at).filter(k => k.startsWith(cur + ':')).slice(-3); localStorage.setItem('golf-fixes', JSON.stringify(Object.fromEntries(k.map(q => [q, this.at[q]])))); } catch {} },
  load() { try { Object.assign(this.at, JSON.parse(localStorage.getItem('golf-fixes')) || {}); } catch {} },
  felt(g) { return this.sw.map(s => ({ t: s.t, swing: true, putt: !!s.putt, tempo: s.tempo, bt: s.bt, dt: s.dt, peak: s.peak, x: (s.lon - g.c[1]) * 111320 * Math.cos(g.c[0] * Math.PI / 180), y: (s.lat - g.c[0]) * 110600 })).sort((a, b) => a.t - b.t); },
  marks(g, ci) { // swings are kept by place, so work out which belong to this hole
    const tm = R()?.players[0].tm || [], from = Math.max(0, ...tm.slice(0, H)), to = tm[H] || 9e9; // each hole's swings end when it was left
    const line = K.line || [K.tee, K.green?.c].filter(Boolean), off = q => line.length < 2 ? D(q, K.green.c) : Math.min(...line.slice(1).map((e, i) => Caddie.toPoly(q, [line[i], e])));
    return [...Swing.stops(this.at[this.key()] || []), ...Swing.shots(this.felt(g).filter(s => !s.putt && off([s.x, s.y]) < 70 && s.t > from && s.t <= to))];
  },
  look(r) { // called after every change on the hole
    const p = r.players[0], g = K.g, s = p.s[H], u = p.p?.[H]; if (!(s > 0) || u == null || !K.green || !g || K.key !== r.id + ':' + H || r.team) return; const old = p.sh?.[H] || []; if (old.length && !old.every(q => q.auto)) return;
    const pn = p.x?.[H] || 0, n = s - u - pn, sig = [s, u, pn, p.fp?.[H] || 0].join(); if (n < 1) return; const m = this.marks(g, r.idx[H]), k0 = this.key() + sig + ',' + m.length; if (!m.length || this.sig === k0) return; this.sig = k0;
    const at = Swing.place({ n, marks: m, tee: K.tee, green: K.green.c, onGreen: q => K.green.p.length > 2 && inside(q, K.green.p) }); if (!at.length) return;
    const clubs = bag().filter(c => c.d > 0 && !/putter/i.test(c.n)), sh = at.map((q, i) => { const w = [q.x, q.y], e = at[i + 1] ? [at[i + 1].x, at[i + 1].y] : K.green.c, gone = D(w, e), l = lieAt(g, w), c = clubs.filter(c => i ? !/driver/i.test(c.n) : true).sort((a, b) => Math.abs(a.d - gone) - Math.abs(b.d - gone))[0]; return { l: i ? ['tee', 'green', null].includes(l) ? 'fairway' : l : 'tee', d: Math.max(1, Math.round(D(w, K.green.c))), c: '', x: q.x, y: q.y, auto: 1, ...(q.sure ? { sure: 1 } : {}), ...(q.tempo ? { tp: q.tempo, bt: q.bt, dt: q.dt, pk: q.peak } : {}), ...(c && gone > 40 && Math.abs(c.d - gone) < 25 ? { gc: c.id } : {}), ...(!i && pn ? { pn } : {}) }; });
    for (let i = 0; i < u; i++) sh.push({ l: 'green', d: i ? Math.max(.5, 1.5 - i * .5) : p.fp?.[H] || Math.max(1, Math.min(9, Math.round(D([at.at(-1).x, at.at(-1).y], K.green.c) * .1) || 5)), auto: 1 });
    setAt(p, 'sh', H, sh); for (let i = 0; i < p.sh.length; i++) p.sh[i] ??= []; const m1 = sh[1]; if (Golf.parOf(r)[H] > 3 && p.f?.[H] == null && ['fairway', 'green'].includes(m1?.l) && at.length > 1) setAt(p, 'f', H, 2);
    put('r_' + r.id, r); const k = this.key(); setTimeout(() => { if (this.key() !== k) return; play(); toast(`Placed ${n} ${n === 1 ? 'shot' : 'shots'} on the map`, () => { p.sh[H] = []; saveRound(r); play(); }); });
  }
}; Track.load();
function trackBar(r) {
  if (!GPS || !mapped(r.course.id) || r.team || r.old) return ''; const n = K.g && K.key === r.id + ':' + H && K.green ? Track.marks(K.g, r.idx[H]).length : 0;
  return `<div class="f"><div class="row nw"><span class="grow"><b>Fill in my holes for me</b><br><span class="sm dim">${Track.sw.length ? `Using the swings your watch feels. ${n ? `${n} noted on this hole. ` : ''}` : Track.on ? `Fills in your score and puts your shots on the map from where you stop. ${n ? `${n} ${n === 1 ? 'stop' : 'stops'} noted on this hole. ` : ''}It only sees where you are while the app is open, so open it at your ball or leave it running. What it notes stays on this phone.` : 'Off. Turn it on to have your score, putts and shots filled in from where you stop to hit. What it notes stays on this phone.'}</span></span><button data-a="track" aria-pressed="${Track.on}">${Track.on ? 'On' : 'Turn on'}</button></div>${Track.on ? '<div><button data-a="pocket">Put it in my pocket</button></div>' : ''}</div>`;
}
// A dark screen that ignores bumps, and keeps the phone awake so it can still follow you
let lock = null; const awake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch {} };
function pocket() {
  const el = document.createElement('div'); let t = 0; el.id = 'pocket'; el.innerHTML = '<div><b>Following your round</b><p>Hold anywhere for a second to come back.</p><i></i></div>'; document.body.append(el); awake(); if (!navigator.wakeLock) $('p', el).textContent = 'Set your phone not to lock itself, or it will stop following. Hold anywhere for a second to come back.';
  const off = () => { el.remove(); lock?.release?.().catch(() => {}); lock = null; document.removeEventListener('keydown', key); }, key = e => { if (e.key === 'Escape') off(); }; document.addEventListener('keydown', key);
  el.addEventListener('pointerdown', () => { el.classList.add('hold'); t = setTimeout(off, 1000); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(n, () => { clearTimeout(t); el.classList.remove('hold'); }); el.addEventListener('contextmenu', e => e.preventDefault()); el.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('#pocket')) awake(); });
// Which way to face when the green is out of sight
async function point() {
  const to = K.target || K.green?.c, from = K.stand; if (!to || !from) return; try { if (DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted') return toast('Compass access is off for this app'); } catch { return toast('Compass access is off for this app'); }
  const b = Tools.bearing(from, to), n = Math.round(D(from, to)); open(`<form><h2>${K.target ? 'To your target' : 'To the green'}</h2><div class="needle"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="92"/><path id="ndl" d="M100 22l26 62h-16v82H90V84H74z"/></svg><b class="num">${n} m</b></div><p id="nsay" role="status">Hold your phone flat and turn around.</p><button type="button" data-a="shut">Done</button></form>`);
  let seen = false; const f = e => { const h = Tools.heading(e); if (h == null) return; seen = true; const t = Tools.turn(b, h), a = Math.abs(t); $('#ndl', dlg)?.setAttribute('transform', `rotate(${t} 100 100)`); const s = $('#nsay', dlg); if (s) s.textContent = a < 5 ? 'Straight ahead' : `Turn ${t > 0 ? 'right' : 'left'} ${Math.round(a)}°`; dlg.classList.toggle('dead-on', a < 5); };
  addEventListener('deviceorientationabsolute', f); addEventListener('deviceorientation', f); dlg.addEventListener('close', () => { removeEventListener('deviceorientationabsolute', f); removeEventListener('deviceorientation', f); dlg.classList.remove('dead-on'); }, { once: true }); setTimeout(() => { const s = $('#nsay', dlg); if (!seen && s) s.textContent = `This phone isn’t giving a compass reading. The target is to the ${DIRS[Tools.compass(b)]}.`; }, 2500);
}

/* ---------- bag ---------- */
const clubShots = () => done().concat(live()).flatMap(r => (r.players[0].sh || []).flatMap(sh => (sh || []).map((q, i) => { const n = sh[i + 1], c = bag().find(c => c.id === q.c); if (!c || !n || q.l === 'green' || q.pn || (c.d && q.d < c.d * .85)) return null; return [q.c, q.x != null && n.x != null ? D([q.x, q.y], [n.x, n.y]) : q.d - n.d]; }).filter(Boolean)));
const saveBag = c => put('bag', { clubs: c });
function bagView() {
  const c = bag(), av = Caddie.averages(clubShots()), any = c.some(k => k.d > 0);
  $('#v-bag').innerHTML = `<div class="pad" style="max-width:640px"><div class="f"><h1>My bag</h1><p>How far does each club go when you hit it well? Use the full distance in metres, from the fairway. ${any ? 'The app picks from these for every shot, and allows a little less from the rough, bunkers and trees.' : 'Start with two or three you know, then fill the gaps.'}</p></div>
  <div><div class="bagh" aria-hidden="true"><span></span><span>Club</span><span>Metres</span><span>Your shots</span><span></span></div>
  <ul class="bagt">${c.map((k, i) => { const a = av[k.id]; return `<li data-id="${esc(k.id)}"><button class="grip" aria-label="Move ${esc(k.n)}, ${i + 1} of ${c.length}. Drag, or press the up and down arrow keys"><svg viewBox="0 0 24 24"><path d="M5 8h14M5 12h14M5 16h14"/></svg></button><label><input id="b-n${i}" value="${esc(k.n)}" aria-label="Club name"></label><label><input id="b-d${i}" inputmode="numeric" value="${k.d || ''}" placeholder="–" aria-label="${esc(k.n)} distance in metres"></label><div>${a && a.n >= 3 ? a.d === k.d ? `${a.d} m` : `<button data-a="useavg" data-v="${i}" data-d="${a.d}">Use ${a.d}</button>` : a ? `<span class="sm dim">${a.n} of 3</span>` : k.est ? '<span class="sm dim">Estimate</span>' : ''}</div><button data-a="rmclub" data-v="${i}" aria-label="Remove ${esc(k.n)}">×</button></li>`; }).join('')}</ul></div>
  <div class="row"><button class="go" data-a="fillbag">Fill the gaps</button><button data-a="addclub">Add a club</button></div>
  <p class="sm dim">Hold a club and drag it to change the order.</p>
  <p class="sm dim">“Your shots” is the middle distance of the shots you have logged with that club, once there are three.</p></div>`;
}
// Hold a club, or grab its handle, and drag. The others slide aside, and the new order is saved on letting go
let lift = null, hold = null, letGo = 0;
function pickUp(row, y) {
  hold = null; const list = row.parentNode, rows = [...list.children], at = rows.indexOf(row), main = $('#main'); if (lift || rows.length < 2) return;
  document.activeElement?.blur(); // saves a name or distance that was still being typed
  lift = { row, rows, at, to: at, list, main, y0: y, y, s0: main.scrollTop, top: rows.map(r => r.offsetTop), h: rows.map(r => r.offsetHeight), t: 0 };
  list.classList.add('moving'); row.classList.add('lift'); navigator.vibrate?.(12); requestAnimationFrame(carry);
}
function carry(t) {
  const l = lift; if (!l || l.done) return; if (!l.row.isConnected) return void (lift = null);
  // Near the top or bottom of the screen, scroll to reach the rest of the bag
  const b = l.main.getBoundingClientRect(), dt = Math.min(40, t - (l.t || t)), up = b.top + 60 - l.y, dn = l.y - b.bottom + 60; l.t = t;
  if (up > 0 && l.y < l.y0 - 8) l.main.scrollTop -= Math.ceil(Math.min(1, up / 60) * dt * .6); if (dn > 0 && l.y > l.y0 + 8) l.main.scrollTop += Math.ceil(Math.min(1, dn / 60) * dt * .6);
  const { top, h, at } = l, n = top.length - 1, dy = Math.max(top[0] - top[at] - 10, Math.min(top[n] + h[n] - top[at] - h[at] + 10, l.y - l.y0 + l.main.scrollTop - l.s0)), a = top[at] + dy, z = a + h[at];
  l.to = at; l.rows.forEach((r, i) => { if (i === at) return; const m = top[i] + h[i] / 2, s = i < at && a < m ? 1 : i > at && z > m ? -1 : 0; l.to -= s; r.style.transform = s ? `translateY(${s * h[at]}px)` : ''; });
  l.row.style.transform = `translateY(${dy}px) scale(1.02)`; requestAnimationFrame(carry);
}
function putDown() {
  clearTimeout(hold?.timer); hold = null; const l = lift; if (!l || l.done) return; l.done = true; letGo = Date.now();
  const sum = (a, b) => l.h.slice(a, b).reduce((p, v) => p + v, 0); l.row.classList.add('settle'); l.row.style.transform = `translateY(${l.to > l.at ? sum(l.at + 1, l.to + 1) : -sum(l.to, l.at)}px)`;
  setTimeout(() => { lift = null; if (l.to !== l.at) { const ids = l.rows.map(r => r.dataset.id); ids.splice(l.to, 0, ids.splice(l.at, 1)[0]); reorder(ids); } if (l.row.isConnected) bagView(); }, 190);
}
const reorder = ids => { const at = k => { const i = ids.indexOf(k.id); return i < 0 ? 999 : i; }; saveBag(clone(bag()).sort((a, b) => at(a) - at(b))); };
{
  const el = $('#v-bag'), start = (e, x, y, wait) => {
    const row = e.target.closest('.bagt li'), grip = e.target.closest('.grip'); if (!row || lift || (!grip && (e.target.closest('button') || e.target === document.activeElement))) return;
    if (grip) return pickUp(row, y); hold = { x, y, timer: setTimeout(() => pickUp(row, hold?.y ?? y), wait) };
  }, move = (x, y) => { if (lift) lift.y = y; else if (hold && Math.hypot(x - hold.x, y - hold.y) > 9) { clearTimeout(hold.timer); hold = null; } };
  // Fingers: touch events, because stopping a touchmove is what keeps the page from scrolling under a held club
  el.addEventListener('touchstart', e => { if (e.touches.length > 1) return putDown(); const t = e.touches[0]; start(e, t.clientX, t.clientY, 280); }, { passive: true });
  el.addEventListener('touchmove', e => { const t = e.touches[0]; move(t.clientX, t.clientY); if (lift && e.cancelable) e.preventDefault(); }, { passive: false });
  el.addEventListener('touchend', e => { if (lift && e.cancelable) e.preventDefault(); putDown(); }, { passive: false }); el.addEventListener('touchcancel', putDown);
  el.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' && e.button === 0) start(e, e.clientX, e.clientY, 280); });
  addEventListener('pointermove', e => { if (e.pointerType !== 'touch') move(e.clientX, e.clientY); }); addEventListener('pointerup', e => { if (e.pointerType !== 'touch') putDown(); }); addEventListener('blur', putDown);
  el.addEventListener('contextmenu', e => { if (lift || hold) e.preventDefault(); });
  el.addEventListener('click', e => { if (lift || Date.now() - letGo < 350) { e.preventDefault(); e.stopPropagation(); } }, true);
  el.addEventListener('keydown', e => {
    const row = e.target.closest?.('.grip')?.closest('li'), by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!row || !by || lift) return; e.preventDefault();
    const ids = [...row.parentNode.children].map(r => r.dataset.id), i = ids.indexOf(row.dataset.id), j = i + by; if (j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]); reorder(ids); bagView(); $$('.bagt .grip')[j].focus(); toast(`${bag()[j].n}: ${j + 1} of ${ids.length}`);
  });
}
/* ---------- strokes gained ---------- */
const LEVELS = [['-3', '3 better than you'], ['-5', '5 better than you'], ['me', 'Your own level'], ['tour', 'Tour professional'], ['0', 'Scratch golfer'], ['5', '5 handicap'], ['10', '10 handicap'], ['15', '15 handicap'], ['20', '20 handicap']];
function level() {
  const v = profile().vs || '-5', mine = myHcp().v; if (v === 'tour') return { v, h: null, t: 'the average tour professional' };
  if (v === 'me' || v[0] === '-') { if (mine == null) return { v, h: 0, t: 'a scratch golfer, until you have a handicap' }; const h = Math.max(0, Math.round((mine - (v === 'me' ? 0 : -v)) * 10) / 10); return { v, h, t: h ? `a ${h} handicap` : 'a scratch golfer' }; }
  return { v, h: +v, t: +v ? `a ${v} handicap` : 'a scratch golfer' };
}
const sgHoles = rs => rs.filter(r => r.done && !r.total && !r.team).flatMap(r => Golf.parOf(r).map((par, k) => ({ par, k, r, len: r.card.m?.[r.idx[k]] || 0, score: r.players[0].s[k], putts: r.players[0].p?.[k], fp: r.players[0].fp?.[k], sh: r.players[0].sh?.[k] })).filter(h => h.score > 0));
const f1 = v => (v > .049 ? '+' : v < -.049 ? '−' : '') + Math.abs(v).toFixed(1);
function sgHtml(rs, one) {
  const hs = sgHoles(rs), L = level(), s = SG.summary(hs, L.h), rows = SG.CATS.filter(([k]) => s[k] != null), mxs = Math.max(1, ...rows.map(([k]) => Math.abs(s[k]))), n = s.n.app;
  const pick = `<label for="vs">Compared with<select id="vs">${LEVELS.map(([v, t]) => `<option value="${v}" ${v === L.v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`, worst = rows.slice().sort((a, b) => s[a[0]] - s[b[0]])[0];
  if (s.total == null && !rows.length) return one ? '' : `<div class="f"><h2>Strokes gained</h2><p class="note">This shows where you win and lose shots against a tour professional, or a golfer a few shots better than you. Three ways to feed it, from least to most detail: add hole lengths to the scorecard, tap your first putt length, or log each shot under Play, Map and clubs.</p></div>`;
  return `<div class="f sgs" style="gap:14px"><h2>Strokes gained</h2><div class="duo"><div class="f" style="gap:12px">${pick}${s.total != null ? `<p><span class="tot18 num">${f1(s.total)}</span> a round against ${esc(L.t)}</p>` : `<p>Against ${esc(L.t)}</p>`}<p class="sm dim">Scaled to 18 holes. ${n ? `From ${n} ${n === 1 ? 'hole' : 'holes'} with every shot logged` : 'Log every shot to split this into driving, approach and short game'}${s.n.putt > n ? `, and ${s.n.putt} with a first putt length` : ''}${s.n.total > n ? `, and ${s.n.total} with a hole length` : ''}.${n && n < 36 ? ' Expect it to jump around until you have a few rounds.' : ''}</p></div>
  ${rows.length ? `<div class="f"><div class="dv num">${rows.map(([k, t]) => `<div><span>${t}</span><i><u class="${s[k] < 0 ? 'neg' : ''}" style="width:${Math.abs(s[k]) / mxs * 50}%;${s[k] < 0 ? 'right' : 'left'}:50%"></u></i><b>${f1(s[k])}</b></div>`).join('')}</div>${rows.length > 2 && s[worst[0]] < -.3 ? `<p><b>${worst[1]}</b> is costing you the most.</p>` : ''}</div>` : ''}</div>
  <p class="sm dim">Tour averages are Mark Broadie’s published PGA Tour tables, and handicap levels come from his amateur data. Short game means inside 90 m.</p></div>`;
}
function keyShots(r) {
  const L = level(), s = SG.shift(L.h), hs = sgHoles([r]).map(h => ({ ...h, o: SG.hole(h) })).filter(h => h.o.shots); if (hs.length < 3) return '';
  const all = hs.flatMap(h => h.o.shots.map((x, i) => ({ ...x, h, q: h.sh[i] }))), cnt = {}; all.forEach(x => cnt[x.c] = (cnt[x.c] || 0) + 1); const dr = hs.filter(h => h.par > 3).length;
  all.forEach(x => x.a = x.v + s[x.c] * (x.c === 'tee' ? dr / 14 : hs.length / 18) / cnt[x.c]); all.sort((a, b) => b.a - a.a);
  const li = x => `<li><div class="item" style="min-height:48px;padding:6px 2px"><span class="grow"><b>Hole ${label(r, x.h.k)}, ${x.q.l === 'green' ? 'putt' : esc(clubName(x.q.c).toLowerCase() || 'shot')}</b><span class="sm dim">${x.q.l === 'green' ? `From ${x.q.d} m` : `${x.q.d} m to go, from the ${lieName(x.q.l)}`}</span></span><span class="big num">${x.a >= 0 ? '+' : '−'}${Math.abs(x.a).toFixed(2)}</span></div></li>`;
  return `<div class="duo"><div class="f"><h2>Best shots</h2><ul class="list">${all.slice(0, 3).map(li).join('')}</ul></div><div class="f"><h2>Costliest shots</h2><ul class="list">${all.slice(-3).reverse().map(li).join('')}</ul></div></div>`;
}
// Corrections made mid-round (par, index, greens) also update the saved course card
function linkCard(r) { const k = clone(r.card); delete k.guess; const o = k.id; saveCard(r.course.id, k); if (k.id !== o) { r.card.id = k.id; delete r.card.guess; delete r.card.map; saveRound(r); } }
function change(f) { const r = R(); if (!r) return; f(r, r.players[0]); if (r.players[0].q?.[H]) r.players[0].q[H] = 0; saveRound(r); play(); }
const setAt = (p, k, i, v) => { p[k] ||= []; while (p[k].length < i) p[k].push(null); p[k][i] = v; };

/* ---------- stats ---------- */
let span = 20;
function statsView() {
  const p = profile(), a = done(), h = Golf.handicap(a, p.sex), set = span ? a.slice(0, span) : a, o = Golf.stats(set), pc = (x, y) => y ? Math.round(100 * x / y) + '%' : null, own = p.ga !== '' && p.ga != null, st = h.steps.filter(s => s.v != null);
  const dl = ['Eagle or better', 'Birdie', 'Par', 'Bogey', 'Double', 'Triple or more'], mxd = Math.max(...o.dist, 1), avg = o.eighteen.length ? Golf.sum(o.eighteen.map(e => e.gross)) / o.eighteen.length : null, lowR = o.eighteen.slice().sort((x, y) => x.to - y.to)[0];
  const kp = [avg && [avg.toFixed(1), 'average for 18 holes'], lowR && [`${lowR.gross} (${sg(lowR.to)})`, 'best, ' + lowR.course.name], o.putts[1] && [(o.putts[0] / o.putts[1] * 18).toFixed(1), 'putts per 18'], o.gir[1] && [pc(...o.gir), 'greens in regulation'], o.fw[0] && [pc(o.fw[2], o.fw[0]), `fairways hit (missed ${o.fw[1]} left, ${o.fw[3]} right)`], o.scr[1] && [pc(...o.scr), 'par saves after missing the green'], o.sand[1] && [pc(...o.sand), 'sand saves'], o.putts[1] && [(o.three / o.putts[1] * 18).toFixed(1), 'three-putts per 18'], o.holes && [(o.pen / o.holes * 18).toFixed(1), 'penalties per 18']].filter(Boolean);
  const bp = [3, 4, 5].filter(k => o.byPar[k][1]).map(k => [k, o.byPar[k][0] / o.byPar[k][1] - k]), mb = Math.max(...bp.map(b => Math.abs(b[1])), .5);
  const ps = STATES.map(s => [s, C.filter(c => c.st === s).length, C.filter(c => c.st === s && playedSet.has(c.id)).length]);
  $('#v-stats').innerHTML = `<div class="hcp"><div><div><p style="font-weight:600">${own ? 'Your GA Handicap' : 'Handicap estimate'}</p><p class="huge num">${own ? (+p.ga).toFixed(1) : h.value != null ? h.value.toFixed(1) : '–'}</p><p class="sm">${own ? `App estimate from ${h.count} ${h.count === 1 ? 'score' : 'scores'}: ${h.value != null ? h.value.toFixed(1) : 'not enough yet'}` : h.value != null ? `From ${h.count} ${h.count === 1 ? 'score' : 'scores'}${h.count < 20 ? ', best guess until you have 20' : ', best 8 of your last 20'}` : `${h.need} more 18-hole ${h.need === 1 ? 'score' : 'scores'} to get an estimate`}${h.half ? '. One nine is waiting for a second' : ''}</p></div>${st.length > 1 ? '<svg id="trend" role="img" aria-label="Handicap estimate after each round"></svg>' : ''}</div></div>
  <div class="pad"><p class="sm dim">Worked out with Golf Australia’s published formulas, without playing-conditions or exceptional-score adjustments.${h.approx ? ' Some rounds have no rating or slope, so they count as an average course. Add the numbers from the club card to sharpen it.' : ''} Only your club can issue an official GA Handicap.</p>
  ${a.length ? `<div class="chips" role="group" aria-label="Rounds included">${[[5, 'Last 5'], [20, 'Last 20'], [0, 'All rounds']].map(([v, n]) => `<button data-a="span" data-v="${v}" aria-pressed="${span === v}">${n}</button>`).join('')}</div>
  ${kp.length ? `<div class="kp num">${kp.map(k => `<div><b>${esc(k[0])}</b>${esc(k[1])}</div>`).join('')}</div>` : ''}
  ${sgHtml(set)}
  ${o.holes ? `<div class="duo"><div class="f"><h2>What you make</h2><div class="bars num">${dl.map((n, i) => `<div title="${o.dist[i]} of ${o.holes} holes"><span>${n}</span><i style="width:${o.dist[i] / mxd * 100}%"></i><span>${pc(o.dist[i], o.holes)}</span></div>`).join('')}</div></div><div class="f"><h2>Average against par</h2><div class="bars num">${bp.map(([k, v]) => `<div title="Average ${(k + v).toFixed(2)} on par ${k}s"><span>Par ${k}s</span><i style="width:${Math.max(0, v) / mb * 100}%"></i><span>${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}</span></div>`).join('')}</div></div></div>` : '<p class="note">Score a round hole by hole to see birdies, pars, putting and greens in regulation here.</p>'}` : `<div class="empty"><h2>No rounds yet</h2><p>Finish a round, or add old ones by date and total score, and your averages and trends build from there.</p><button class="go" data-a="past" data-id="">Add a past round</button></div>`}
  ${yearHtml()}${spreadHtml(set)}${tempoHtml(set)}${milesHtml()}${pracHtml()}
  <div class="f"><h2>Courses played by state</h2><div class="bars num">${ps.map(([s, n, k]) => `<div title="${NAMES[s]}"><span>${s}</span><i style="width:${k ? Math.max(1.5, k / n * 100) : 0}%"></i><span>${k}/${n}</span></div>`).join('')}</div></div></div>`;
  const sv = $('#trend'); if (sv) trend(sv, st); const sp = $('#spread'); if (sp) spreadDraw(sp, spreadPts);
}
// Swing timing, from shots a watch felt. How alike your swings are says more than the numbers themselves
function tempoHtml(set) {
  const all = set.flatMap(r => (r.players[0].sh || []).flat()).filter(q => q?.tp > 0 && q.bt && q.dt); if (all.length < 5) return '';
  const by = {}; for (const q of all) (by[clubName(q.c || q.gc) || 'Other'] ||= []).push(q); const av = (a, k) => a.reduce((t, q) => t + q[k], 0) / a.length, sd = a => { const m = av(a, 'bt') + av(a, 'dt'); return Math.sqrt(a.reduce((t, q) => t + (q.bt + q.dt - m) ** 2, 0) / a.length); };
  const line = (n, a, h) => `<tr${h ? ' class="t"' : ''}><td style="white-space:nowrap">${esc(n)}</td><td>${a.length}</td><td>${(av(a, 'bt') / av(a, 'dt')).toFixed(1)}</td><td>${av(a, 'bt').toFixed(2)}</td><td>${av(a, 'dt').toFixed(2)}</td><td>${a.length > 2 ? '±' + sd(a).toFixed(2) : ''}</td></tr>`, rows = Object.entries(by).filter(([, a]) => a.length > 1).sort((a, b) => b[1].length - a[1].length).slice(0, 8);
  return `<div class="f"><h2>Swing tempo</h2><p class="sm dim">Time going back and coming down, in seconds, from the swings your watch felt. A small change from swing to swing is what to aim for.</p><div class="scroll"><table class="score"><thead><tr><th>Club</th><th>Swings</th><th>Ratio</th><th>Back</th><th>Down</th><th>Varies</th></tr></thead><tbody>${line('All', all, true)}${rows.map(([n, a]) => line(n, a)).join('')}</tbody></table></div></div>`;
}
// Where each club finishes against where it was aimed
let spreadOf = '', spreadPts = [];
function spreadHtml(set) {
  const all = Tools.spread(set), n = {}; all.forEach(p => n[p.c] = (n[p.c] || 0) + 1); const ids = Object.keys(n).filter(id => n[id] >= 3 && clubName(id)).sort((a, b) => n[b] - n[a]);
  if (!ids.length) return all.length ? `<div class="f"><h2>Shot pattern</h2><p class="note">Log three shots with the same club from the map to see where it tends to finish. ${all.length} so far.</p></div>` : ''; if (!ids.includes(spreadOf)) spreadOf = ids[0]; spreadPts = all.filter(p => p.c === spreadOf);
  const q = Tools.pattern(spreadPts), M = v => Math.round(Math.abs(v)), side = M(q.side) < 3 ? 'about on line' : `${M(q.side)} m ${q.side > 0 ? 'right' : 'left'}`, long = M(q.long) < 3 ? 'pin high' : `${M(q.long)} m ${q.long > 0 ? 'long' : 'short'}`;
  return `<div class="f"><div class="row nw"><h2 class="grow">Shot pattern</h2><select id="sp-c" aria-label="Club" style="width:auto">${ids.map(id => `<option value="${esc(id)}" ${id === spreadOf ? 'selected' : ''}>${esc(clubName(id))} (${n[id]})</option>`).join('')}</select></div><p><b>On average ${side} and ${long}.</b> Of ${q.n} shots, ${q.left} finished left, ${q.right} right and ${q.n - q.left - q.right} within 5 m of the line.</p><svg id="spread" role="img" aria-label="${q.n} shots around the target: on average ${side} and ${long}"></svg></div>`;
}
function spreadDraw(sv, pts) {
  const w = sv.clientWidth, h = Math.min(320, Math.max(240, w * .7)), r = Math.max(20, Math.ceil(Math.max(...pts.flatMap(p => [Math.abs(p.side), Math.abs(p.long)])) / 10) * 10), k = Math.min(w, h) / 2 / (r * 1.12), X = v => w / 2 + v * k, Y = v => h / 2 - v * k, step = r > 60 ? 30 : r > 30 ? 20 : 10; sv.style.height = h + 'px'; let g = '';
  for (let m = step; m <= r; m += step) g += `<circle cx="${X(0)}" cy="${Y(0)}" r="${m * k}" class="gd"/><text x="${X(0) + 4}" y="${Y(m) - 4}">${m} m</text>`;
  sv.innerHTML = `${g}<path class="gd" d="M${X(0)} ${Y(r)}V${Y(-r)}M${X(-r)} ${Y(0)}H${X(r)}"/><text x="${X(-r)}" y="${Y(0) - 6}">Left</text><text x="${X(r)}" y="${Y(0) - 6}" text-anchor="end">Right</text>${pts.map((p, i) => `<g data-i="${i}" tabindex="0" role="img" aria-label="${tip(p)}"><circle cx="${X(p.side)}" cy="${Y(p.long)}" r="14" fill="transparent"/><circle class="pt" cx="${X(p.side)}" cy="${Y(p.long)}" r="5.5"/></g>`).join('')}<text id="spt" class="on" text-anchor="middle" x="${w / 2}" y="${h - 4}"></text>`;
  const say = e => { const q = e.target.closest?.('[data-i]'); $('#spt', sv).textContent = q ? tip(pts[+q.dataset.i]) : ''; }; sv.onpointerover = sv.onfocusin = say; sv.onclick = say; sv.onpointerleave = () => $('#spt', sv).textContent = '';
}
const tip = p => `${Math.round(Math.abs(p.side))} m ${p.side >= 0 ? 'right' : 'left'}, ${Math.round(Math.abs(p.long))} m ${p.long >= 0 ? 'long' : 'short'}, from ${Math.round(p.d)} m`;
function milesHtml() {
  const m = Tools.milestones(rounds(), Golf); if (!m[0].have) return '';
  return `<div class="f"><h2>Milestones</h2><ul class="list miles">${m.map(q => { const full = q.done.length && q.done.at(-1) === q.goal && (q.low ? q.have < 70 : q.have >= q.goal), pct = q.low ? 0 : Math.min(100, q.have / q.goal * 100); return `<li><div class="item"><span class="grow"><b>${q.n}</b><span class="sm dim">${q.low ? q.have == null ? 'Finish an 18-hole round' : full ? 'Under 70. Extraordinary' : `Next: break ${q.goal}` : full ? 'All done' : q.what[0] === '%' ? 'A birdie on all of its holes, over any number of rounds' : q.goal === 1 ? `Next: your first ${q.what.replace(/^holes/, 'hole').replace(/s$/, '')}` : `Next: ${q.goal} ${q.what}`}</span>${q.low ? '' : `<i style="--p:${pct}%"></i>`}</span><span class="big num">${q.have ?? '–'}${q.what[0] === '%' ? '%' : ''}</span></div></li>`; }).join('')}</ul></div>`;
}
function yearHtml() {
  const y = today().slice(0, 4), o = Tools.year(rounds(), y, Golf); if (!o || o.rounds < 2) return ''; const n = (v, a, b) => `${v} ${v === 1 ? a : b || a + 's'}`;
  return `<div class="f"><h2>Your ${y}</h2><p class="yr">${n(o.rounds, 'round')} at ${n(o.courses, 'course')}${o.most[1] > 1 ? `, most often ${esc(o.most[0])}` : ''}. ${o.best ? `Your best 18 was ${o.best.gross} (${sg(o.best.to)}) at ${esc(o.best.course.name)}. ` : ''}${o.holes ? `You made ${n(o.birdies, 'birdie or better', 'birdies or better')} and ${n(o.pars, 'par')}.` : ''}${o.far ? ` Your longest mapped shot went ${o.far.d} m${clubName(o.far.c) ? ` with ${esc(clubName(o.far.c).toLowerCase())}` : ''}.` : ''}</p></div>`;
}
/* Practice away from the course */
const KIND = [['range', 'Driving range'], ['short', 'Chipping and bunkers'], ['putt', 'Putting'], ['sim', 'Simulator'], ['lesson', 'Lesson']], practices = () => Object.entries(S.docs).filter(([k]) => k.startsWith('p_')).map(([k, v]) => ({ ...v, id: k })).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.t || 0) - (a.t || 0));
function pracHtml() {
  const p = practices(), d = new Date(Date.now() - 30 * 864e5), from = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), m = p.filter(x => x.date >= from), hrs = v => v >= 60 ? `${Math.floor(v / 60)} h${v % 60 ? ` ${v % 60} min` : ''}` : v + ' min';
  return `<div class="f"><div class="row nw"><h2 class="grow">Practice</h2><button data-a="practice">Add practice</button></div>${p.length ? `<p class="sm dim">${m.length ? `${hrs(Golf.sum(m.map(x => x.min)))} in the last 30 days, over ${m.length} ${m.length === 1 ? 'session' : 'sessions'}.` : 'Nothing in the last 30 days.'}</p><ul class="list">${p.slice(0, 6).map(x => `<li><div class="item"><span class="grow"><b>${esc(KIND.find(k => k[0] === x.kind)?.[1] || 'Practice')}</b><span class="sm dim">${nice(x.date)}, ${hrs(x.min)}${x.balls ? `, ${x.balls} balls` : ''}${x.note ? `. ${esc(x.note)}` : ''}</span></span><button data-a="delprac" data-id="${esc(x.id)}" aria-label="Remove this practice">×</button></div></li>`).join('')}</ul>` : '<p class="sm dim">Keep a record of range sessions, putting and lessons next to your scores.</p>'}</div>`;
}
const practice = () => open(`<form id="f-prac"><h2>Add practice</h2><div class="two"><label for="q-kind">What<select id="q-kind">${KIND.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label><label for="q-date">Date<input id="q-date" type="date" value="${today()}" max="${today()}"></label></div><div class="two"><label for="q-min">Minutes<input id="q-min" inputmode="numeric" value="45"></label><label for="q-balls">Balls hit<input id="q-balls" inputmode="numeric" placeholder="optional"></label></div><label for="q-note">What you worked on<input id="q-note" maxlength="200" placeholder="Slower backswing with the wedges"></label><p class="err" id="s-err" role="alert" hidden></p><div class="row"><button class="go grow">Save</button><button type="button" data-a="shut">Cancel</button></div></form>`);
function savePractice() { const m = Math.round(numv('q-min') || 0), d = val('q-date'); if (say('s-err', !d || d > today() ? 'Choose the date you practised.' : m < 1 || m > 600 ? 'Enter the minutes, up to 600.' : '')) return; put('p_' + uid(), { t: Date.now(), kind: val('q-kind'), date: d, min: m, balls: Math.max(0, Math.round(numv('q-balls') || 0)), note: val('q-note') }); shut(); if (route()[0] === 'stats') statsView(); toast('Practice saved'); }
let tro = null;
function trend(sv, st) {
  tro?.disconnect(); const draw = () => {
    const w = sv.clientWidth, h = 170, v = st.map(s => s.v), step = Math.max(1, Math.ceil((Math.max(...v) - Math.min(...v) + 1) / 2)), lo = Math.floor(Math.min(...v) - .5), hi = lo + 2 * step + (lo + 2 * step < Math.max(...v) ? 2 : 0), X = i => 34 + i * (w - 80) / (st.length - 1), Y = y => 12 + (hi - y) * (h - 40) / (hi - lo), mid = (lo + hi) / 2;
    sv.innerHTML = [lo, mid, hi].map(y => `<path d="M34 ${Y(y)}H${w - 40}" stroke="#fff" opacity=".28"/><text x="26" y="${Y(y) + 4}" text-anchor="end">${y}</text>`).join('') + `<path d="M${st.map((s, i) => X(i) + ' ' + Y(s.v)).join('L')}" fill="none" stroke="#ffd60a" stroke-width="2.5" stroke-linejoin="round"/>` + `<circle cx="${X(st.length - 1)}" cy="${Y(v.at(-1))}" r="5" fill="#ffd60a"/><text x="${X(st.length - 1) + 9}" y="${Y(v.at(-1)) + 5}">${v.at(-1).toFixed(1)}</text><text x="34" y="${h - 4}">${nice(st[0].date).replace(/^\w+,? /, '')}</text><g id="tt" visibility="hidden"><path stroke="#fff"/><circle r="5" fill="#fff"/><text/></g>`;
    sv.onpointermove = e => { const i = Math.max(0, Math.min(st.length - 1, Math.round((e.offsetX - 34) / ((w - 80) / (st.length - 1))))), t = $('#tt', sv), right = X(i) > w * .6; t.setAttribute('visibility', 'visible'); $('path', t).setAttribute('d', `M${X(i)} 8V${h - 28}`); $('circle', t).setAttribute('cx', X(i)); $('circle', t).setAttribute('cy', Y(st[i].v)); const x = $('text', t); x.setAttribute('x', X(i) + (right ? -8 : 8)); x.setAttribute('text-anchor', right ? 'end' : 'start'); x.setAttribute('y', 10); x.textContent = `${st[i].v.toFixed(1)} on ${nice(st[i].date)}`; };
    sv.onpointerleave = () => $('#tt', sv).setAttribute('visibility', 'hidden');
  }; tro = new ResizeObserver(draw); tro.observe(sv);
}

/* ---------- dialogs ---------- */
const dlg = $('#dlg'), open = h => { dlg.innerHTML = h; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }, shut = () => dlg.open && dlg.close();
const val = i => $('#' + i)?.value.trim() ?? '', numv = i => { const v = parseFloat(val(i).replace(',', '.')); return isFinite(v) ? v : null; };
const holesOpt = n => n === 9 ? [['9', 'Nine holes'], ['9x2', '18 holes, twice round']] : n === 18 ? [['18', '18 holes'], ['f9', 'Front nine'], ['b9', 'Back nine']] : [['all', n + ' holes']];
const idxOf = (v, n) => v === 'f9' ? [...Array(9).keys()] : v === 'b9' ? [...Array(9).keys()].map(i => i + 9) : v === '9x2' ? [...Array(18).keys()].map(i => i % 9) : [...Array(n).keys()];
let ctx = {};
async function setup(id) {
  const c = byId[id], cards = await cardsFor(id), pr = profile(), h = myHcp(); ctx = { id, cards, daily: {}, games: new Set(['skins', 'match']) };
  open(`<form id="f-setup"><h2>${esc(c.name)}</h2>
  <div class="two"><label for="s-card">Scorecard<select id="s-card">${cards.map((k, i) => `<option value="${i}">${esc(k.name)} (par ${Golf.sum(k.par)})</option>`).join('')}</select></label><label for="s-holes">Holes<select id="s-holes"></select></label></div>
  <div class="two"><label for="s-sr">Scratch rating<input id="s-sr" inputmode="decimal" placeholder="e.g. 71"></label><label for="s-slope">Slope<input id="s-slope" inputmode="numeric" placeholder="e.g. 125"></label></div>
  <p class="sm dim">Both are printed on the club’s card for each set of tees. Leave them blank if you don’t have them.</p>
  <label for="s-date">Date<input id="s-date" type="date" value="${today()}" max="${today()}"></label>
  <div class="f" id="s-players"><div class="pl"><label for="s-n0">You<input id="s-n0" value="${esc(pr.name)}" placeholder="Your name"></label><label for="s-g0">GA<input id="s-g0" inputmode="decimal" value="${h.v ?? ''}" placeholder="–"></label><label for="s-d0">Daily<input id="s-d0" inputmode="numeric" placeholder="–"></label><span></span></div></div>
  <p class="sm dim">Daily Handicap is worked out from GA Handicap, rating and slope. Type over it if the club’s board says something else.</p>
  <div><button type="button" data-a="addp">Add a player</button></div>
  <div class="f" id="s-games" hidden></div>
  <label class="tick"><input id="s-comp" type="checkbox"><span>Competition round<br><span class="sm dim">Shows distances only. The Rules of Golf don’t allow wind, slope or club advice in competition.</span></span></label>
  ${social?.on() ? '<label class="tick"><input id="s-live" type="checkbox"><span>Score live with others<br><span class="sm dim">You get a code. Everyone who joins sees every score as it goes in.</span></span></label>' : ''}
  <p class="err" id="s-err" role="alert" hidden></p><div class="row"><button class="go grow">Start on hole 1</button><button type="button" data-a="shut">Cancel</button></div></form>`); syncSetup(true);
}
// Which games suit this many players, or one score for the whole team
function syncGames() {
  const el = $('#s-games'); if (!el) return; const n = $$('#s-players .pl').length, nm = i => esc(val('s-n' + i) || (i ? 'Player ' + (i + 1) : 'You')), team = Object.entries(Formats.TEAM).filter(([, t]) => t.share[n]), was = $('#s-team')?.value || '', pair = $('#s-pairs')?.value || '0'; el.hidden = n < 2; if (n < 2) { el.innerHTML = ''; return; }
  const t = team.some(x => x[0] === was) ? was : '', ids = Formats.forPlayers(n), needPairs = n === 4 && !t && ids.some(id => ctx.games.has(id) && ['nassau', 'fourball', 'vegas'].includes(id));
  el.innerHTML = `${team.length ? `<label for="s-team">How you’re playing<select id="s-team"><option value="">Everyone plays their own ball</option>${team.map(([k, v]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${v.n}</option>`).join('')}</select></label>` : ''}
  ${t ? `<p class="sm dim">${Formats.TEAM[t].how} Team handicap: <b id="s-th">–</b></p>` : `<span>Games</span><div class="chips">${ids.map(id => `<button type="button" data-a="game" data-v="${id}" aria-pressed="${ctx.games.has(id)}">${Formats.GAMES[id].n}</button>`).join('')}</div>${ids.filter(id => ctx.games.has(id)).map(id => `<p class="sm dim"><b>${Formats.GAMES[id].n}.</b> ${Formats.GAMES[id].how}</p>`).join('')}
  ${needPairs ? `<label for="s-pairs">Pairs<select id="s-pairs">${[[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]].map((p, i) => `<option value="${i}" ${+pair === i ? 'selected' : ''}>${nm(p[0])} & ${nm(p[1])} against ${nm(p[2])} & ${nm(p[3])}</option>`).join('')}</select></label>` : ''}
  <label class="tick"><input id="s-gross" type="checkbox" ${ctx.gross ? 'checked' : ''}><span>Play the games without handicaps</span></label>`}`; teamSay();
}
const dailies = () => $$('#s-players .pl').map((_, i) => numv('s-d' + i)), teamSay = () => { const e = $('#s-th'), h = e && Formats.teamHandicap(val('s-team'), dailies()); if (e) e.textContent = h ?? 'add everyone’s Daily Handicap'; };
const draftCard = () => { const k = clone(ctx.cards[+val('s-card')]); k.sr = numv('s-sr') || 0; k.slope = numv('s-slope') || 0; return k; };
function syncSetup(card) {
  const k = ctx.cards[+val('s-card')]; if (card) { $('#s-holes').innerHTML = holesOpt(k.par.length).map(o => `<option value="${o[0]}">${o[1]}</option>`).join(''); $('#s-sr').value = k.sr || ''; $('#s-slope').value = k.slope || ''; }
  const r = { card: draftCard(), idx: idxOf(val('s-holes'), k.par.length) }; $$('#s-players .pl').forEach((_, i) => { if (ctx.daily[i]) return; const d = Golf.dailyHandicap(numv('s-g' + i), r, profile().sex); $('#s-d' + i).value = d ?? ''; }); teamSay();
}
const badRating = k => k.slope && (k.slope < 55 || k.slope > 155) ? 'Slope is a number from 55 to 155.' : k.sr && (k.sr < 25 || k.sr > 85) ? 'Scratch rating is usually between 55 and 78 for 18 holes.' : '';
const say = (i, m) => { const e = $('#' + i); e.textContent = m; e.hidden = !m; return !!m; };
async function start() {
  const k = draftCard(); if (say('s-err', badRating(k) || (val('s-date') ? '' : 'Choose the date you are playing.'))) return;
  const c = byId[ctx.id]; if (k.sr || k.slope) { delete k.guess; saveCard(ctx.id, k); }
  const pl = $$('#s-players .pl').map((_, i) => ({ name: val('s-n' + i) || (i ? 'Player ' + (i + 1) : ''), ga: numv('s-g' + i), dh: numv('s-d' + i) == null ? null : Math.round(numv('s-d' + i)), s: [] })); Object.assign(pl[0], { p: [], f: [], b: [], x: [] });
  if (pl[0].name && pl[0].name !== profile().name) put('profile', { ...profile(), name: pl[0].name });
  const r = { id: uid(), t: Date.now(), date: val('s-date'), done: false, course: { id: c.id, name: c.name, st: c.st }, card: k, idx: idxOf(val('s-holes'), k.par.length), players: pl }, team = $('#s-team')?.value, share = $('#s-live')?.checked;
  if ($('#s-comp').checked) r.comp = true;
  if (team) { r.team = team; r.members = pl.map((p, i) => p.name || (i ? 'Player ' + (i + 1) : 'You')); r.players = [{ ...pl[0], name: (r.members.length > 2 ? r.members.slice(0, -1).join(', ') + ' & ' + r.members.at(-1) : r.members.join(' & ')).slice(0, 40), ga: null, dh: Formats.teamHandicap(team, dailies()) }]; }
  else if (pl.length > 1) { r.games = Formats.forPlayers(pl.length).filter(g => ctx.games.has(g)); if ($('#s-gross')?.checked) r.gross = true; const q = $('#s-pairs')?.value; if (pl.length === 4) r.sides = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]][+q || 0]; }
  saveRound(r); cur = r.id; H = 0; shut(); go('play'); if (share) social.share(r);
}
function addPlayer() { const n = $$('#s-players .pl').length; if (n > 3) return; $('#s-players').insertAdjacentHTML('beforeend', `<div class="pl"><label for="s-n${n}">Player ${n + 1}<input id="s-n${n}" placeholder="Name"></label><label for="s-g${n}">GA<input id="s-g${n}" inputmode="decimal" placeholder="–"></label><label for="s-d${n}">Daily<input id="s-d${n}" inputmode="numeric" placeholder="–"></label><button type="button" data-a="rmp" aria-label="Remove last player">×</button></div>`); $$('#s-players [data-a=rmp]').forEach((b, i, a) => b.style.visibility = i === a.length - 1 ? '' : 'hidden'); $('[data-a=addp]').hidden = n >= 3; syncGames(); $('#s-n' + n).focus(); }

async function past(id, r) {
  if (!id) return open(`<form id="f-find"><h2>Which course was it?</h2><label for="p-q">Search<input id="p-q" type="search" placeholder="Course, suburb or town" autocomplete="off"></label><ul class="list" id="p-list"></ul><button type="button" data-a="shut">Cancel</button></form>`), $('#p-q').focus();
  const c = byId[id] || r?.course, cards = r ? [r.card] : await cardsFor(id); ctx = { id, cards, edit: r?.id, course: c, daily: {} }; const k = cards[0];
  open(`<form id="f-past"><h2>${esc(c.name)}</h2><label for="s-date">Date played<input id="s-date" type="date" max="${today()}" value="${r?.date || ''}"></label>
  <div class="two"><label for="s-card">Scorecard<select id="s-card">${cards.map((k, i) => `<option value="${i}">${esc(k.name)}</option>`).join('')}</select></label><label for="s-holes">Holes<select id="s-holes">${holesOpt(k.par.length).map(o => `<option value="${o[0]}">${o[1]}</option>`).join('')}</select></label></div>
  <div class="two"><label for="p-total">Total score (gross)<input id="p-total" inputmode="numeric" placeholder="e.g. 92" value="${r?.total || ''}"></label><label for="p-par">Course par<input id="p-par" inputmode="numeric" value="${Golf.sum(k.par)}"></label></div>
  <div class="two"><label for="s-sr">Scratch rating<input id="s-sr" inputmode="decimal" placeholder="optional" value="${k.sr || ''}"></label><label for="s-slope">Slope<input id="s-slope" inputmode="numeric" placeholder="optional" value="${k.slope || ''}"></label></div>
  <p class="err" id="s-err" role="alert" hidden></p><div class="row"><button class="go grow">Save round</button>${r ? '' : '<button type="button" data-a="byhole">Enter hole by hole</button>'}<button type="button" data-a="shut">Cancel</button></div></form>`);
  if (r) $('#s-holes').value = r.idx.length === 18 ? (k.par.length === 9 ? '9x2' : '18') : r.idx[0] === 9 ? 'b9' : k.par.length === 9 ? '9' : 'f9';
}
function savePast(byHole) {
  let k = draftCard(); const n = k.par.length, idx = idxOf(val('s-holes'), n), tot = numv('p-total'), par = numv('p-par'), d = val('s-date');
  const m = !d ? 'Add the date you played.' : d > today() ? 'That date is in the future.' : badRating(k) || (byHole ? '' : !tot ? 'Add your total score.' : tot < idx.length * 2 || tot > idx.length * 15 ? `${tot} doesn’t look right for ${idx.length} holes.` : ''); if (say('s-err', m)) return;
  if (!byHole && !ctx.sure && idx.length === 9 && tot > 1.9 * Golf.sum(idx.map(i => k.par[i]))) { ctx.sure = 1; say('s-err', `${tot} is high for nine holes. If you played 18, change Holes above. Otherwise press Save again.`); return; }
  if (par && par !== Golf.sum(k.par) && k.guess && par >= n * 3 && par <= n * 5) { k = { ...Golf.defaultCard(n, par), id: k.id, g: k.g, sr: k.sr, slope: k.slope }; }
  if (k.sr || k.slope) { delete k.guess; saveCard(ctx.id, k); }
  const c = ctx.course, old = ctx.edit && S.docs['r_' + ctx.edit], h = myHcp(), r = { ...(old || {}), id: old?.id || uid(), t: old?.t || Date.now(), date: d, done: !byHole, course: { id: c.id, name: c.name, st: c.st }, card: k, idx };
  r.players = old?.players || [{ name: profile().name, ga: null, dh: byHole ? Golf.dailyHandicap(h.v, r, profile().sex) : null, s: [], p: [], f: [], b: [], x: [] }]; if (byHole) delete r.total; else r.total = Math.round(tot);
  saveRound(r); shut(); if (byHole) { cur = r.id; H = 0; go('play'); } else { go('round-' + r.id); changed(); toast('Round saved'); }
}
async function editCard(id, kid) {
  const cards = await cardsFor(id), c = byId[id], k = clone(cards.find(v => v.id === kid) || { id: '', g: [], ...Golf.defaultCard(c.h, c.par), name: 'New card' }); ctx = { id, k, own: (saved(id).cards || []).some(v => v.id === k.id) }; cardForm();
}
function cardForm() {
  const k = ctx.k, n = k.par.length;
  open(`<form id="f-card"><h2>${esc(byId[ctx.id].name)}</h2><div class="two"><label for="k-name">Card name<input id="k-name" value="${esc(k.name)}" placeholder="White tees"></label><label for="k-n">Holes<select id="k-n">${[...new Set([9, 18, n])].sort((a, b) => a - b).map(v => `<option ${v === n ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
  <div class="two"><label for="k-sr">Scratch rating<input id="k-sr" inputmode="decimal" value="${k.sr || ''}"></label><label for="k-slope">Slope<input id="k-slope" inputmode="numeric" value="${k.slope || ''}"></label></div>
  <table class="ct"><thead><tr><th>Hole</th><th>Par</th><th>Index</th><th>Metres</th></tr></thead><tbody>${k.par.map((p, i) => `<tr><td><b>${i + 1}</b></td><td><select id="k-p${i}" aria-label="Par, hole ${i + 1}">${[3, 4, 5, 6].map(v => `<option ${v === p ? 'selected' : ''}>${v}</option>`).join('')}</select></td><td><input id="k-s${i}" inputmode="numeric" value="${k.si[i] || ''}" aria-label="Index, hole ${i + 1}"></td><td><input id="k-m${i}" inputmode="numeric" value="${k.m?.[i] || ''}" aria-label="Metres, hole ${i + 1}"></td></tr>`).join('')}</tbody></table>
  <p class="num"><b>Par <span id="k-tot">${Golf.sum(k.par)}</span></b></p><p class="err" id="s-err" role="alert" hidden></p><div class="row"><button class="go grow">Save card</button>${ctx.own ? '<button type="button" class="bad" data-a="delcard">Delete card</button>' : ''}<button type="button" data-a="shut">Cancel</button></div></form>`);
}
function readCard() { const k = ctx.k; k.name = val('k-name') || 'My card'; k.sr = numv('k-sr') || 0; k.slope = Math.round(numv('k-slope') || 0); k.par = k.par.map((_, i) => +val('k-p' + i)); k.si = k.par.map((_, i) => numv('k-s' + i) || 0); k.m = k.par.map((_, i) => Math.round(numv('k-m' + i) || 0)); return k; }
function settings() {
  const p = profile(), n = done().length, w = Object.keys(S.dirty).length, st = S.col ? w ? `Saving ${w} ${w === 1 ? 'change' : 'changes'} to your account` : 'Saved to your account, and on this device' : S.state === 'waiting' ? 'Saved on this device. Waiting to reach your account' : S.state === 'full' ? 'Your storage is full. Copy a backup, then delete old rounds' : 'Saved in this browser only, so keep a backup';
  open(`<form id="f-set"><h2>Settings</h2><label for="p-name">Your name<input id="p-name" value="${esc(p.name)}" autocomplete="name"></label>
  <div class="two"><label for="p-ga">Official GA Handicap<input id="p-ga" inputmode="decimal" value="${esc(p.ga)}" placeholder="Leave blank to use the estimate"></label><label for="p-sex">Daily Handicap factor<select id="p-sex"><option value="m" ${p.sex !== 'w' ? 'selected' : ''}>Men (0.9986)</option><option value="w" ${p.sex === 'w' ? 'selected' : ''}>Women (1.0483)</option></select></label></div>
  <p class="err" id="s-err" role="alert" hidden></p><button class="go">Save</button>
  <h2>Backup</h2><p class="sm">${st}. ${n} finished ${n === 1 ? 'round' : 'rounds'}.</p>
  <div class="row"><button type="button" data-a="csv">Scores as a spreadsheet (CSV)</button><button type="button" data-a="json">Full backup</button></div>
  <label for="p-file">Restore a full backup<input id="p-file" type="file" accept=".json,application/json"></label>
  <div><button type="button" data-a="shut">Close</button></div></form>`);
}
const csv = () => { const q = v => { v = String(v ?? ''); if (/^[=+@\t\r]|^-(?!\d)/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }; return [['Date', 'Course', 'State', 'Card', 'Holes', 'Par', 'Scratch rating', 'Slope', 'Gross', 'To par', 'Daily Handicap', 'Stableford', 'Putts', ...Array.from({ length: 18 }, (_, i) => 'H' + (i + 1)), 'Notes'], ...done().map(r => { const p = r.players[0], t = Golf.tally(r, p); return [r.date, r.course.name, r.course.st, r.card.name, r.idx.length, t.par, r.card.sr || '', r.card.slope || '', t.gross, t.to, p.dh, p.dh != null ? t.pts : '', p.p?.some(v => v != null) ? Golf.sum(p.p) : '', ...Array.from({ length: 18 }, (_, i) => p.s?.[i] < 0 ? 'P' : p.s?.[i] || ''), r.notes]; })].map(a => a.map(q).join(',')).join('\n'); };
async function save(name, data, type) {
  try { const d = await window.claude?.use?.('downloads'); if (d) { await d.save({ filename: name, data }); return; } } catch (e) { return toast('Not downloaded'); }
  if (window === window.top) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return; }
  try { await navigator.clipboard.writeText(data); toast('Copied. Paste it into a file to keep it'); } catch { toast('This view cannot save files'); }
}
async function restore(f) {
  let v; try { v = JSON.parse(await f.text()); } catch {}
  if (v?.app !== KEY || typeof v.docs !== 'object') return say('s-err', 'That file is not a backup from this app.');
  let n = 0; for (const [id, d] of Object.entries(v.docs)) { if (!/^(r_|c_|x_|p_)[\w-]+$|^(profile|bag)$/.test(id) || typeof d !== 'object' || !d) continue; if (/^r_/.test(id) && !(d.card?.par && d.players?.[0] && Array.isArray(d.idx) && /^\d{4}-\d\d-\d\d$/.test(d.date))) continue; if (S.docs[id] && S.docs[id].u >= d.u) continue; S.docs[id] = d; S.dirty[id] = 1; n++; }
  keep(); flushAll(); shut(); changed(); toast(n ? `Restored ${n} ${n === 1 ? 'item' : 'items'}` : 'Everything in that backup is already here');
}
let tt, tAt = 0; function toast(m, undo) { const t = $('#toast'); tAt = Date.now(); t.innerHTML = `<span>${esc(m)}</span>${undo ? '<button>Undo</button>' : ''}`; t.hidden = false; t.style.paddingRight = undo ? '' : '16px'; if (undo) $('button', t).onclick = () => { undo(); t.hidden = true; }; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, undo ? 8000 : 3500); }

/* ---------- actions ---------- */
const A = {
  settings, shut, setup: b => setup(b.dataset.id), past: b => past(b.dataset.id), addp: addPlayer, rmp: b => { b.closest('.pl').remove(); const a = $$('#s-players [data-a=rmp]'); if (a.length) a.at(-1).style.visibility = ''; $('[data-a=addp]').hidden = false; syncGames(); }, byhole: () => savePast(true),
  zin: () => { me.list = false; atlas.zoom(2); atlas.draw(); list(); }, zout: () => { me.list = false; atlas.zoom(.5); atlas.draw(); list(); }, czin: () => { cView?.zoom(1.7); cView?.draw(); }, czout: () => { cView?.zoom(1 / 1.7); cView?.draw(); }, hzin: () => { hView?.zoom(1.6); hView?.draw(); }, hzout: () => { hView?.zoom(1 / 1.6); hView?.draw(); },
  more: () => { F.n += 60; list(); },
  near: () => { F.q = $('#q').value = ''; F.st = ''; findMe(true); },
  wish: b => { const d = clone(saved(b.dataset.id)); d.fav = !d.fav; put('c_' + b.dataset.id, d); changed(); }, card: b => editCard(b.dataset.id, b.dataset.k),
  delcard: () => { const d = clone(saved(ctx.id)), old = clone(d), id = ctx.id; d.cards = d.cards.filter(k => k.id !== ctx.k.id); put('c_' + id, d); shut(); changed(); toast('Card deleted', () => { put('c_' + id, old); changed(); }); },
  addcourse: () => { open(`<form id="f-add"><h2>Add a missing course</h2><label for="a-name">Course name<input id="a-name" value="${esc(F.q)}"></label><div class="two"><label for="a-sub">Suburb or town<input id="a-sub"></label><label for="a-st">State<select id="a-st">${STATES.map(s => `<option ${s === F.st ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div><div class="two"><label for="a-h">Holes<select id="a-h"><option>18</option><option>9</option></select></label><label for="a-par">Par<input id="a-par" inputmode="numeric" placeholder="72"></label></div>${atlas.home ? '' : '<label class="row" style="display:flex"><input id="a-here" type="checkbox" style="width:22px;min-height:22px"> Pin it at the centre of the map</label>'}<p class="err" id="s-err" role="alert" hidden></p><div class="row"><button class="go grow">Add course</button><button type="button" data-a="shut">Cancel</button></div></form>`); },
  delcourse: b => { const id = b.dataset.id, d = S.docs[id]; drop(id); custom(); go('courses'); changed(); toast('Course removed', () => { put(id, d); custom(); changed(); }); },
  resume: b => { cur = b.dataset.id; const r = R(); H = Math.max(0, r.idx.findIndex((_, k) => !r.players[0].s[k])); go('play'); },
  ok: () => change(() => {}), hole: b => { const r0 = R(); if (r0 && 'take' in b.dataset) { Fill.take(r0); if (r0.players[0].q?.[H]) { r0.players[0].q[H] = 0; saveRound(r0); } } H = +b.dataset.v; play(); $('#main').scrollTop = 0; },
  score: b => change((r, p) => { const v = +b.dataset.v; setAt(p, 's', H, p.s[H] === v ? null : v); }), putts: b => change((r, p) => { const v = +b.dataset.v; setAt(p, 'p', H, p.p?.[H] === v ? null : v); }), fw: b => change((r, p) => { const v = +b.dataset.v; setAt(p, 'f', H, p.f?.[H] === v ? null : v); }), bunk: () => change((r, p) => setAt(p, 'b', H, p.b?.[H] ? 0 : 1)), pen: b => change((r, p) => setAt(p, 'x', H, Math.max(0, (p.x?.[H] || 0) + +b.dataset.v))),
  mate: b => change(r => { const q = r.players[+b.dataset.i], pr = Golf.parOf(r)[H], s = q.s[H]; setAt(q, 's', H, s > 0 ? (s + +b.dataset.v || null) : +b.dataset.v > 0 ? pr : pr - 1); }),
  par: () => { change(r => { const i = r.idx[H]; r.card.par[i] = r.card.par[i] >= 5 ? 3 : r.card.par[i] + 1; }); linkCard(R()); },
  si: () => { const r = R(), i = r.idx[H]; open(`<form id="f-si"><h2>Hole ${label(r, H)}</h2><label for="i-si">Stroke index on the club card<input id="i-si" inputmode="numeric" value="${r.card.si[i] || ''}"></label><label for="i-m">Length in metres<input id="i-m" inputmode="numeric" value="${r.card.m?.[i] || ''}"></label><p class="err" id="s-err" role="alert" hidden></p><div class="row"><button class="go grow">Save</button><button type="button" data-a="shut">Cancel</button></div></form>`); },
  pm: b => { pm = b.dataset.v; try { localStorage.setItem('golf-pm', pm); } catch {} play(); },
  tap: b => { K.tap = K.tap === b.dataset.v ? 'target' : b.dataset.v; cad(); }, cmore: () => { more = !more; cad(); }, arcs: () => { arcs = !arcs; pref('golf-arcs', arcs); cad(); }, photo: () => { photo = !photo; pref('golf-photo', photo); cView?.draw(); if (K.g) cad(); }, gzoom: () => { K.zg = !K.zg; frame(); cad(); }, notarget: () => { K.target = null; cad(); }, lie: b => { K.lie = b.dataset.v; cad(); }, adj: b => { K.adj = Math.max(-60, Math.min(60, K.adj + +b.dataset.v)); cad(); }, pnl: () => { K.pn = !K.pn; cad(); }, regps: () => { K.manual = false; K.stand = K.gps; K.lie = null; K.target = null; cad(); },
  log: () => { const o = plan(), c = K.club ?? o.sug?.club.id ?? ''; if (!o.d) return; if (o.lie === 'tee' && !o.sh.length && K.stand && K.green && !K.line) setTee(K.stand); const aim = K.target || K.aim || K.green?.c; logShot({ l: o.lie, d: Math.round(o.d), c, ...(K.stand && K.green ? { x: K.stand[0], y: K.stand[1], a: aim.map(Math.round) } : {}) }); const { key, g, green, gps, manual, lay, line, tee } = K, at = gps && !manual ? gps : null; fresh({ key, g, green, gps, lay, line, tee, stand: at, tap: K.g && !at ? 'ball' : 'target' }); cad(); },
  putt: b => { logShot({ l: 'green', d: +b.dataset.v }); K.pn = false; K.lie = 'green'; cad(); }, holed: holeOut, unshot: b => { const r = R(), p = r.players[0]; p.sh[H].splice(+b.dataset.v, 1); saveRound(r); play(); },
  fp: b => change((r, p) => { const v = +b.dataset.v; setAt(p, 'fp', H, p.fp?.[H] === v ? null : v); }),
  fillbag: () => { const c = bag(); if (!c.some(k => k.d > 0)) return toast('Enter at least one distance first'); saveBag(Caddie.fill(c)); bagView(); }, addclub: () => { saveBag([...bag(), { id: uid(), n: 'New club', d: 0 }]); bagView(); $('#b-n' + (bag().length - 1)).select(); }, useavg: b => { const c = clone(bag()), k = c[+b.dataset.v]; k.d = +b.dataset.d; delete k.est; saveBag(c); bagView(); },
  rmclub: b => { const old = clone(bag()), c = clone(old), [k] = c.splice(+b.dataset.v, 1); saveBag(c); bagView(); toast(k.n + ' removed', () => { saveBag(old); bagView(); }); },
  span: b => { span = +b.dataset.v; statsView(); },
  game: b => { const v = b.dataset.v; ctx.games.has(v) ? ctx.games.delete(v) : ctx.games.add(v); syncGames(); $(`#s-games [data-v="${v}"]`)?.focus(); },
  wolf: b => change(r => { r.wolf ||= []; for (let j = 0; j < H; j++) r.wolf[j] ??= null; r.wolf[H] = r.wolf[H] === +b.dataset.v ? null : +b.dataset.v; }),
  dot: b => change(r => { const i = +b.dataset.v, d = b.dataset.d; r.dots ||= []; for (let j = 0; j <= H; j++) r.dots[j] ||= []; const a = r.dots[H], k = a.findIndex(x => x[0] === i && x[1] === d), solo = d === 'ctp' || d === 'long'; if (k >= 0) a.splice(k, 1); else r.dots[H] = [...a.filter(x => !(solo && x[1] === d)), [i, d]]; }),
  track: () => { Track.on = !Track.on; Fill.shown = 0; pref('golf-track', Track.on); if (!Track.on) Track.at = {}; play(); if (Track.on) toast('Following your round. Keep the app open'); }, pocket, point,
  joinform: () => social?.joinForm(), practice: () => practice(), delprac: b => { const id = b.dataset.id, d = S.docs[id]; drop(id); statsView(); toast('Practice removed', () => { put(id, d); statsView(); }); },
  finish: () => { const r = R(); if (!A.sure) Fill.take(r); const n = r.idx.filter((_, k) => !r.players[0].s[k]).length, un = r.idx.map((_, k) => k).filter(k => r.players[0].q?.[k]); if (un.length && !A.sure) { A.sure = 1; setTimeout(() => A.sure = 0, 8000); H = un[0]; play(); return toast(`${un.length === 1 ? 'Hole ' + label(r, un[0]) + ' was' : 'Holes ' + un.map(k => label(r, k)).join(', ') + ' were'} filled in for you. Check ${un.length === 1 ? 'it' : 'them'}, or tap Finish and save again`); } if (n && !A.sure) { A.sure = 1; setTimeout(() => A.sure = 0, 5000); return toast(n === r.idx.length ? 'No scores entered yet' : `${n} ${n === 1 ? 'hole has' : 'holes have'} no score. Tap Finish again to save anyway`); } if (n === r.idx.length) return toast('No scores entered yet'); A.sure = 0; r.done = true; delete r.old; delete r.players[0].q; delete r.players[0].tm; saveRound(r); social?.finished(r); cur = null; if (gpsWatch != null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; } go('round-' + r.id); changed(); },
  edit: b => { const r = S.docs['r_' + b.dataset.id]; if (r.total) return past(r.course.id, r); r.done = false; r.old = 1; // nothing is guessed or tracked into a round that was already finished
    saveRound(r); cur = r.id; H = 0; go('play'); changed(); },
  del: b => { const k = 'r_' + b.dataset.id, r = S.docs[k]; drop(k); if (cur === r.id) cur = null; go(r.done ? 'rounds' : 'play'); changed(); toast(r.done ? 'Round deleted' : 'Round discarded', () => { put(k, r); changed(); }); },
  copy: async b => { const r = S.docs['r_' + b.dataset.id], t = Golf.tally(r, r.players[0]); try { await navigator.clipboard.writeText(`${r.course.name}, ${nice(r.date)}: ${t.gross} (${sg(t.to)})${r.players[0].dh != null && t.pts != null ? `, ${t.pts} Stableford points off ${r.players[0].dh}` : ''}${r.players.slice(1).map(p => { const q = Golf.tally(r, p); return `\n${p.name}: ${q.gross} (${sg(q.to)})`; }).join('')}`); toast('Copied'); } catch { toast('Copying is blocked in this view'); } },
  csv: () => save('golf-scores.csv', '\ufeff' + csv(), 'text/csv'), json: () => save(`golf-atlas-backup-${today()}.json`, JSON.stringify({ app: KEY, saved: new Date().toISOString(), docs: S.docs }), 'application/json')
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) (A[b.dataset.a] || social?.A[b.dataset.a])?.(b); if (e.target === dlg) shut(); });
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target.id;
  if (f === 'f-prac') savePractice(); social?.submit(f);
  if (f === 'f-setup') start(); if (f === 'f-past') savePast(false);
  if (f === 'f-card') { const k = readCard(), n = k.par.length, s = k.si.filter(Boolean), m = badRating(k) || (new Set(s).size !== s.length ? 'Two holes share the same index. Each needs its own.' : s.some(v => v < 1 || v > 18) ? 'Index runs from 1 to 18.' : ''); if (say('s-err', m)) return; delete k.guess; delete k.map; k.g = (k.g || []).slice(0, n); saveCard(ctx.id, k); shut(); changed(); toast('Card saved'); }
  if (f === 'f-si') { const v = numv('i-si'), n = Math.round(numv('i-m') || 0); if (say('s-err', !v || v < 1 || v > 18 || v % 1 ? 'Index is a whole number from 1 to 18.' : '')) return; change(r => { const i = r.idx[H], j = r.card.si.indexOf(v); if (j >= 0 && j !== i) r.card.si[j] = r.card.si[i]; r.card.si[i] = v; r.card.m ||= []; r.card.m[i] = n; }); linkCard(R()); shut(); }
  if (f === 'f-set') { const g = val('p-ga'), v = numv('p-ga'); if (say('s-err', g && (v == null || v < -10 || v > 54) ? 'A GA Handicap runs up to 54. Enter a plus handicap with a minus sign.' : '')) return; put('profile', { ...profile(), name: val('p-name'), sex: val('p-sex'), ga: g ? v : '' }); shut(); changed(); toast('Saved'); }
  if (f === 'f-add') { const n = val('a-name'); if (say('s-err', n ? '' : 'Give the course a name.')) return; const id = 'x_' + uid(), at = $('#a-here')?.checked; put(id, { name: n, sub: val('a-sub'), st: val('a-st'), h: +val('a-h'), par: numv('a-par') || 0, ...(at ? { lon: atlas.x * 180 / Math.PI, lat: (2 * Math.atan(Math.exp(-atlas.y)) - Math.PI / 2) * 180 / Math.PI } : {}) }); custom(); shut(); changed(); go('course-' + id); }
});
document.addEventListener('input', e => {
  const i = e.target.id;
  if (i === 'q') { F.q = e.target.value; F.n = 40; list(); }
  if (i === 'p-q') { const w = norm(e.target.value).split(' ').filter(Boolean); $('#p-list').innerHTML = w.length ? C.filter(c => w.every(t => c.q.includes(' ' + t))).slice(0, 8).map(c => `<li><button type="button" class="item" style="width:100%;border:0;text-align:left;justify-content:flex-start;background:none" data-a="past" data-id="${esc(c.id)}"><span class="grow"><b>${esc(c.name)}</b><span class="sm dim">${esc(where(c))}</span></span></button></li>`).join('') : ''; }
  if (/^s-d\d/.test(i)) { ctx.daily[i.slice(3)] = e.target.value !== ''; teamSay(); } if (/^s-(g\d|sr|slope)/.test(i) && $('#f-setup')) syncSetup(); if (/^k-p\d/.test(i)) $('#k-tot').textContent = Golf.sum(ctx.k.par.map((_, j) => +val('k-p' + j)));
});
document.addEventListener('change', e => {
  const i = e.target.id; if ($('#f-setup')) { if (i === 's-card') syncSetup(true); if (i === 's-holes') syncSetup(); if (i === 's-gross') ctx.gross = e.target.checked; if (i === 's-team' || /^s-n\d/.test(i)) syncGames(); }
  if (i === 'hn') { const r = R(), ci = r?.idx[H]; if (r) { const d = clone(saved(r.course.id)); d.cards ||= []; d.hn ||= []; for (let j = 0; j <= ci; j++) d.hn[j] ??= ''; d.hn[ci] = e.target.value.trim().slice(0, 200); put('c_' + r.course.id, d); toast('Note saved'); } }
  if (i === 'sp-c') { spreadOf = e.target.value; statsView(); $('#sp-c')?.focus(); }
  const bc = i.match(/^b-([nd])(\d+)$/); if (bc) { const c = clone(bag()), k = c[+bc[2]], v = e.target.value.trim(); if (bc[1] === 'n') k.n = v || k.n; else { const m = Math.round(parseFloat(v)); if (v && !(m >= 5 && m <= 350)) { toast('Use a distance from 5 to 350 metres'); e.target.value = k.d || ''; return; } k.d = m || 0; delete k.est; } saveBag(c); }
  if (i === 'f-st') { F.st = e.target.value; me.list = false; F.n = 40; sel = null; pop(); list(); toState(); } if (i === 'f-kind') { F.kind = e.target.value; F.n = 40; list(); }
  if (i === 'vs') { put('profile', { ...profile(), vs: e.target.value }); show(); $('#vs')?.focus(); }
  if (i === 'cad-c') K.club = e.target.value; if (i === 'cad-d') { const v = parseFloat(e.target.value); K.man = v > 0 ? v : null; e.target.blur(); cad(); }
  if (i === 'k-n') { const k = readCard(), n = +e.target.value, d = Golf.defaultCard(n); k.par = d.par.map((p, j) => k.par[j] || p); k.si = n > k.si.length ? d.si : k.si.slice(0, n); k.m = d.m.map((_, j) => k.m[j] || 0); cardForm(); }
  if (i === 'p-file' && e.target.files[0]) restore(e.target.files[0]);
  if (i === 'notes') { const r = S.docs['r_' + e.target.dataset.id]; if (r && r.notes !== e.target.value) { r.notes = e.target.value; saveRound(r); toast('Note saved'); } }
});

/* ---------- views ---------- */
const route = () => { const h = location.hash.slice(1) || 'courses', m = h.match(/^(course|round|join|add)-(.+)$/); return m ? [m[1], m[2]] : [['courses', 'play', 'rounds', 'stats', 'bag', 'friends'].includes(h) ? h : 'courses']; };
const go = h => { if (location.hash.slice(1) === h) show(); else location.hash = h; };
social = Social({ $, $$, S, esc, put, toast, open, shut, say, val, numv, uid, today, nice, sg, clone, go, show, change, changed, play, route, profile, myHcp, done, rounds, label, names, saveRound, bag, R, dlg, Track,
  take: r => { put('r_' + r.id, r); }, use: r => { cur = r.id; H = Math.max(0, r.idx.findIndex((_, k) => !r.players[0].s[k])); }, find: id => rounds().find(r => r.live?.id === id), view: () => $('#v-friends'), busy: () => document.activeElement?.matches?.('input,textarea,select') });
let last = '';
function show() {
  let [v, id] = route(); if (v === 'join' || v === 'add') { social?.link(v, id); v = 'friends'; id = null; } $$('main>section').forEach(s => s.hidden = s.id !== 'v-' + v);
  const tab = { course: 'courses', round: 'rounds' }[v] || v; $$('nav a').forEach(a => a.getAttribute('href') === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (v + (id || '') !== last && Date.now() - tAt > 500) $('#toast').hidden = true;
  if (v !== 'play' && gpsWatch != null && !(Track.on && R())) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
  ({ courses: () => { here(); chips(); list(); atlas.size(); }, course: () => course(id), play, rounds: roundsView, round: () => round(id), stats: statsView, bag: bagView, friends: () => social?.view() })[v]();
  const k = v + (id || ''); if (k !== last) $('#main').scrollTop = 0; last = k;
}
function changed() {
  const n = new Set(done().map(r => r.course.id)); playedSet = n; wish = new Set(Object.entries(S.docs).filter(([k, d]) => k.startsWith('c_') && d.fav).map(([k]) => k.slice(2)));
  if (BASE.length) custom(); const f = document.activeElement; if ((f && f.id === 'notes') || lift) return; show();
}
addEventListener('hashchange', () => { shut(); show(); });
const themed = new MutationObserver(() => { paints(); atlas.draw(); }); themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { paints(); atlas.draw(); });
document.fonts?.ready.then(() => atlas.draw());
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ h: location.hash, cur, H, F: { q: F.q, st: F.st, kind: F.kind }, form: dlg.open ? $$('input:not([type=file]),select,textarea', dlg).map(e => [e.id, e.value]) : null, dlg: dlg.open ? dlg.firstElementChild?.id : null, cx: dlg.open ? ctx : null }));
async function boot(d) {
  if (d?.F) { Object.assign(F, d.F); cur = d.cur; H = d.H | 0; $('#q').value = F.q; }
  paints(); atlas.fit(HOME); changed(); connect(); social.boot();
  try { const [a, b] = await Promise.all(['data/courses.json', 'data/aus.json'].map(u => fetch(u).then(r => r.ok ? r.json() : Promise.reject()))); BASE = a.map(shape); AUS = b.map(([s, r]) => [s, r.map(p => p.map((v, i) => i % 2 ? my(v) : mx(v)))]); } catch { failed = true; }
  custom(); changed(); if (F.st) toState(); findMe();
  if (d?.dlg && d.form) { const id = d.cx?.id; if (d.dlg === 'f-setup' && byId[id]) { await setup(id); d.form.filter(x => /^s-n[1-3]/.test(x[0])).forEach(addPlayer); } else if (d.dlg === 'f-past' && byId[id]) await past(id, d.cx.edit && S.docs['r_' + d.cx.edit]); else if (d.dlg === 'f-card' && byId[id]) { ctx = d.cx; cardForm(); } else if (d.dlg === 'f-set') settings(); else if (d.dlg === 'f-add') A.addcourse(); else return; d.form.forEach(([i, v]) => { const e = $('#' + i, dlg); if (e) e.value = v; }); }
}
hot?.ready ? hot.ready(boot) : boot(hot?.data);
if (window === window.top && 'serviceWorker' in navigator && location.protocol === 'https:' && !window.claude) {
  // Load a new version of the app as soon as it has arrived, but not over the top of a round in progress
  if (navigator.serviceWorker.controller) { let done = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!done && !location.hash.startsWith('#play')) { done = true; location.reload(); } }); }
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}
}
