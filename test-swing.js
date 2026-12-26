// Run with: node test-swing.js            (add "write" to save the recordings the watch apps are tested against)
// The motion here is made up from the published shape of a golf swing, not recorded from a person. It proves the rules do
// what they say. How well they do on real wrists can only be measured on real wrists.
const A = require('assert'), S = require('./swing.js');
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, U = (a, b) => a + (b - a) * rnd(), N = s => (rnd() + rnd() + rnd() + rnd() - 2) * s * 1.7;
const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); }, axis = () => unit([U(-1, 1), U(-1, 1), U(-1, 1)]), bend = (u, a) => { const w = axis(), d = w[0] * u[0] + w[1] * u[1] + w[2] * u[2], p = unit(w.map((x, i) => x - d * u[i])); return u.map((x, i) => x * Math.cos(a) + p[i] * Math.sin(a)); };
// Join pieces into one recording: each piece is [seconds, f(time into the piece) -> turning speed about 3 axes]
function record(parts, hz = 50, noise = .15) { const o = []; let t0 = 0, t = 0; for (const [d, f] of parts) { while (t < t0 + d) { const v = f(t - t0); o.push([+t.toFixed(3), ...v.map(x => +Math.max(-34.9, Math.min(34.9, x + N(noise))).toFixed(2))]); t += (1 + N(.03)) / hz; } t0 += d; } return o; }
const still = d => [d, () => [0, 0, 0]], turn = (u, w) => u.map(x => x * w);
const walk = d => { const u = axis(), w = U(1.5, 3.8), f = U(.8, 1.1); return [d, t => turn(u, w * Math.sin(2 * Math.PI * f * t))]; };
function swing({ peak = U(14, 28), tb = U(.65, 1.1), td = U(.22, .36), tilt = U(0, .5), waggle = rnd() < .4 } = {}) {
  const u = axis(), ub = bend(u, tilt), uf = bend(u, U(0, .4)), turnBack = U(1.6, 3), wb = turnBack * Math.PI / 2 / tb, top = U(.02, .12), tf = U(.2, .4), w = waggle ? U(.8, 1.4) : 0;
  return [still(U(.3, 1.2)), [w ? 1 : .01, t => turn(u, w * Math.sin(4 * Math.PI * t))], still(U(.2, .6)), [tb, t => turn(ub, -wb * Math.sin(Math.PI * t / tb))], [top, () => [0, 0, 0]], [td, t => turn(u, peak * Math.sin(Math.PI / 2 * t / td) ** 1.6)], [tf, t => turn(uf, peak * Math.cos(Math.PI / 2 * t / tf) ** 1.3)], still(U(.6, 1.5))];
}
const run = (rec, o) => { const d = new S.Detector(o), e = []; for (const q of rec) { const r = d.push(...q); if (r) e.push(r); } return e; };

// Full and half swings, many styles, two sampling rates
const rate = (n, make, o) => { let hit = 0, extra = 0; for (let i = 0; i < n; i++) { const e = run(make(), o); if (e.length) hit++; extra += Math.max(0, e.length - 1); } return [hit / n, extra / n]; };
const full = rate(600, () => record([walk(U(2, 6)), ...swing(), walk(U(2, 6))], rnd() < .5 ? 50 : 100)), half = rate(400, () => record([walk(3), ...swing({ peak: U(11, 15), tb: U(.5, .8) }), walk(3)]));
A.ok(full[0] > .97 && full[1] < .01, 'full swings ' + full); A.ok(half[0] > .93, 'half swings ' + half);
// The moment is right: within a tenth of a second of the fastest point
{ let bad = 0; for (let i = 0; i < 200; i++) { const rec = record([walk(3), ...swing(), walk(2)]), m = rec.reduce((a, q) => Math.hypot(q[1], q[2], q[3]) > Math.hypot(a[1], a[2], a[3]) ? q : a), e = run(rec)[0]; if (!e || Math.abs(e.t - m[0]) > .1) bad++; } A.ok(bad < 8, 'timing ' + bad); }
// Two swings close together are two swings
{ let n = 0; for (let i = 0; i < 100; i++) n += run(record([walk(2), ...swing(), still(3), ...swing(), walk(2)])).length; A.ok(n > 190 && n < 206, 'pairs ' + n); }

// Everything else a wrist does on a course
const osc = (d, w, f, sharp = 1) => { const u = axis(); return [d, t => { const s = Math.sin(2 * Math.PI * f * t); return turn(u, w * Math.sign(s) * Math.abs(s) ** sharp); }]; };
const NOT = {
  walking: () => record([walk(40)]), jogging: () => record([osc(20, U(5, 8), 1.4)]), putting: () => record([still(1), osc(1.6, U(.8, 1.8), .6), still(1)]),
  waving: () => record([still(1), osc(3, U(5, 8), U(1.8, 2.5)), still(1)]), clapping: () => record([osc(4, U(3, 6), U(3, 4), 3)]), 'looking at the watch': () => record([walk(3), [.35, t => turn([1, 0, 0], U(5, 8) * Math.sin(Math.PI * t / .35))], still(2), [.35, t => turn([1, 0, 0], -6 * Math.sin(Math.PI * t / .35))], walk(3)]),
  'pulling a club out': () => record([still(1), [.6, t => turn(axis(), 4)], still(.5), [.8, t => turn([0, 1, 0], 5 * Math.sin(Math.PI * t / .8))], still(1)]), 'cart ride': () => record([[20, () => [N(1.6), N(1.6), N(1.6)]]]), 'dropping the bag': () => record([still(1), [.2, t => turn([0, 0, 1], 12 * Math.sin(Math.PI * t / .2))], still(2)]),
  'raking a bunker': () => record([osc(12, U(2.5, 4.5), .7)]), 'putting the flag back': () => record([still(1), osc(2, 3, .5), still(1)])
};
for (const [n, f] of Object.entries(NOT)) { let e = 0; for (let i = 0; i < 80; i++) e += run(f()).length; A.equal(e, 0, `${n} was taken for a swing ${e} times`); }
// A throw really does look like a swing. Known limit, measured so it is not a surprise
const thr = rate(200, () => record([still(1), ...swing({ peak: U(14, 22), tb: .4 }).slice(3, 7), still(1)]))[0];
// Gaps in the recording, repeated times, empty input: no crash, no made-up swing
{ const d = new S.Detector(); A.equal(d.push(1, 0, 0, 0), null); A.equal(d.push(1, 30, 0, 0), null); A.equal(d.push(5, 30, 0, 0), null); A.equal(d.push(5.02, 1, 0, 0), null); }
// Softer swings need a softer setting, learnt from three swings
{ const soft = () => record([walk(2), ...swing({ peak: U(6.8, 8.5), tb: .9 }), walk(2)]); A.ok(rate(100, soft)[0] < .1); const k = S.teach([7.5, 8, 7]); A.ok(k >= .55 && k < .6, 'taught ' + k); A.ok(rate(200, soft, { sens: k })[0] > .85, 'soft ' + rate(200, soft, { sens: k })); A.equal(S.teach([20]), 1); A.equal(S.teach([25, 24, 26]), 1.44); let e = 0; for (let i = 0; i < 60; i++) e += run(NOT.walking(), { sens: k }).length; A.equal(e, 0); }

// Practice swings beside the ball become one shot
A.deepEqual(S.shots([{ t: 1, x: 0, y: 0 }, { t: 9, x: 2, y: 1 }, { t: 200, x: 3, y: 180 }]).map(s => [s.n, s.t]), [[2, 9], [1, 200]]);
// Standing still, with the usual few metres of GPS wobble
{
  let t = 0; const f = [], go = (a, b, v = 1.4) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(d / v); for (let i = 0; i < n; i++) f.push({ t: t++, x: a[0] + (b[0] - a[0]) * i / n + N(1.5), y: a[1] + (b[1] - a[1]) * i / n + N(1.5), r: 6 }); }, wait = (p, s) => { for (let i = 0; i < s; i++) f.push({ t: t++, x: p[0] + N(2), y: p[1] + N(2), r: 6 }); };
  wait([0, 0], 60); go([0, 0], [10, 200]); wait([10, 200], 35); go([10, 200], [0, 330]); wait([0, 330], 30); go([0, 330], [0, 360]); wait([0, 360], 90);
  const s = S.stops(f); A.equal(s.length, 4, JSON.stringify(s)); s.forEach((q, i) => A.ok(Math.hypot(q.x - [0, 10, 0, 0][i], q.y - [0, 200, 330, 360][i]) < 4)); A.equal(S.stops(f.map(q => ({ ...q, r: 60 }))).length, 0); A.equal(S.stops([]).length, 0);
  const green = [0, 362], on = p => Math.hypot(p[0], p[1] - 362) < 14, P = o => S.place({ marks: s, tee: [0, 0], green, onGreen: on, ...o });
  A.deepEqual(P({ n: 3 }).map(q => Math.round(q.y / 10)), [0, 20, 33]); // par four in five with two putts: three shots, all found
  A.equal(P({ n: 2 }).length, 2); A.ok(P({ n: 2 })[0].y < 10); const m = P({ n: 5 }); A.equal(m.length, 5); A.equal(m.filter(q => q.made).length, 2); A.ok(m.every((q, i) => !i || q.y >= m[i - 1].y - 5)); A.deepEqual(P({ n: 0 }), []); A.deepEqual(S.place({ n: 2, marks: [], green }), []);
  // Looking for a ball and walking back do not beat real shots. A swing beats a longer pause
  const w = [{ t: 0, x: 0, y: 0, swing: true }, { t: 100, x: 40, y: 150, w: 60 }, { t: 200, x: 5, y: 210, swing: true }, { t: 300, x: 60, y: 120, w: 60 }, { t: 400, x: 0, y: 340, swing: true }]; A.deepEqual(P({ marks: w, n: 3 }).map(q => q.y), [0, 210, 340]); A.ok(P({ marks: w, n: 3 }).every(q => q.sure));
  // No stop on the tee: the tee itself is used
  A.deepEqual(P({ marks: w.slice(2), n: 3 }).map(q => q.y), [0, 210, 340]);
}

/* ---------- putts ---------- */
const putt = ({ pk = U(.8, 2.6), r = U(1.6, 2.5), td = U(.2, .36) } = {}) => { const u = axis(), ub = bend(u, U(0, .25)), tb = td * r, wb = pk * td / tb * U(.95, 1.1); return [still(U(.6, 2.5)), [tb, t => turn(ub, -wb * Math.sin(Math.PI * t / tb))], [td, t => turn(u, pk * Math.sin(Math.PI / 2 * t / td))], [U(.3, .55), t => turn(u, pk * Math.max(0, Math.cos(Math.PI / 2 * t / .42)))], still(U(.5, 2))]; };
const strokes = rec => { const d = new S.Putting(), e = []; for (const q of rec) { const r = d.push(...q); if (r) e.push(r); } return e; }, soft = (parts, hz = 50) => record(parts, hz, .05);
const step = () => [[U(.5, .9), t => turn([.6, .8, 0], U(.5, 1.4))], still(.4)], fidget = () => { const u = axis(), w = U(.5, 2.2), f = U(.3, .9); return [U(1.5, 4), t => turn(u, w * Math.sin(2 * Math.PI * f * t) + .3 * Math.sin(9 * t))]; };
let one = 0; for (let i = 0; i < 400; i++) one += strokes(soft([walk(4), ...putt(), walk(3)], rnd() < .5 ? 50 : 100)).length === 1; A.ok(one > 384, 'one putt, one stroke: ' + one);
for (const [n, f] of Object.entries({ 'standing, then walking off': () => soft([walk(4), still(3), walk(3)]), walking: NOT.walking, jogging: NOT.jogging, waving: NOT.waving, 'raking a bunker': NOT['raking a bunker'], 'cart ride': NOT['cart ride'] })) { let e = 0; for (let i = 0; i < 80; i++) e += strokes(f()).length; A.ok(e <= 2, `${n} was taken for a putt ${e} times in 80`); }
{ let e = 0; for (let i = 0; i < 150; i++) { const rec = record([walk(3), ...swing(), walk(3)]), h = run(rec)[0]; e += strokes(rec).filter(q => !h || q.t > h.t - .1).length; } A.ok(e <= 2, `the end of a full swing was taken for a putt ${e} times in 150`); } // a waggle before it can be: only strokes after the last full swing count
// Whole greens: practice strokes, tap-ins, standing about. With and without the kind of fidgeting that has a putt's exact shape
const greens = fid => { let ok = 0; for (let i = 0; i < 300; i++) { const n = 1 + Math.floor(rnd() * 3), a = [walk(5), still(3)]; for (let k = 0; k < n; k++) { for (let j = Math.floor(rnd() * 3); j > 0; j--) a.push(...putt(), ...step()); a.push(...putt(), walk(U(2.5, 12)), still(U(1, 6))); for (let w = Math.floor(rnd() * 3); w > 0; w--) a.push(walk(U(1.5, 8)), still(U(1, 8)), ...(fid ? [fidget(), still(U(.5, 3))] : [])); } ok += strokes(soft(a)).filter(e => !e.again).length === n; } return ok / 300; };
const calm = greens(false), busy = greens(true); A.ok(calm > .85, 'greens ' + calm); A.ok(busy > .55, 'busy greens ' + busy);

/* ---------- filling in the hole ---------- */
for (const d of [null, 0, .5, 1, 3, 6, 10, 14, 30]) { const p = S.putting(d); A.ok(Math.abs(p.reduce((a, b) => a + b) - 1) < .03 && p.every(v => v > 0), d + ' ' + p); }
A.deepEqual(['s', 'n', 'u'].map(k => S.likely({ par: 4, extra: .9, shots: 3, felt: true, strokes: 2, first: 5 })[k]), [5, 3, 2]); A.equal(S.likely({ par: 4, shots: 2, felt: true, first: 1 }).s, 3); A.equal(S.likely({ par: 3, shots: 1, felt: true, first: 6, score: 3 }).u, 2);
A.equal(S.likely({ par: 4, score: 4, pen: 1, putt: 2 }).n, 1); A.equal(S.likely({ par: 4, score: 1 }).u, 0); A.equal(S.likely({ par: 4, score: 1, putt: 3 }), null); A.equal(S.likely({ par: 5, shots: 5, felt: true, pen: 1, strokes: 2 }).s, 8);
A.ok(S.side([-20, 100], [[0, 0], [0, 300]]) < -19); A.ok(S.side([15, 100], [[0, 0], [0, 300]]) > 14); A.ok(S.side([100, 230], [[0, 0], [0, 200], [200, 200]]) < 0, 'left of the second part of a dogleg');
{ const G = [0, 400], on = p => Math.hypot(p[0], p[1] - 400) < 12, T = (marks, o) => S.tally({ marks, tee: [0, 0], green: G, onGreen: on, ...o }).n;
  A.equal(T([{ t: 1, x: 0, y: 0, swing: 1 }, { t: 2, x: 9, y: 210, swing: 1 }, { t: 3, x: 9, y: 214, swing: 1 }, { t: 4, x: 0, y: 370, swing: 1 }, { t: 5, x: 0, y: 402, swing: 1 }]), 3); A.equal(T([{ t: 4, x: 0, y: 370, swing: 1 }]), 3, 'a gap too long for one shot'); A.equal(T([]), 2); A.equal(S.tally({ marks: [], green: G }).n, 0); A.equal(T([{ t: 1, x: 0, y: 0, w: 60 }, { t: 2, x: 0, y: 200, w: 30 }, { t: 3, x: 40, y: 195, w: 90 }, { t: 4, x: 0, y: 375, w: 30 }]), 3, 'looking about for a ball'); }
// Whole made-up holes, played by a rule the sums above don't know, to see how often the filled-in numbers are right
const fill = { watch: [0, 0, 0], phone: [0, 0, 0], card: [0, 0, 0] }, HOLES = 3000;
for (let i = 0; i < HOLES; i++) {
  const par = [3, 4, 4, 4, 5][Math.floor(rnd() * 5)], L = par === 3 ? U(120, 180) : par === 4 ? U(290, 400) : U(440, 500), green = [0, L], at = []; let p = [0, 0]; const on = q => Math.hypot(q[0], q[1] - L) < 13, gps = (q, e) => [q[0] + N(e), q[1] + N(e)];
  while (!on(p) && at.length < 9) { at.push(p); const d = Math.hypot(p[0] - green[0], p[1] - green[1]), hit = d > 200 ? U(150, 215) : d * U(.72, 1.08), a = Math.atan2(green[0] - p[0], green[1] - p[1]) + N(d > 60 ? .1 : .16), bad = rnd() < .08 ? U(.2, .5) : 1; p = [p[0] + Math.sin(a) * hit * bad, p[1] + Math.cos(a) * hit * bad]; }
  const first = Math.max(.4, Math.hypot(p[0] - N(5), p[1] - L - N(5))), one = Math.min(.97, 1.35 / first ** .95), three = Math.min(.45, .012 * first ** 1.25), z = rnd(), u = z < one ? 1 : z > 1 - three ? 3 : 2, s = at.length + u; let t = 0; const w = [], ph = [];
  for (const q of at) { t += 100; if (rnd() < .3) { const g = gps(q, 3); w.push({ t: t - 9, x: g[0], y: g[1], swing: true }); } if (rnd() < .95) { const g = gps(q, 3); w.push({ t, x: g[0], y: g[1], swing: true }); } if (rnd() < .82) { const g = gps(q, 4); ph.push({ t, x: g[0], y: g[1], w: U(18, 90) }); } if (rnd() < .22) ph.push({ t: t + 40, x: q[0] + N(25), y: q[1] + U(20, 90), w: U(18, 60) }); }
  const felt = Math.max(0, u + (rnd() < .12 ? -1 : rnd() < .25 ? 1 : 0)), fp = Math.max(.3, first + N(1.5)), say = (k, o) => { const g = S.likely({ par, extra: .9, ...o }); fill[k][0] += g.s === s; fill[k][1] += Math.abs(g.s - s) <= 1; fill[k][2] += g.u === u; }, c = S.tally({ marks: w, tee: [0, 0], green, onGreen: on }), d = S.tally({ marks: ph, tee: [0, 0], green, onGreen: on });
  say('watch', { shots: c.n, felt: c.felt, strokes: felt, first: fp }); say('phone', { shots: d.n, felt: d.felt, first: fp }); say('card', { score: s });
}
const pct = v => Math.round(v / HOLES * 100) + '%'; A.ok(fill.watch[0] / HOLES > .6 && fill.watch[1] / HOLES > .93, 'watch ' + fill.watch); A.ok(fill.phone[0] / HOLES > .4 && fill.phone[1] / HOLES > .8, 'phone ' + fill.phone);
console.log(`filled-in holes, on made-up golf: with a watch the score is right ${pct(fill.watch[0])} (within one ${pct(fill.watch[1])}), putts ${pct(fill.watch[2])}; phone only ${pct(fill.phone[0])} (${pct(fill.phone[1])}), putts ${pct(fill.phone[2])}; putts from the score alone ${pct(fill.card[2])}. Putts counted right on ${pct(calm*HOLES)} of greens, ${pct(busy*HOLES)} with fidgeting`);
console.log(`swing detection passes: full swings ${(full[0] * 100).toFixed(1)}%, half swings ${(half[0] * 100).toFixed(1)}% (made-up motion). A throw is taken for a swing ${(thr * 100).toFixed(0)}% of the time`);

if (process.argv[2] === 'write') {
  const fs = require('fs'); seed = 99; const cases = []; const add = (name, rec, sens = 1) => cases.push({ name, sens, samples: rec, swings: run(rec, { sens }).map(e => ({ t: e.t, peak: e.peak })) });
  for (let i = 0; i < 6; i++) add('full swing ' + (i + 1), record([walk(1.5), ...swing(), walk(1)])); add('two swings', record([...swing(), still(2.5), ...swing()])); add('soft swing, taught', record([...swing({ peak: 7.6, tb: .9 })]), .57);
  for (const n of ['walking', 'waving', 'clapping', 'putting', 'dropping the bag']) add(n, NOT[n]().slice(0, 300));
  const pc = [], ap = (name, rec) => pc.push({ name, samples: rec, strokes: strokes(rec).map(e => ({ t: e.t, again: e.again })) });
  ap('one putt', soft([walk(1.5), ...putt(), walk(1)])); ap('practice, then a putt', soft([walk(1.5), ...putt(), ...step(), ...putt(), walk(1)])); ap('two putts', soft([...putt(), walk(4), ...putt(), walk(1)])); ap('standing, then walking', soft([walk(2), still(2), walk(2)])); ap('full swing', record([...swing(), walk(1)]));
  const lk = []; for (let i = 0; i < 60; i++) { const q = { par: 3 + i % 3, extra: .45 + (i % 7) * .2, shots: i % 5 ? 1 + i % 6 : null, felt: true, strokes: i % 4 ? i % 4 : null, first: i % 3 ? +U(.5, 22).toFixed(1) : null, score: i % 6 === 1 ? 3 + i % 4 : null, putt: i % 8 === 3 ? i % 3 : null }, o = S.likely(q); lk.push({ ...q, out: o && [o.s, o.n, o.u, o.p] }); }
  const tl = []; for (let i = 0; i < 30; i++) { const L = U(130, 480), at = []; let y = N(3); while (y < L + 6 && at.length < 7) { at.push([Math.round(U(-20, 20) * (y > 20)), Math.round(y)]); if (rnd() < .3) at.push([at.at(-1)[0] + 3, at.at(-1)[1] + 2]); y += rnd() < .15 ? U(20, 60) : U(90, 215); } if (rnd() < .2) at.shift(); const green = [0, Math.round(L)]; tl.push({ at, green, n: S.tally({ marks: at.map((w, t) => ({ t, x: w[0], y: w[1], swing: true })), tee: [0, 0], green, onGreen: p => Math.hypot(p[0], p[1] - green[1]) < 12 }).n }); }
  fs.mkdirSync('watch/vectors', { recursive: true }); fs.writeFileSync('watch/vectors/fill.json', JSON.stringify({ putts: pc, likely: lk, tally: tl, learn: [[1, 4, 3], [1, 3, 4], [1, 3, 3], [.55, 4, 3], [1.6, 3, 4]].map(a => [...a, S.learn(...a)]) })); console.log('putt recordings:', pc.map(c => c.strokes.length).join(' ')); fs.writeFileSync('watch/vectors/swing.json', JSON.stringify(cases)); console.log('saved', cases.length, 'recordings:', cases.map(c => c.swings.length).join(' '));
}
