// On-course tools: what a shot plays like, which way to face, where your shots finish, and milestones.
// No page code here, so it can be tested on its own (see test-tools.js).
const Tools = (() => {
  /* ---------- ball flight ----------
     Drag and lift fitted to published tour averages (ball speed, launch and spin for each club against carry, height and
     landing angle). It is only used for differences: how much a shot changes with wind, temperature, height and slope. */
  const M = .04593, AREA = Math.PI * .02135 ** 2, CD = [.2103, .2813, .1167], CL = [.4747, .4132];
  // Carry in metres, launch in degrees, spin in rpm for the same eleven clubs, longest first. Men's tour, then women's tour,
  // whose speeds are much closer to a club golfer's
  const PRO = [[251, 10.9, 2686], [222, 9.2, 3655], [210, 9.4, 4350], [194, 10.4, 4630], [186, 11, 4836], [177, 12.1, 5361], [167, 14.1, 6231], [157, 16.3, 7097], [146, 18.1, 7998], [135, 20.4, 8647], [124, 24.2, 9304]];
  const CLUB = [[199, 13.2, 2611], [178, 11.2, 2704], [169, 12.1, 4501], [159, 12.7, 4693], [155, 14.3, 4801], [147, 14.8, 5081], [139, 17.1, 5943], [129, 19, 6699], [119, 20.8, 7494], [109, 23.9, 7589], [98, 25.6, 8403]];
  const density = (temp, alt) => 101325 * (1 - 2.25577e-5 * alt) ** 5.2559 / (287.05 * (temp + 273.15)), CALM = density(20, 0);
  function flight(v, launch, spin, { rho = CALM, head = 0, side = 0, up = 0 } = {}) {
    const a = launch * Math.PI / 180, dt = .025; let x = 0, y = 0, z = 0, vx = v * Math.cos(a), vy = v * Math.sin(a), vz = 0, w = spin * Math.PI / 30;
    for (let t = 0; t < 15; t += dt) {
      const ux = vx + head, uz = vz - side, u = Math.hypot(ux, vy, uz) || 1, h = Math.hypot(ux, uz) || 1, s = Math.min(.6, w * .02135 / u);
      const cd = CD[0] + CD[1] * s + CD[2] * Math.max(0, (45 - u) / 45), cl = CL[0] * s ** CL[1], k = rho * AREA * u / (2 * M);
      const px = x, py = y, pz = z; vx -= k * (cd * ux + cl * vy * ux / h) * dt; vy += (-9.81 - k * cd * vy + k * cl * h) * dt; vz -= k * (cd * uz + cl * vy * uz / h) * dt;
      x += vx * dt; y += vy * dt; z += vz * dt; w *= 1 - dt / 24;
      if (vy < 0 && y <= up) { const f = Math.max(0, Math.min(1, (py - up) / (py - y || 1))); return { carry: px + (x - px) * f, drift: pz + (z - pz) * f }; }
    }
    return { carry: x, drift: z };
  }
  const ip = (x, a, b) => { if (x <= a[0]) return b[0]; for (let i = 1; i < a.length; i++) if (x <= a[i]) return b[i - 1] + (b[i] - b[i - 1]) * (x - a[i - 1]) / (a[i] - a[i - 1]); return b.at(-1); };
  // Ball speeds for a player who carries the driver this far, worked out once. Launch and spin follow the club they would use
  const memo = {};
  function player(driver) {
    const key = Math.round(Math.max(110, Math.min(275, driver > 100 ? driver : 205)) / 5) * 5; if (memo[key]) return memo[key];
    const t = Math.max(0, Math.min(1.2, (key - 199) / 52)), s = Math.min(1, key / 199), c = CLUB.map((a, i) => a.map((v, j) => (v + (PRO[i][j] - v) * t) * (j ? 1 : s))).reverse(), D = c.map(q => q[0]);
    const p = { launch: d => [ip(d, D, c.map(q => q[1])), ip(d, D, c.map(q => q[2]))], ds: [], vs: [] };
    for (let d = 15; d <= 330; d += 15) { const [a, w] = p.launch(d); let lo = 5, hi = 115; for (let i = 0; i < 16; i++) { const v = (lo + hi) / 2; if (flight(v, a, w).carry < d) lo = v; else hi = v; } p.ds.push(d); p.vs.push((lo + hi) / 2); }
    return memo[key] = p;
  }
  // The calm-day, level distance that matches this shot. head and side are metres a second (side > 0 blows left to right), up is metres of climb
  function solve(d, c, p) {
    const at = q => { const [a, w] = p.launch(q); return flight(ip(q, p.ds, p.vs) * (1 + .0006 * ((c.temp ?? 20) - 20)), a, w, { rho: density(c.temp ?? 20, c.alt || 0), head: c.head || 0, side: c.side || 0, up: (c.up || 0) * .8 }); }; // the model lands a little flat, which would overstate slopes
    let lo = d * .45, hi = Math.min(330, d * 2.2 + 25); for (let i = 0; i < 14; i++) { const q = (lo + hi) / 2; if (at(q).carry < d) lo = q; else hi = q; }
    const q = (lo + hi) / 2; return { q, drift: at(q).drift };
  }
  // Not for pitches under 50 metres, which are played by feel
  function playsLike(d, c = {}, driver = 0) {
    if (!(d >= 50) || d > 300) return null; const p = player(driver), base = solve(d, {}, p).q, only = x => Math.round(solve(d, x, p).q - base);
    const all = solve(d, c, p), o = { plays: Math.round(Math.max(d * .6, Math.min(d * 1.6, d + all.q - base))), drift: Math.round(all.drift), wind: 0, temp: 0, slope: 0, alt: 0 };
    if (c.head || c.side) o.wind = only({ head: c.head, side: c.side }); if (c.temp != null) o.temp = only({ temp: c.temp }); if (c.up) o.slope = only({ up: c.up }); if (c.alt > 150) o.alt = only({ alt: c.alt });
    return o;
  }

  /* ---------- directions ---------- */
  const deg = r => (r * 180 / Math.PI % 360 + 360) % 360;
  const bearing = (a, b) => deg(Math.atan2(b[0] - a[0], b[1] - a[1])); // positions are metres east and north
  const turn = (to, from) => ((to - from) % 360 + 540) % 360 - 180; // -180 to 180, positive is to the right
  // Weather reports give the direction the wind comes from
  const windOn = (shot, from, speed) => { const a = (from - shot) * Math.PI / 180; return { head: speed * Math.cos(a), side: -speed * Math.sin(a) }; };
  const compass = b => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];
  // What the phone's own compass says: iPhones give the heading, Android gives a turn the other way
  const heading = e => e.webkitCompassHeading >= 0 ? e.webkitCompassHeading : e.absolute && e.alpha != null ? (360 - e.alpha) % 360 : null;

  /* ---------- ground height: a grid over the course, read between its points ---------- */
  function grid(box, c, n = 10) {
    const [x0, y0, x1, y1] = box, pts = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = x0 + (x1 - x0) * i / (n - 1), y = y0 + (y1 - y0) * j / (n - 1); pts.push([c[0] + y / 110600, c[1] + x / (111320 * Math.cos(c[0] * Math.PI / 180))]); }
    return { box, n, pts };
  }
  function height(g, [x, y]) {
    const [x0, y0, x1, y1] = g.box, n = g.n, u = (x - x0) / (x1 - x0) * (n - 1), v = (y - y0) / (y1 - y0) * (n - 1); if (!(u >= 0 && v >= 0 && u <= n - 1 && v <= n - 1) || g.h?.length !== n * n) return null;
    const i = Math.min(n - 2, Math.floor(u)), j = Math.min(n - 2, Math.floor(v)), a = u - i, b = v - j, h = (p, q) => g.h[q * n + p]; return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
  }

  /* ---------- where shots finish against where they were aimed ---------- */
  function spread(rounds, club) {
    const o = [];
    for (const r of rounds) for (const sh of r.players[0].sh || []) (sh || []).forEach((s, i) => {
      const n = sh[i + 1]; if (s.x == null || !s.a || s.pn || n?.x == null || (club && s.c !== club)) return; const dx = s.a[0] - s.x, dy = s.a[1] - s.y, d = Math.hypot(dx, dy); if (d < 20) return;
      const ex = n.x - s.x, ey = n.y - s.y; o.push({ c: s.c, side: (ex * dy - ey * dx) / d, long: (ex * dx + ey * dy) / d - d, d });
    });
    return o;
  }
  function pattern(pts) {
    if (pts.length < 3) return null; const mean = k => pts.reduce((t, p) => t + p[k], 0) / pts.length, s = mean('side'), l = mean('long'), dev = (k, m) => Math.sqrt(pts.reduce((t, p) => t + (p[k] - m) ** 2, 0) / pts.length);
    return { n: pts.length, side: s, long: l, wide: dev('side', s), deep: dev('long', l), left: pts.filter(p => p.side < -5).length, right: pts.filter(p => p.side > 5).length, off: pts.reduce((t, p) => t + Math.hypot(p.side, p.long), 0) / pts.length };
  }

  /* ---------- milestones ---------- */
  function milestones(rounds, G) {
    const f = rounds.filter(r => r.done && !r.team), full = f.filter(r => r.idx.length === 18 && G.complete(r)).map(r => G.tally(r, r.players[0])).filter(t => !t.pick), low = Math.min(...full.map(t => t.gross)), courses = new Set(f.map(r => r.course.id)), states = new Set(f.map(r => r.course.st).filter(s => /^(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)$/.test(s)));
    let birdies = 0, eagles = 0, aces = 0, run = 0, noThree = 0; const won = {};
    for (const r of f) {
      if (r.total) continue; const par = G.parOf(r), p = r.players[0]; let row = 0;
      par.forEach((q, k) => { const g = p.s?.[k]; if (g > 0) { if (g === 1) aces++; if (g <= q - 2) eagles++; if (g < q) { birdies++; (won[r.course.id] ||= new Set()).add(r.idx[k]); } row = g <= q ? row + 1 : 0; run = Math.max(run, row); } });
      if (r.idx.length === 18 && p.p?.length === 18 && p.p.every(v => v != null && v < 3)) noThree++;
    }
    const best = Math.max(0, ...Object.entries(won).map(([id, s]) => { const n = f.find(r => r.course.id === id).card.par.length; return Math.min(1, s.size / n); }));
    const L = (n, have, goals, what) => { const g = goals.find(x => have < x) ?? goals.at(-1); return { n, have, goal: g, done: goals.filter(x => have >= x), what }; };
    return [L('Rounds finished', f.length, [1, 10, 25, 50, 100, 250], 'rounds'), L('Courses played', courses.size, [1, 5, 10, 25, 50, 100], 'courses'), L('States and territories', states.size, [2, 4, 6, 8], 'of 8'), { n: 'Lowest 18 holes', have: isFinite(low) ? low : null, goal: [100, 90, 80, 70].find(x => !(low < x)) ?? 70, done: [100, 90, 80, 70].filter(x => low < x), what: 'to break', low: true },
      L('Birdies or better', birdies, [1, 10, 25, 50, 100], 'birdies'), L('Eagles', eagles, [1, 5, 10], 'eagles'), L('Holes in one', aces, [1, 2], 'holes in one'), L('Pars or better in a row', run, [3, 5, 9], 'holes'), L('Rounds with no three-putt', noThree, [1, 5, 10], 'rounds'), { n: 'Birdie every hole at one course', have: Math.round(best * 100), goal: 100, done: best >= 1 ? [100] : [], what: '% of one course' }];
  }
  // One calendar year in a few numbers
  function year(rounds, y, G) {
    const f = rounds.filter(r => r.done && !r.team && r.date.startsWith(y)); if (!f.length) return null; const o = G.stats(f), e = o.eighteen.slice().sort((a, b) => a.to - b.to)[0], n = {}; f.forEach(r => n[r.course.name] = (n[r.course.name] || 0) + 1); let far = null;
    for (const r of f) for (const sh of r.players[0].sh || []) (sh || []).forEach((s, i) => { const q = sh[i + 1]; if (s.x != null && q?.x != null && !s.pn) { const d = Math.hypot(q.x - s.x, q.y - s.y); if (d < 350 && (!far || d > far.d)) far = { d: Math.round(d), c: s.c, course: r.course.name }; } });
    return { rounds: f.length, holes: o.holes, courses: Object.keys(n).length, most: Object.entries(n).sort((a, b) => b[1] - a[1])[0], best: e || null, birdies: o.dist[0] + o.dist[1], pars: o.dist[2], far };
  }
  return { flight, density, playsLike, PRO, CLUB, bearing, turn, windOn, compass, heading, grid, height, spread, pattern, milestones, year };
})();
if (typeof module !== 'undefined') module.exports = Tools;
