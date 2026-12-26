// Finds golf shots by itself: from the way a wrist moves, and from where the player stops walking.
// No page code here, so it can be tested on its own (see test-swing.js). The watch apps carry the same rules, line for line,
// and are tested against the same recordings (watch/vectors).
const Swing = (() => {
  /* ---------- wrist ----------
     A full swing turns the lead wrist back, then through much faster along the same axis, in about a third of a second.
     Walking, putting and waving are slower. Throwing and clapping are fast but have no matching turn back. */
  const RULES = { peak: 10, down: 1.2, back: .8, minDown: .06, maxDown: .7, minBack: .25, maxBack: 2, rest: 2.5 };
  class Detector {
    // samples: t in seconds, turning speed in radians a second about each axis. sens under 1 catches softer swings
    constructor({ sens = 1 } = {}) { this.k = sens; this.b = []; this.last = -99; this.top = 0; this.at = -1; this.s = [0, 0, 0]; }
    push(t, x, y, z) {
      const b = this.b, p = b.at(-1); if (p && t <= p.t) return null; if (p && t - p.t > .5) { b.length = 0; this.top = 0; this.s = [x, y, z]; }
      this.s = this.s.map((v, i) => v + .6 * ([x, y, z][i] - v)); const [a, c, d] = this.s, m = Math.hypot(a, c, d); b.push({ t, a, c, d, m }); while (b[0].t < t - 3.2) b.shift();
      if (t - this.last < RULES.rest) return null;
      if (m > this.top) { this.top = m; this.at = t; return null; }
      // Past the fastest point and clearly slowing down: look back over what just happened
      if (this.top >= RULES.peak * this.k && m < this.top * .6) { const g = this.check(this.at, this.top); this.top = 0; if (g) { this.last = g.t; return g; } }
      else if (m < 1.5) this.top = 0;
      return null;
    }
    check(t0, peak) {
      const b = this.b, i = b.findIndex(q => q.t === t0); if (i < 3) return null; const u = [b[i].a / peak, b[i].c / peak, b[i].d / peak], along = q => q.a * u[0] + q.c * u[1] + q.d * u[2];
      let j = i, down = 0; while (j > 0 && along(b[j]) > peak * .06) { down += along(b[j]) * (b[j].t - b[j - 1].t); j--; }
      const td = b[i].t - b[j].t; if (down < RULES.down * this.k || td < RULES.minDown || td > RULES.maxDown) return null;
      let back = 0, start = j, fwd = 0; for (let n = j; n > 0 && b[j].t - b[n].t < RULES.maxBack; n--) { const v = along(b[n]) * (b[n].t - b[n - 1].t); if (v < 0) { back -= v; if (-along(b[n]) > .4) start = n; } else fwd += v; }
      const tb = b[j].t - b[start].t; if (back < RULES.back * this.k || tb < RULES.minBack || fwd > back * .7) return null;
      return { t: t0, peak: Math.round(peak * 10) / 10, back: Math.round(back * 100) / 100, down: Math.round(down * 100) / 100, bt: Math.round(tb * 100) / 100, dt: Math.round(td * 100) / 100, tempo: Math.round(tb / Math.max(td, .05) * 10) / 10 };
    }
  }
  // A hole you scored yourself shows whether swings were missed or invented: lean a little the other way, never far
  const learn = (sens, shots, felt) => Math.round(Math.max(.55, Math.min(1.6, sens * (felt < shots ? .97 : felt > shots ? 1.03 : 1))) * 1000) / 1000;
  // Three of the player's own swings set how firm the detector is. The slowest counts, with a margin
  const teach = peaks => peaks.length < 3 ? 1 : Math.round(Math.max(.55, Math.min(1.6, Math.min(...peaks) * .6 / RULES.peak)) * 100) / 100;

  /* ---------- putts ----------
     A putting stroke is slow, so speed can't pick it out. Its shape can: the hands are still, go back, come through along the same
     line in about half the time, and are still again. Only listened for on or beside a green. Strokes with no walking between
     them are practice strokes and one putt, so each result says whether it only replaces the last (again). */
  const PUTT = { peak: .55, top: 4.5, back: .06, through: .05, quiet: .4, hold: .24, walk: .7, gone: 1.3, minBack: .28, maxBack: 1.4, minDown: .1, maxDown: .6 };
  class Putting {
    constructor() { this.b = []; this.s = [0, 0, 0]; this.top = 0; this.at = -1; this.c = null; this.moved = 9; }
    push(t, x, y, z) {
      const b = this.b, p = b.at(-1); if (p && t <= p.t) return null; if (p && t - p.t > .5) { b.length = 0; this.top = 0; this.c = null; this.moved = 9; this.s = [x, y, z]; }
      this.s = this.s.map((v, i) => v + .35 * ([x, y, z][i] - v)); const [a, c, d] = this.s, m = Math.hypot(a, c, d); b.push({ t, a, c, d, m }); while (b[0].t < t - 3.2) b.shift();
      if (m > PUTT.walk && p) this.moved += t - p.t;
      // Waiting to see the hands settle after a stroke
      if (this.c) {
        const k = this.c; if (m >= Math.max(PUTT.quiet, k.peak * .25)) k.from = null; else k.from ??= t;
        if (k.from != null && t - k.from >= PUTT.hold) { this.c = null; this.moved = 0; this.top = 0; return { t: k.t, again: k.moved < PUTT.gone }; }
        if (t - k.t > 1.4 || m > k.peak * 1.05) this.c = null; else return null;
      }
      if (m > this.top) { this.top = m; this.at = t; return null; }
      if (this.top >= PUTT.peak && m < this.top * .7) { const k = this.top <= PUTT.top && this.check(this.at, this.top); this.top = 0; if (k) this.c = k; } else if (m < PUTT.quiet * .5) this.top = 0;
      return null;
    }
    check(t0, peak) {
      const b = this.b, i = b.findIndex(q => q.t === t0); if (i < 5 || b.some(q => q.m > PUTT.top)) return null; // the tail of a full swing is no putt
      const u = [b[i].a / peak, b[i].c / peak, b[i].d / peak], along = q => q.a * u[0] + q.c * u[1] + q.d * u[2];
      let j = i, thr = 0; while (j > 0 && along(b[j]) > 0) { if (b[j].m > peak) return null; thr += along(b[j]) * (b[j].t - b[j - 1].t); j--; } const td = b[i].t - b[j].t; if (thr < PUTT.through || td < PUTT.minDown || td > PUTT.maxDown) return null;
      let n = j, back = 0, off = 0; while (n > 0 && -along(b[n]) <= peak * .1 && b[j].t - b[n].t < .18) n--; while (n > 0 && -along(b[n]) > peak * .1) { const v = -along(b[n]), dt = b[n].t - b[n - 1].t; back += v * dt; off += Math.sqrt(Math.max(0, b[n].m ** 2 - v * v)) * dt; n--; }
      const tb = b[j].t - b[n].t; if (back < PUTT.back || tb < PUTT.minBack || tb > PUTT.maxBack || tb < td * 1.1 || off > back * .8) return null;
      let quiet = 0, all = 0; for (let q = n; q > 0 && b[n].t - b[q].t < .45; q--) { all++; if (b[q].m < Math.max(PUTT.quiet, peak * .3)) quiet++; } if (all < 8 || quiet < all * .85) return null;
      let own = 0; for (let q = n + 1; q < b.length; q++) if (b[q].m > PUTT.walk) own += b[q].t - b[q - 1].t; return { t: t0, peak, moved: this.moved - own }; // less the stroke's own movement
    }
  }

  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /* ---------- swings to shots: practice swings beside the ball are one shot, and the last one counts ---------- */
  function shots(swings, gap = 12) { const o = []; for (const s of swings) { const p = o.at(-1); if (p && D([p.x, p.y], [s.x, s.y]) < gap) { Object.assign(p, s, { n: p.n + 1 }); } else o.push({ ...s, n: 1 }); } return o; }

  /* ---------- pauses ----------
     A phone in a pocket can't feel the swing, but it knows where you stood still. fixes: {t seconds, x, y metres, r accuracy} */
  function stops(fixes, { still = 9, wait = 18 } = {}) {
    const o = []; let g = []; const end = () => { const look = g.length && g[0].woke && g.at(-1).t - g[0].t >= 3; if (g.length > 1 && (look || g.at(-1).t - g[0].t >= wait)) { const n = g.length; o.push({ t: g.at(-1).t, x: g.reduce((a, q) => a + q.x, 0) / n, y: g.reduce((a, q) => a + q.y, 0) / n, w: g.at(-1).t - g[0].t }); } g = []; };
    let was = null; for (const q of fixes) {
      if (q.r > 25) continue; const f = was != null && q.t - was > 40 ? { ...q, woke: 1 } : q; was = q.t; if (f.woke) end(); // the phone was away and has just come out, most likely beside the ball
      if (!g.length) { g = [f]; continue; } const c = [g.reduce((a, q) => a + q.x, 0) / g.length, g.reduce((a, q) => a + q.y, 0) / g.length];
      if (D(c, [f.x, f.y]) <= still) g.push(f); else { // keep the newest points, in case the player only just arrived
        const old = g; end(); g = old.slice(-2).filter(q => D([q.x, q.y], [f.x, f.y]) <= still).concat([f]); }
    }
    end(); return o;
  }

  /* ---------- the hole ----------
     Once the score is known, choose the places that best explain it: right number, in order, starting at the tee, moving on each time.
     marks: {t, x, y, swing: true|false, w}. onGreen marks are putts and are left out */
  function place({ n, marks, tee, green, onGreen = () => false }) {
    if (!(n > 0) || !green) return []; let m = marks.filter(q => !onGreen([q.x, q.y]) && D([q.x, q.y], green) < 700).sort((a, b) => a.t - b.t).map(q => ({ ...q, v: q.swing ? 3 : 1 + Math.min(1, (q.w || 0) / 60) }));
    if (tee) { const i = m.findIndex(q => D([q.x, q.y], tee) < 30); if (i >= 0) m = m.slice(i); if (i < 0) m.unshift({ t: -1, x: tee[0], y: tee[1], v: 1.5, tee: true }); }
    // Same spot twice: a swing beats a pause, a later swing beats an earlier one
    m = m.reduce((o, q) => { const p = o.at(-1); if (p && D([p.x, p.y], [q.x, q.y]) < 12) { if (q.v >= p.v) o[o.length - 1] = q; } else o.push(q); return o; }, []);
    if (!m.length) return []; const k = Math.min(n, m.length), g = m.map(q => D([q.x, q.y], green));
    // Best chain of k marks: value of each, less a penalty for going away from the green
    const best = m.map((q, i) => [{ s: q.v + (i ? 0 : 2), from: -1 }]);
    for (let c = 1; c < k; c++) for (let i = 0; i < m.length; i++) { let b = null; for (let j = 0; j < i; j++) { const p = best[j][c - 1]; if (!p) continue; const s = p.s + m[i].v - Math.max(0, g[i] - g[j] - 5) / 25; if (!b || s > b.s) b = { s, from: j }; } best[i][c] = b; }
    let i = -1; m.forEach((_, j) => { if (best[j][k - 1] && (i < 0 || best[j][k - 1].s > best[i][k - 1].s)) i = j; }); if (i < 0) return [];
    const pick = []; for (let c = k - 1, j = i; j >= 0 && c >= 0; j = best[j][c--].from) pick.unshift(m[j]);
    const o = pick.map(q => ({ x: Math.round(q.x), y: Math.round(q.y), sure: !!q.swing, ...(q.tempo ? { tempo: q.tempo, bt: q.bt, dt: q.dt, peak: q.peak } : {}) }));
    // Fewer marks than shots: split the longest gaps, and say so
    while (o.length < n) { let j = 0, far = -1; for (let q = 0; q < o.length; q++) { const d = D([o[q].x, o[q].y], o[q + 1] ? [o[q + 1].x, o[q + 1].y] : green); if (d > far) { far = d; j = q; } } const b = o[j + 1] ? [o[j + 1].x, o[j + 1].y] : green; o.splice(j + 1, 0, { x: Math.round((o[j].x + b[0]) / 2), y: Math.round((o[j].y + b[1]) / 2), sure: false, made: true }); }
    return o;
  }

  /* ---------- the likeliest hole ----------
     Weighs every mix of shots and putts against what was felt or walked, what the player usually does, and anything already tapped in.
     Chances of 1, 2, 3 and 4 putts by first putt length: made putts from Shot Scope's 15-handicap figures, three-putts from Arccos's, smoothed. */
  const HOLED = [[0, .97, .005], [1, .84, .01], [1.8, .6, .02], [2.7, .4, .035], [4.6, .2, .075], [6.4, .11, .14], [8.2, .08, .19], [12, .035, .29], [18, .02, .42]];
  function putting(d) {
    if (d == null) return [.02, .29, .53, .14, .02]; let i = 1; while (i < HOLED.length - 1 && d > HOLED[i][0]) i++; const [a, b] = [HOLED[i - 1], HOLED[i]], f = Math.max(0, Math.min(1, (d - a[0]) / (b[0] - a[0]))), one = a[1] + f * (b[1] - a[1]), three = a[2] + f * (b[2] - a[2]);
    return [.004, one, Math.max(.01, 1 - one - three * 1.08 - .004), three, three * .08];
  }
  /* par; extra: shots to the green over regulation this player usually takes; shots: how many were felt (felt) or seen as stops; putts felt;
     first: metres of the first putt; pen: penalties; score, putt: already entered. Gives the best total with its chance */
  function likely({ par, extra = 1, shots = null, felt = false, strokes = null, first = null, pen = 0, score = null, putt = null }) {
    const P = putting(first), mu = par - 2 + extra, all = {}; let sum = 0, best = null; const [miss, over] = felt ? [2, 2.4] : [.8, 1];
    for (let n = 1; n <= 12; n++) for (let u = 0; u <= 4; u++) {
      if (putt != null && u !== putt || score != null && n + u + pen !== score) continue;
      let l = -((n - mu) ** 2) / 1.8 + Math.log(P[u]); if (shots != null) l -= n > shots ? (n - shots) * miss : (shots - n) * over; if (strokes != null) l -= Math.abs(u - strokes) * (u > strokes ? 1.8 : 1.1);
      const w = Math.exp(l), s = n + u + pen; sum += w; all[s] = (all[s] || 0) + w; if (!best || l > best.l) best = { l, n, u };
    }
    if (!best) return null;
    // The likeliest total first, then the likeliest way of making it
    if (score == null) { const s = +Object.keys(all).reduce((a, b) => all[b] > all[a] ? b : a), k = likely({ par, extra, shots, felt, strokes, first, pen, score: s, putt }); return { ...k, p: Math.round(all[s] / sum * 100) / 100 }; }
    return { s: score, n: best.n, u: best.u, p: Math.round(Math.exp(best.l) / sum * 100) / 100 };
  }
  // How many shots the marks show before the green: spots in order, at least a chip apart, plus any gap too long for one shot
  function tally({ marks, tee, green, onGreen = () => false, longest = 230 }) {
    let m = marks.filter(q => !onGreen([q.x, q.y]) && D([q.x, q.y], green) < 700).sort((a, b) => a.t - b.t), felt = m.some(q => q.swing); if (felt) m = m.filter(q => q.swing);
    if (tee) { const i = m.findIndex(q => D([q.x, q.y], tee) < 30); if (i > 0) m = m.slice(i); else if (i < 0) m.unshift({ x: tee[0], y: tee[1] }); }
    const at = []; for (const q of m) { const w = [q.x, q.y], l = at.at(-1); if (l && D(l, w) < 12) { at[at.length - 1] = w; continue; } if (l && !felt && D(l, green) - D(w, green) < 15 && D(w, green) > 45) continue; at.push(w); }
    // A stop that is only a short way on, with plenty left to go, is more likely waiting than a shot
    if (!felt) for (let i = 1; i < at.length; i++) { const left = D(at[i - 1], green); if (left > 60 && D(at[i - 1], at[i]) < .45 * Math.min(left, 200)) at.splice(i--, 1); }
    if (!at.length) return { n: 0, felt, at }; let n = at.length; at.forEach((w, i) => { n += Math.max(0, Math.ceil(D(w, at[i + 1] || green) / (longest * 1.2)) - 1); }); return { n, felt, at };
  }
  // Which side of the hole's line a ball lies: under 0 left, over 0 right
  function side(q, line) { let b = 1e9, s = 0; for (let i = 1; i < line.length; i++) { const [a, c] = [line[i - 1], line[i]], dx = c[0] - a[0], dy = c[1] - a[1], f = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))), d = D(q, [a[0] + f * dx, a[1] + f * dy]); if (d < b) { b = d; s = dx * (q[1] - a[1]) - dy * (q[0] - a[0]) > 0 ? -d : d; } } return s; }
  return { RULES, PUTT, Detector, Putting, teach, learn, shots, stops, place, putting, likely, tally, side };
})();
if (typeof module !== 'undefined') module.exports = Swing;
