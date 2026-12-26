// Scoring and handicap rules. No page code here, so it can be tested on its own (see test.js).
// Australian rules as published by Golf Australia (Oct 2025 onwards):
//   Daily Handicap = ((GA Handicap x Slope/113) + (Scratch Rating - Par)) x 0.93 x consistency factor, rounded
//   Gross Differential = (36 - Stableford + Daily Handicap + Par - Scratch Rating) x 113/Slope
//   GA Handicap = average of the best 8 of the last 20 differentials, with a table for fewer than 20
const Golf = (() => {
  const FACTOR = { m: 0.9986, w: 1.0483 };
  const sum = a => a.reduce((t, v) => t + (v || 0), 0);
  const r1 = v => Math.round((v + Number.EPSILON) * 10) / 10;
  const round0 = v => Math.sign(v) * Math.round(Math.abs(v)) || 0;

  // Default cards, used until the player corrects them against the club card
  const PAR = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
  const SI = [7, 11, 15, 3, 9, 1, 17, 13, 5, 8, 12, 16, 4, 10, 2, 18, 14, 6];
  function defaultCard(holes, par) {
    const n = holes === 9 ? 9 : holes > 0 && holes < 18 ? holes : 18;
    const p = PAR.slice(0, n), order = [12, 3, 17, 8, 4, 13, 0, 9, 7, 16, 1, 10, 5, 14].filter(i => i < n);
    let guard = 0;
    while (par && sum(p) !== par && guard++ < 60) {
      const down = sum(p) > par, i = order.find(i => (down ? p[i] > 3 : p[i] < 5) && p[i] === Math[down ? 'max' : 'min'](...order.map(j => p[j])));
      if (i == null) break;
      p[i] += down ? -1 : 1;
    }
    const s = SI.slice(0, n);
    return { name: 'My card', par: p, si: n === 9 ? s : n === 18 ? s : p.map((_, i) => i + 1), m: Array(n).fill(0), sr: 0, slope: 0, guess: true };
  }

  // A round lists the card holes it plays, in order: 0..17, 0..8, 9..17, or 0..8 twice on a nine-hole course
  const parOf = r => r.idx.map(i => r.card.par[i]);
  function ranks(r) {
    const o = r.idx.map((i, k) => [r.card.si[i] || 99, k]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), out = [];
    o.forEach(([, k], n) => out[k] = n + 1);
    return out;
  }
  function shotsFor(r, dh) {
    if (dh == null) return r.idx.map(() => 0);
    const n = r.idx.length, q = Math.floor(dh / n), rem = dh - q * n;
    return ranks(r).map(k => q + (k <= rem ? 1 : 0));
  }
  const points = (g, par, shots) => g > 0 ? Math.max(0, 2 + par + shots - g) : 0;

  const isNine = r => r.idx.length <= 9;
  function rating(r) {
    const par = sum(parOf(r)), full = r.card.sr, slope = r.card.slope || 113;
    const n = r.card.par.length, half = isNine(r);
    let sr = full ? (half ? full / 2 : full) : par;
    // On a nine-hole card a rating under 45 is already for nine holes
    if (full && full < 45) sr = half ? full : full * 2;
    return { par, sr, slope, known: !!(r.card.sr && r.card.slope), holes: n };
  }
  function dailyHandicap(ga, r, sex) {
    if (ga == null || ga === '') return null;
    const { par, sr, slope } = rating(r), base = isNine(r) ? ga / 2 : +ga;
    return round0((base * slope / 113 + (sr - par)) * 0.93 * (FACTOR[sex] || FACTOR.m));
  }

  function tally(r, p) {
    const par = parOf(r), sh = shotsFor(r, p.dh), s = p.s || [];
    let gross = 0, to = 0, pts = 0, thru = 0, pick = 0;
    r.idx.forEach((_, k) => {
      const g = s[k];
      if (!g) return;
      thru++;
      if (g < 0) { pick++; const v = par[k] + 2 + sh[k]; gross += v; to += v - par[k]; return; }
      gross += g; to += g - par[k]; pts += points(g, par[k], sh[k]);
    });
    if (r.total) return { gross: r.total, to: r.total - sum(par), pts: null, thru: r.idx.length, pick: 0, par: sum(par) };
    return { gross, to, pts, thru, pick, par: sum(par) };
  }
  const complete = r => !!r.total || (r.players[0].s || []).filter(Boolean).length >= r.idx.length;

  // Adjusted gross: net double bogey with a handicap, par + 5 without one
  function adjusted(r, dh) {
    if (r.total) return r.total;
    const par = parOf(r), sh = shotsFor(r, dh);
    return sum(r.idx.map((_, k) => {
      const g = r.players[0].s[k], cap = dh == null ? par[k] + 5 : Math.max(par[k] + 2 + sh[k], 1);
      return g < 0 ? cap : Math.min(g, cap);
    }));
  }
  function differential(r, dh) {
    const { sr, slope } = rating(r);
    return (adjusted(r, dh) - sr) * 113 / slope;
  }

  const TABLE = [[3, 1, -2], [4, 1, -1], [5, 1, 0], [6, 2, -1], [8, 2, 0], [11, 3, 0], [14, 4, 0], [16, 5, 0], [18, 6, 0], [19, 7, 0], [Infinity, 8, 0]];
  function index(diffs) {
    const d = diffs.slice(-20);
    if (d.length < 3) return null;
    const [, n, adj] = TABLE.find(t => d.length <= t[0]);
    const best = d.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]).slice(0, n);
    return { value: Math.min(54, r1(sum(best.map(b => b[0])) / n + adj)), used: best.map(b => b[1] + diffs.length - d.length) };
  }

  // Walk the rounds in date order. Two nine-hole rounds make one score.
  function handicap(rounds, sex) {
    const list = rounds.filter(r => r.done && !r.team && r.idx.length >= 9 && complete(r)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.t || 0) - (b.t || 0));
    const diffs = [], who = [], steps = [], per = {};
    let cur = null, nine = null, approx = false;
    for (const r of list) {
      const dh = cur == null ? null : dailyHandicap(cur, r, sex);
      let d = differential(r, dh);
      per[r.id] = r1(d);
      if (!rating(r).known) approx = true;
      if (isNine(r)) {
        if (!nine) { nine = { d, id: r.id }; continue; }
        d += nine.d; who.push([nine.id, r.id]); nine = null;
      } else who.push([r.id]);
      diffs.push(r1(d));
      const ix = index(diffs);
      if (!ix) { steps.push({ date: r.date, v: null }); continue; }
      let v = ix.value;
      if (diffs.length > 20) {
        const from = String(+r.date.slice(0, 4) - 1) + r.date.slice(4), low = Math.min(...steps.filter(s => s.n >= 20 && s.date >= from).map(s => s.v)); // low handicap only exists from 20 scores on
        if (isFinite(low) && v > low + 3) v = r1(Math.min(low + 5, low + 3 + (v - low - 3) / 2));
      }
      cur = v;
      steps.push({ date: r.date, v, n: diffs.length });
    }
    const last = index(diffs);
    return { value: cur, count: diffs.length, need: Math.max(0, 3 - diffs.length), half: !!nine, steps, per, approx, used: last ? last.used.flatMap(i => who[i]) : [] };
  }

  // Statistics for player one, from rounds with hole scores
  function stats(rounds) {
    const o = { rounds: 0, holes: 0, dist: [0, 0, 0, 0, 0, 0], byPar: { 3: [0, 0], 4: [0, 0], 5: [0, 0] }, fw: [0, 0, 0, 0], gir: [0, 0], putts: [0, 0], three: 0, scr: [0, 0], sand: [0, 0], pen: 0, eighteen: [] };
    for (const r of rounds) {
      if (!r.done || r.team) continue; // a team's score is not this player's
      o.rounds++;
      const p = r.players[0], par = parOf(r), t = tally(r, p);
      if (r.idx.length === 18 && complete(r)) o.eighteen.push({ id: r.id, date: r.date, gross: t.gross, to: t.to, course: r.course });
      if (r.total) continue;
      par.forEach((pr, k) => {
        const g = p.s[k]; if (!g) return;
        const v = g < 0 ? pr + 2 : g, d = v - pr;
        o.holes++;
        o.dist[g < 0 ? 5 : Math.max(0, Math.min(5, d + 2))]++;
        const b = o.byPar[Math.max(3, Math.min(5, pr))]; b[0] += v; b[1]++;
        const f = p.f?.[k]; if (pr > 3 && f) { o.fw[0]++; o.fw[f]++; }
        o.pen += p.x?.[k] || 0;
        const u = p.p?.[k];
        if (u != null && g > 0) {
          o.putts[0] += u; o.putts[1]++; if (u >= 3) o.three++;
          const hit = g - u <= pr - 2; o.gir[1]++; if (hit) o.gir[0]++;
          else { o.scr[1]++; if (g <= pr) o.scr[0]++; }
          if (p.b?.[k]) { o.sand[1]++; if (g <= pr) o.sand[0]++; }
        }
      });
    }
    return o;
  }

  // Games between the players in a round, all played off Daily Handicaps
  function games(r) {
    if (r.players.length < 2 || r.total) return null;
    const par = parOf(r), sh = r.players.map(p => shotsFor(r, p.dh)), net = r.players.map((p, i) => r.idx.map((_, k) => p.s[k] > 0 ? p.s[k] - sh[i][k] : p.s[k] < 0 ? 99 : null));
    const skins = r.players.map(() => 0); let pot = 1, up = 0, left = 0, over = null;
    r.idx.forEach((_, k) => {
      const v = net.map(n => n[k]); if (v.some(x => x == null)) { left++; return; }
      const m = Math.min(...v), w = v.flatMap((x, i) => x === m ? [i] : []);
      if (w.length === 1 && m < 99) { skins[w[0]] += pot; pot = 1; } else pot++;
      if (r.players.length === 2 && !over) { up += v[0] < v[1] ? 1 : v[1] < v[0] ? -1 : 0; const rest = r.idx.length - k - 1; if (Math.abs(up) > rest) over = [Math.abs(up), rest, up > 0 ? 0 : 1]; }
    });
    return { skins, carry: pot - 1, up, over, left, pts: r.players.map(p => tally(r, p).pts), par };
  }

  return { sum, r1, defaultCard, parOf, shotsFor, points, isNine, rating, dailyHandicap, tally, complete, adjusted, differential, index, handicap, stats, games };
})();
if (typeof module !== 'undefined') module.exports = Golf;
