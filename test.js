const G = require('./golf.js'), A = require('assert');
const C = (sr = 0, slope = 0, n = 18) => ({ ...G.defaultCard(n), sr, slope });
const mk = (id, date, s, card = C(71, 128), o = {}) => ({ id, date, done: true, idx: s.map((_, i) => i), card, course: { id: 'x' }, players: [{ s, dh: null }], ...o });
// default cards hit the par they are told
for (const [h, p] of [[18, 72], [18, 70], [18, 67], [18, 73], [18, 54], [9, 36], [9, 32], [9, 27]]) A.equal(G.sum(G.defaultCard(h, p).par), p, h + '/' + p);
A.deepEqual([...G.defaultCard(18).si].sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1));
// Daily Handicap by hand: 18.4*128/113 = 20.8425; +(71-72) = 19.8425; x.93x.9986 = 18.4276 -> 18; women x1.0483 = 19.3447 -> 19
const r = mk('a', '2026-01-01', Array(18).fill(5));
A.equal(G.dailyHandicap(18.4, r, 'm'), 18); A.equal(G.dailyHandicap(18.4, r, 'w'), 19); A.equal(G.dailyHandicap(null, r, 'm'), null);
// plus handicap gives shots back on the easiest holes; big handicaps go round twice
A.equal(G.sum(G.shotsFor(r, 18)), 18); A.equal(G.sum(G.shotsFor(r, 25)), 25); A.equal(G.sum(G.shotsFor(r, -2)), -2); A.equal(G.shotsFor(r, -2)[15], -1); A.equal(G.shotsFor(r, 1)[5], 1);
// published formula and net double bogey agree: (36 - pts + DH + par - SR) x 113/slope
const s = [5, 6, 3, 7, 4, 9, 4, 5, 6, 4, 4, 5, 5, 12, 5, 3, 6, -1], q = mk('b', '2026-01-02', s); q.players[0].dh = 18;
const t = G.tally(q, q.players[0]);
A.ok(Math.abs(G.differential(q, 18) - (36 - t.pts + 18 + 72 - 71) * 113 / 128) < 1e-9);
// table for fewer than 20 scores
const d = [20, 18, 22, 19, 25, 17]; A.equal(G.index(d.slice(0, 2)), null); A.equal(G.index(d.slice(0, 3)).value, 16); A.equal(G.index(d.slice(0, 4)).value, 17); A.equal(G.index(d.slice(0, 5)).value, 18); A.equal(G.index(d).value, 16.5);
A.equal(G.index([...Array(12).fill(30), ...Array(8).fill(10)]).value, 10); A.equal(G.index([5, ...Array(20).fill(12)]).value, 12);
// two nines make one score
const n1 = { ...mk('n1', '2026-02-01', Array(9).fill(5)), idx: [0, 1, 2, 3, 4, 5, 6, 7, 8] }, n2 = { ...mk('n2', '2026-02-02', Array(9).fill(5)), idx: [9, 10, 11, 12, 13, 14, 15, 16, 17] };
const h = G.handicap([n1, n2], 'm'); A.equal(h.count, 1); A.equal(h.half, false); A.equal(G.handicap([n1], 'm').half, true);
A.equal(h.steps.length, 1);
// caps: 21+ scores, sudden rise is held to low + 3 + half, never past low + 5
const tot = (i, v) => ({ ...mk('t' + i, `2026-${String(1 + (i / 28 | 0)).padStart(2, '0')}-${String(1 + i % 28).padStart(2, '0')}`, Array(18).fill(0), C(72, 113)), total: v });
const many = [...Array(20).keys()].map(i => tot(i, 82)).concat([...Array(20).keys()].map(i => tot(20 + i, 102)));
const hm = G.handicap(many, 'm'); A.equal(hm.steps[19].v, 10); A.equal(hm.value, 15);
// stats: green in regulation, scrambling
const st = mk('s', '2026-03-01', [4, 5, 3, ...Array(15).fill(0)]); Object.assign(st.players[0], { p: [2, 1, 1], f: [2, 1], b: [0, 1, 0], x: [] });
const o = G.stats([st]); A.deepEqual(o.gir, [1, 3]); A.deepEqual(o.scr, [1, 2]); A.deepEqual(o.fw, [2, 1, 1, 0]); A.deepEqual(o.sand, [0, 1]);
// games: match 2 up etc.
const g = mk('g', '2026-03-02', Array(18).fill(4)); g.players = [{ s: Array(18).fill(4), dh: 0 }, { s: Array(18).fill(5), dh: 0 }];
const gm = G.games(g); A.deepEqual(gm.over, [10, 8, 0]); A.deepEqual(gm.skins, [18, 0]);
// nine-hole course played twice
const tw = mk('w', '2026-04-01', Array(18).fill(5), G.defaultCard(9)); tw.idx = [...Array(18).keys()].map(i => i % 9); A.equal(G.sum(G.parOf(tw)), 72); A.equal(G.sum(G.shotsFor(tw, 20)), 20);
console.log('all scoring and handicap checks pass');
