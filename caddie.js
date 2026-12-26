// Strokes gained and club advice. No page code here, so it can be tested on its own (see test.js).
// Expected strokes: Mark Broadie's published PGA Tour tables. Strokes lost at each handicap: his amateur data.
// Both as compiled in github.com/shottogolf/strokes-gained (MIT, (c) 2026 Shotto).
const SG = (() => {
  const T = {
    yd: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400, 420, 440, 460, 480, 500, 520, 540, 560, 580, 600],
    fairway: [2.18, 2.4, 2.52, 2.6, 2.66, 2.7, 2.72, 2.75, 2.77, 2.8, 2.85, 2.91, 2.98, 3.08, 3.19, 3.32, 3.45, 3.58, 3.69, 3.78, 3.84, 3.88, 3.95, 4.03, 4.11, 4.19, 4.27, 4.34, 4.42, 4.5, 4.58, 4.66, 4.74, 4.82, 4.89],
    rough: [2.34, 2.59, 2.7, 2.78, 2.87, 2.91, 2.93, 2.96, 2.99, 3.02, 3.08, 3.15, 3.23, 3.31, 3.42, 3.53, 3.64, 3.74, 3.83, 3.9, 3.95, 4.02, 4.11, 4.21, 4.3, 4.4, 4.49, 4.58, 4.68, 4.77, 4.87, 4.96, 5.06, 5.15, 5.25],
    sand: [2.43, 2.53, 2.66, 2.82, 2.92, 3.15, 3.21, 3.24, 3.24, 3.23, 3.21, 3.22, 3.28, 3.4, 3.55, 3.7, 3.84, 3.93, 4, 4.04, 4.12, 4.26, 4.41, 4.55, 4.69, 4.83, 4.97, 5.11, 5.25, 5.4, 5.54, 5.68, 5.82, 5.96, 6.1],
    recovery: [3.45, 3.51, 3.57, 3.71, 3.79, 3.83, 3.84, 3.84, 3.82, 3.8, 3.78, 3.8, 3.81, 3.82, 3.87, 3.92, 3.97, 4.03, 4.1, 4.2, 4.31, 4.44, 4.56, 4.66, 4.75, 4.84, 4.94, 5.03, 5.13, 5.22, 5.32, 5.41, 5.51, 5.6, 5.7],
    ty: [100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400, 420, 440, 460, 480, 500, 520, 540, 560, 580, 600],
    tee: [2.92, 2.99, 2.97, 2.99, 3.05, 3.12, 3.17, 3.25, 3.45, 3.65, 3.71, 3.79, 3.86, 3.92, 3.96, 3.99, 4.02, 4.08, 4.17, 4.28, 4.41, 4.54, 4.65, 4.74, 4.79, 4.82],
    pf: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30, 40, 50, 60, 90],
    putt: [1.001, 1.009, 1.04, 1.13, 1.23, 1.34, 1.42, 1.5, 1.56, 1.61, 1.78, 1.87, 1.98, 2.06, 2.13, 2.2, 2.4]
  };
  // Strokes a round against a scratch golfer, by handicap; and what the average Tour player gains on scratch
  const H = [0, 5, 17, 30], LEVEL = { long: [0, -2.2, -9.3, -17.5], short: [0, -1, -4, -8.4], putt: [0, -.8, -2.3, -5.1] }, TOUR = { long: 3.7, short: 1.05, putt: .65 };
  // The source gives one long-game number. Broadie's Tour split of driving to approach is about 28:40, so 0.41 goes to the tee
  const TEE = .41, YD = 1 / .9144, FT = 1 / .3048;
  const ip = (x, xs, ys) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys.at(-1); };
  const expected = (lie, m) => lie === 'green' ? ip(m * FT, T.pf, T.putt) : lie === 'tee' && m * YD >= 100 ? ip(m * YD, T.ty, T.tee) : ip(m * YD, T.yd, T[lie === 'tee' ? 'fairway' : lie] || T.rough);
  // Broadie's groups: long game beyond 100 yards, short game inside it
  const CATS = [['tee', 'Off the tee'], ['app', 'Approach'], ['short', 'Short game'], ['putt', 'Putting']], SHORT = 91.44;
  const cat = (par, i, s) => s.l === 'green' ? 'putt' : i === 0 && par > 3 ? 'tee' : s.d > SHORT ? 'app' : 'short';
  const usable = (sh, score) => !!sh?.length && score > 0 && sh.every(s => s.d > 0) && sh.length + sh.reduce((t, s) => t + (s.pn || 0), 0) === score;
  // One hole against the Tour average. Full detail with logged shots; otherwise whatever length and first putt allow
  function hole({ par, len, score, putts, fp, sh }) {
    const o = { cat: {}, total: null, shots: null };
    if (!(score > 0)) return o;
    if (usable(sh, score)) {
      o.shots = sh.map((s, i) => { const n = sh[i + 1], v = expected(s.l, s.d) - (n ? expected(n.l, n.d) : 0) - 1 - (s.pn || 0), c = cat(par, i, s); o.cat[c] = (o.cat[c] || 0) + v; return { v, c }; });
      o.total = o.shots.reduce((t, s) => t + s.v, 0); return o;
    }
    if (len > 50) o.total = expected('tee', len) - score;
    if (fp > 0 && putts > 0) o.cat.putt = expected('green', fp) - putts;
    return o;
  }
  // How much better the Tour average is than the chosen level, per 18 holes. h === null means compare with the Tour itself
  function shift(h) {
    if (h == null) return { tee: 0, app: 0, short: 0, putt: 0, total: 0 };
    const v = k => TOUR[k] - ip(Math.max(0, h), H, LEVEL[k]), o = { tee: v('long') * TEE, app: v('long') * (1 - TEE), short: v('short'), putt: v('putt') };
    return { ...o, total: o.tee + o.app + o.short + o.putt };
  }
  // Many holes, each scaled to 18. Tee shots only happen on par fours and fives, so they scale to 14
  function summary(holes, h) {
    const s = shift(h), t = {}, n = { tee: 0, app: 0, short: 0, putt: 0, total: 0 };
    for (const x of holes) {
      const r = hole(x); if (r.total != null) { n.total++; t.total = (t.total || 0) + r.total; }
      if (r.shots) { n.app++; n.short++; n.putt++; if (x.par > 3) n.tee++; for (const c in r.cat) t[c] = (t[c] || 0) + r.cat[c]; }
      else if (r.cat.putt != null) { n.putt++; t.putt = (t.putt || 0) + r.cat.putt; }
    }
    const o = { n }; for (const k in n) o[k] = n[k] ? (t[k] || 0) / n[k] * (k === 'tee' ? 14 : 18) + s[k] : null;
    return o;
  }
  return { expected, hole, shift, summary, usable, cat, CATS };
})();

const Caddie = (() => {
  const LIES = { tee: 1, fairway: 1, rough: .92, sand: .9, recovery: .85 };
  const kind = n => /putter/i.test(n) ? 'p' : /driver/i.test(n) ? 'd' : /wood|hybrid|\bhyb\b|rescue|\b\d ?[wh]\b/i.test(n) ? 'w' : 'i';
  // Typical spacing between clubs in metres. Only the ratios matter: they fill gaps between distances the player has entered
  const SET = [['Driver', 210], ['3 wood', 195], ['5 wood', 183], ['4 hybrid', 172], ['5 iron', 160], ['6 iron', 150], ['7 iron', 140], ['8 iron', 129], ['9 iron', 118], ['Pitching wedge', 106], ['Gap wedge', 94], ['Sand wedge', 80], ['Lob wedge', 66]];
  // The same for clubs people name themselves: 3 Hybrid, 4h, 7W, PW, 56 degree
  const TYP = Object.fromEntries(SET.map(([n, d]) => [n.toLowerCase(), d])), MORE = { w: { 2: 202, 3: 195, 4: 189, 5: 183, 7: 172, 9: 161 }, h: { 2: 192, 3: 182, 4: 172, 5: 162, 6: 152, 7: 142 }, i: { 1: 197, 2: 188, 3: 179, 4: 170, 5: 160, 6: 150, 7: 140, 8: 129, 9: 118 } };
  const typ = name => {
    const n = String(name).toLowerCase().replace(/[-_.]/g, ' ').replace(/\s+/g, ' ').trim(); if (TYP[n]) return TYP[n];
    if (/putter|chipper/.test(n)) return 0; if (/\bdriver\b|^1 ?w(ood)?$/.test(n) && !/iron/.test(n)) return 210;
    const l = n.match(/\b(4[4-9]|5\d|6[0-4])\b/); if (l) return Math.round(108 - (l[1] - 46) * 3); // wedge named by its loft
    if (/^p ?w$|pitch/.test(n)) return 106; if (/^[ga] ?w$|gap|approach/.test(n)) return 94; if (/^s ?w$|sand/.test(n)) return 80; if (/^l ?w$|lob/.test(n)) return 66;
    const m = n.match(/\b(\d) ?(wood|w|hybrid|hyb|rescue|h|iron|i)\b/) || n.match(/\b(wood|hybrid|rescue|iron) ?(\d)\b/); if (!m) return 0;
    const [k, t] = /\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]]; return MORE[t[0] === 'r' ? 'h' : t[0]][k] || 0;
  };
  function fill(clubs) {
    const k = clubs.filter(c => c.d > 0 && !c.est && typ(c.n)).map(c => [typ(c.n), c.d / typ(c.n)]).sort((a, b) => a[0] - b[0]); if (!k.length) return clubs;
    return clubs.map(c => { if ((c.d > 0 && !c.est) || !typ(c.n)) return c; const x = typ(c.n); let r = x <= k[0][0] ? k[0][1] : k.at(-1)[1]; for (let i = 1; i < k.length; i++) if (x > k[i - 1][0] && x <= k[i][0]) r = k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (x - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return { ...c, d: Math.round(x * r), est: true }; });
  }
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const inside = ([x, y], p) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };
  const toSeg = (q, a, b) => { const l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / l)) : 0; return D(q, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); };
  const toPoly = (q, p) => inside(q, p) ? 0 : Math.min(...p.map((a, i) => toSeg(q, a, p[(i + 1) % p.length])));
  // The fairway that serves this green: the one that ends nearest it, plus any the straight line crosses
  function fairways(ball, green, polys) {
    if (!polys.length) return [];
    const s = polys.map(p => [toPoly(green, p) + .35 * toPoly(ball, p), p]).sort((a, b) => a[0] - b[0]), line = p => { for (let t = .05; t < 1; t += .025) if (inside([ball[0] + (green[0] - ball[0]) * t, ball[1] + (green[1] - ball[1]) * t], p)) return true; };
    return polys.filter(p => p === s[0][1] || line(p));
  }
  // Where a shot of r metres can finish on the fairway: the middle of the widest sensible stretch of that arc
  function landing(ball, green, r, fw) {
    const a0 = Math.atan2(green[1] - ball[1], green[0] - ball[0]), st = Math.min(.05, 2 / r), runs = []; let run = null;
    for (let t = -.95; t <= .95 + st; t += st) {
      const p = [ball[0] + r * Math.cos(a0 + t), ball[1] + r * Math.sin(a0 + t)], ok = t <= .95 && fw.some(f => inside(p, f));
      if (ok) (run ||= [t, t])[1] = t; else if (run) { runs.push(run); run = null; }
    }
    const v = runs.map(([a, b]) => { const m = (a + b) / 2, p = [ball[0] + r * Math.cos(a0 + m), ball[1] + r * Math.sin(a0 + m)]; return { p, w: (b - a + st) * r, m, left: D(p, green) }; }).filter(x => x.left < D(ball, green));
    return v.sort((x, y) => (Math.min(y.w, 40) - Math.abs(y.m) * 25) - (Math.min(x.w, 40) - Math.abs(x.m) * 25))[0] || null;
  }
  // First and last metre of fairway ahead of the ball, following its middle
  function span(ball, green, fw) {
    const g = D(ball, green); let a = null, b = null;
    for (let r = 10; r < g; r += 5) if (landing(ball, green, r, fw)) { a ??= r; b = r; }
    return a == null || b - a < 20 ? null : { from: a <= 15 ? 0 : a, to: b };
  }
  // d: metres to the target, already adjusted for wind and slope by the caller through adj
  function suggest({ d, lie = 'fairway', clubs, adj = 0, ball, green, fw = [], par = 4, target = false }) {
    const f = LIES[lie] || 1, want = d + adj;
    const c = clubs.filter(k => k.d > 0 && kind(k.n) !== 'p' && (lie === 'tee' || kind(k.n) !== 'd') && (!['sand', 'recovery'].includes(lie) || kind(k.n) === 'i')).map(k => ({ ...k, e: Math.round(k.d * f) })).sort((a, b) => b.e - a.e);
    if (!c.length || !(want > 0)) return null;
    const top = c[0], low = c.at(-1);
    if (want <= top.e + 6) {
      if (want < low.e * .92) return { club: low, part: Math.max(5, Math.round(want / low.e * 20) * 5), want };
      const i = c.reduce((b, k, j) => Math.abs(k.e - want) < Math.abs(c[b].e - want) ? j : b, 0), club = c[i], alt = club.e >= want ? c[i + 1] : c[i - 1];
      return { club, alt: alt || null, want, diff: club.e - want };
    }
    // Out of reach: the longest club that finds a decent piece of fairway
    if (!target && ball && green && fw.length) {
      const o = c.filter(k => k.e >= top.e * .6 && k.e < d - 20).map(k => ({ club: k, land: landing(ball, green, k.e, fw) })).filter(x => x.land);
      const pick = o.find(x => x.land.w >= 22) || o.slice().sort((a, b) => b.land.w - a.land.w)[0];
      if (pick) return { ...pick, want, left: Math.round(pick.land.left), lay: true, skip: pick.club.id !== top.id ? top : null };
    }
    return { club: top, want, left: Math.round(d - top.e), lay: true };
  }
  // What each club has really done, from logged shots: the median of three or more
  function averages(shots) {
    const m = {}; for (const [c, d] of shots) if (c && d > 5) (m[c] ||= []).push(d);
    return Object.fromEntries(Object.entries(m).map(([k, v]) => { v.sort((a, b) => a - b); const h = v.length >> 1; return [k, { n: v.length, d: Math.round(v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2) }]; }));
  }
  return { SET, kind, typ, fill, inside, toPoly, fairways, landing, span, suggest, averages, D };
})();
if (typeof module !== 'undefined') module.exports = { SG, Caddie };
