// Run with: node test-tools.js
const A = require('assert'), T = require('./tools.js'), G = require('./golf.js'), near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not within ${e} of ${b}`);
const MPH = .44704, P = (d, c, dr) => T.playsLike(d, c, dr);
// Calm, 20 degrees, level, at sea level: every distance plays its own length
for (let d = 50; d <= 280; d += 23) near(P(d, { temp: 20 }).plays, d, 1, 'calm');
A.equal(P(45, {}), null); A.equal(P(400, {}), null);
// Published figures for a 300 yard drive: 20 mph into the wind costs 41 yards, behind it gains 33. The model allows a wide band
const drive = (w) => T.flight(180 * MPH, 10.9, 2500, { head: w * MPH }).carry / .9144, calm = drive(0); near(calm - drive(20), 41, 10, 'headwind'); near(drive(-20) - calm, 33, 6, 'tailwind'); near(calm - drive(30), 75, 10, 'strong headwind'); near(drive(-30) - calm, 44, 6, 'strong tailwind');
// The drag and lift were fitted to the men's figures only, so the women's are a fair check of the model
[[140, 199], [132, 178], [128, 169], [123, 159], [116, 155], [112, 147], [109, 139], [104, 129], [100, 119], [93, 109], [86, 98]].forEach(([v, c], i) => near(T.flight(v * MPH, T.CLUB[i][1], T.CLUB[i][2]).carry, c, 9, 'club ' + i));
// Into the wind always plays longer, by more than the same wind behind takes off
for (const d of [80, 120, 150, 180, 220]) { const a = P(d, { head: 5 }), b = P(d, { head: -5 }); A.ok(a.plays > d && b.plays < d, 'wind ' + d); A.ok(a.plays - d >= d - b.plays, 'lopsided ' + d); A.ok(P(d, { head: 9 }).plays > a.plays); }
near(P(150, { head: 4.5 }).plays, 164, 6, '16 km/h into the wind');
// Slope: about a metre for a metre with an iron. Cold plays longer, high ground shorter
near(P(140, { up: 8 }).slope, 8, 2, 'uphill'); near(P(140, { up: -8 }).slope, -8, 2, 'downhill'); A.ok(P(200, { temp: 5 }).temp >= 2 && P(200, { temp: 5 }).temp <= 8); A.ok(P(200, { temp: 35 }).temp < 0); A.ok(P(200, { alt: 1000 }).alt <= -4);
// The parts add up to the whole, near enough
for (const c of [{ head: 4, side: 2, temp: 10, up: 6 }, { head: -6, side: -3, temp: 34, up: -10, alt: 600 }]) { const o = P(160, c); near(o.wind + o.temp + o.slope + o.alt, o.plays - 160, 5, 'parts'); }
// A steep climb on a short shot, a gale, a very short hitter: always a sensible number
for (const d of [50, 75, 100, 200, 300]) for (const c of [{ up: 25 }, { up: -40 }, { head: 20 }, { head: -20 }, { side: 20 }, { head: 15, up: 20, temp: -2 }]) for (const dr of [0, 120, 290]) { const o = P(d, c, dr); A.ok(o && o.plays >= d * .59 && o.plays <= d * 1.61 && Object.values(o).every(isFinite), JSON.stringify([d, c, dr, o])); }
// Wind from the left pushes the ball right, whichever way the hole runs
A.ok(P(160, T.windOn(0, 270, 6)).drift > 5); A.ok(P(160, T.windOn(0, 90, 6)).drift < -5); A.ok(P(160, T.windOn(180, 90, 6)).drift > 5); near(T.windOn(90, 90, 5).head, 5, .001); near(T.windOn(90, 270, 5).head, -5, .001);
// Directions
near(T.bearing([0, 0], [0, 10]), 0, .01); near(T.bearing([0, 0], [10, 0]), 90, .01); near(T.bearing([0, 0], [-10, -10]), 225, .01); A.equal(T.turn(10, 350), 20); A.equal(T.turn(350, 10), -20); A.equal(T.compass(359), 'N'); A.equal(T.compass(226), 'SW');
A.equal(T.heading({ webkitCompassHeading: 12 }), 12); A.equal(T.heading({ absolute: true, alpha: 90 }), 270); A.equal(T.heading({ absolute: false, alpha: 90 }), null);
// Ground height between grid points, and nothing outside the grid
const g = T.grid([-100, -100, 100, 100], [-33.9, 151.2], 3); A.equal(g.pts.length, 9); g.h = [0, 0, 0, 10, 10, 10, 20, 20, 20]; near(T.height(g, [0, 50]), 15, .001); near(T.height(g, [100, 100]), 20, .001); A.equal(T.height(g, [101, 0]), null); A.equal(T.height({ ...g, h: null }, [0, 0]), null); near(g.pts[0][0], -33.9 - 100 / 110600, 1e-9);
// Where shots finish: aimed north, finished right and short
const rd = (sh, o = {}) => ({ done: true, date: '2026-03-01', idx: [...Array(18).keys()], card: { par: Array(18).fill(4), si: [...Array(18)].map((_, i) => i + 1) }, course: { id: 'a', name: 'A', st: 'NSW' }, players: [{ s: Array(18).fill(4), sh }], ...o });
const s = T.spread([rd([[{ x: 0, y: 0, a: [0, 200], c: 'd' }, { x: 12, y: 190, c: 'i', a: [0, 300] }, { l: 'green', d: 3 }], null, [{ x: 0, y: 0, a: [0, 100], c: 'd', pn: 1 }, { x: 5, y: 5 }]])]); A.equal(s.length, 1); near(s[0].side, 12, .001); near(s[0].long, -10, .001);
A.equal(T.pattern(s), null); const q = T.pattern([{ side: 10, long: 0 }, { side: 12, long: -5 }, { side: -8, long: 5 }]); A.equal(q.right, 2); A.equal(q.left, 1); near(q.side, 4.667, .01);
// Milestones
const ms = r => Object.fromEntries(T.milestones(r, G).map(m => [m.n, m])); let m = ms([]); A.equal(m['Lowest 18 holes'].have, null); A.deepEqual(m['Lowest 18 holes'].done, []); A.equal(m['Rounds finished'].goal, 1);
m = ms([rd([], { players: [{ s: [1, 2, 3, ...Array(15).fill(5)], p: Array(18).fill(2) }] })]); A.equal(m['Holes in one'].have, 1); A.equal(m['Eagles'].have, 2); A.equal(m['Birdies or better'].have, 3); A.equal(m['Pars or better in a row'].have, 3); A.deepEqual(m['Lowest 18 holes'].done, [100, 90]); A.equal(m['Lowest 18 holes'].goal, 80); A.equal(m['Rounds with no three-putt'].have, 1); A.equal(m['Birdie every hole at one course'].have, 17);
A.equal(ms([rd([], { team: 'ambrose' })])['Rounds finished'].have, 0);
const y = T.year([rd([[{ x: 0, y: 0, c: 'd' }, { x: 0, y: 231, c: 'i' }]]), rd([], { date: '2025-01-01' })], '2026', G); A.equal(y.rounds, 1); A.equal(y.far.d, 231); A.equal(y.pars, 18); A.equal(T.year([], '2026', G), null);
const t0 = Date.now(); for (let i = 0; i < 20; i++) P(100 + i * 7, { head: 3, side: 1, temp: 14, up: 4 }, 210); console.log('distance and direction tools pass,', ((Date.now() - t0) / 20).toFixed(1), 'ms a shot');
