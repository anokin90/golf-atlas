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
console.log(`swing detection passes: full swings ${(full[0] * 100).toFixed(1)}%, half swings ${(half[0] * 100).toFixed(1)}% (made-up motion). A throw is taken for a swing ${(thr * 100).toFixed(0)}% of the time`);

if (process.argv[2] === 'write') {
  const fs = require('fs'); seed = 99; const cases = []; const add = (name, rec, sens = 1) => cases.push({ name, sens, samples: rec, swings: run(rec, { sens }).map(e => ({ t: e.t, peak: e.peak })) });
  for (let i = 0; i < 6; i++) add('full swing ' + (i + 1), record([walk(1.5), ...swing(), walk(1)])); add('two swings', record([...swing(), still(2.5), ...swing()])); add('soft swing, taught', record([...swing({ peak: 7.6, tb: .9 })]), .57);
  for (const n of ['walking', 'waving', 'clapping', 'putting', 'dropping the bag']) add(n, NOT[n]().slice(0, 300));
  fs.mkdirSync('watch/vectors', { recursive: true }); fs.writeFileSync('watch/vectors/swing.json', JSON.stringify(cases)); console.log('saved', cases.length, 'recordings:', cases.map(c => c.swings.length).join(' '));
}
