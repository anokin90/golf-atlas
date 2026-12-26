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
      return { t: t0, peak: Math.round(peak * 10) / 10, back: Math.round(back * 100) / 100, down: Math.round(down * 100) / 100, tempo: Math.round(tb / Math.max(td, .05) * 10) / 10 };
    }
  }
  // Three of the player's own swings set how firm the detector is. The slowest counts, with a margin
  const teach = peaks => peaks.length < 3 ? 1 : Math.round(Math.max(.55, Math.min(1.6, Math.min(...peaks) * .6 / RULES.peak)) * 100) / 100;

  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /* ---------- swings to shots: practice swings beside the ball are one shot, and the last one counts ---------- */
  function shots(swings, gap = 12) { const o = []; for (const s of swings) { const p = o.at(-1); if (p && D([p.x, p.y], [s.x, s.y]) < gap) { p.n++; p.t = s.t; p.x = s.x; p.y = s.y; } else o.push({ ...s, n: 1 }); } return o; }

  /* ---------- pauses ----------
     A phone in a pocket can't feel the swing, but it knows where you stood still. fixes: {t seconds, x, y metres, r accuracy} */
  function stops(fixes, { still = 9, wait = 18 } = {}) {
    const o = []; let g = []; const end = () => { if (g.length > 1 && g.at(-1).t - g[0].t >= wait) { const n = g.length; o.push({ t: g.at(-1).t, x: g.reduce((a, q) => a + q.x, 0) / n, y: g.reduce((a, q) => a + q.y, 0) / n, w: g.at(-1).t - g[0].t }); } g = []; };
    for (const f of fixes) {
      if (f.r > 25) continue; if (!g.length) { g = [f]; continue; } const c = [g.reduce((a, q) => a + q.x, 0) / g.length, g.reduce((a, q) => a + q.y, 0) / g.length];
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
    const o = pick.map(q => ({ x: Math.round(q.x), y: Math.round(q.y), sure: !!q.swing }));
    // Fewer marks than shots: split the longest gaps, and say so
    while (o.length < n) { let j = 0, far = -1; for (let q = 0; q < o.length; q++) { const d = D([o[q].x, o[q].y], o[q + 1] ? [o[q + 1].x, o[q + 1].y] : green); if (d > far) { far = d; j = q; } } const b = o[j + 1] ? [o[j + 1].x, o[j + 1].y] : green; o.splice(j + 1, 0, { x: Math.round((o[j].x + b[0]) / 2), y: Math.round((o[j].y + b[1]) / 2), sure: false, made: true }); }
    return o;
  }
  return { RULES, Detector, teach, shots, stops, place };
})();
if (typeof module !== 'undefined') module.exports = Swing;
