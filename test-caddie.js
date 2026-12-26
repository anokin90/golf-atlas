const { SG, Caddie: K } = require('./caddie.js'), A = require('assert'), fs = require('fs'), near = (a, b, t = 1e-6, m) => A.ok(Math.abs(a - b) <= t, `${m || ''} ${a} vs ${b}`);
const src = process.argv[2]; let n = 0;
if (src) { const c = JSON.parse(fs.readFileSync(src)); for (const e of c.expected) { const m = e.feet != null ? e.feet * .3048 : e.yards * .9144; near(SG.expected(e.lie, m), e.expected, 1e-6, JSON.stringify(e)); n++; } }
// README worked example: tee 410 y, fairway 150 y, 20 ft, 3 ft on a par 4 is level with the Tour
const sh = [{ l: 'tee', d: 410 * .9144 }, { l: 'fairway', d: 150 * .9144 }, { l: 'green', d: 20 * .3048 }, { l: 'green', d: 3 * .3048 }], h = SG.hole({ par: 4, score: 4, sh });
near(h.total, SG.expected('tee', 410 * .9144) - 4); near(h.shots[1].v, 2.945 - 1.87 - 1); A.deepEqual(h.shots.map(s => s.c), ['tee', 'app', 'putt', 'putt']); near(h.cat.tee + h.cat.app + h.cat.putt, h.total);
// score that does not match the logged shots falls back to length; a penalty counts against the shot that caused it
A.equal(SG.hole({ par: 4, score: 6, sh }).shots, null); A.equal(SG.hole({ par: 4, score: 5, sh: [{ ...sh[0], pn: 1 }, ...sh.slice(1)] }).shots.length, 4);
near(SG.hole({ par: 4, score: 5, len: 400 * .9144 }).total, 3.99 - 5); near(SG.hole({ par: 4, score: 5, putts: 2, fp: 6.096 }).cat.putt, -.13);
// a level 15 loses about 13.7 to scratch and 19.1 to the Tour; tougher company always gives a lower number
near(SG.shift(15).total - SG.shift(0).total, 13.7, .15); near(SG.shift(0).total, 5.4); A.ok(SG.shift(15).total > SG.shift(10).total); A.equal(SG.shift(null).total, 0);
const s = SG.summary([{ par: 4, score: 4, sh }], null); near(s.tee, h.cat.tee * 14); near(s.total, h.total * 18); A.equal(SG.summary([], 5).total, null);
// bag: gaps are filled in order, the player's own numbers never change
const bag = K.fill(K.SET.map(([n], i) => ({ id: 'c' + i, n, d: n === 'Driver' ? 220 : n === '7 iron' ? 138 : 0 }))); A.equal(bag[0].d, 220); A.equal(bag[6].d, 138); for (let i = 1; i < bag.length; i++) A.ok(bag[i].d < bag[i - 1].d, bag[i].n); A.ok(bag[1].est);
// names people type themselves; the order of the bag makes no difference
for (const [n, d] of [['3 Hybrid', 182], ['4h', 172], ['4 hybrid', 172], ['7W', 172], ['3-wood', 195], ['PW', 106], ['pitching wedge', 106], ['56 degree', 78], ['5i', 160], ['Iron 8', 129], ['driver', 210], ['Mini driver', 210], ['Putter', 0], ['Chipper', 0], ['New club', 0]]) A.equal(K.typ(n), d, n);
A.deepEqual(K.fill([{ n: '3 Hybrid', d: 0 }, { n: 'Driver', d: 210 }, { n: 'Thing', d: 0 }]).map(c => c.d), [182, 210, 0]); A.equal(K.kind('4 h'), 'w'); A.equal(K.kind('56 degree'), 'i');
A.equal(K.suggest({ clubs: bag.slice().reverse(), d: 138 }).club.n, '7 iron');
const say = o => K.suggest({ clubs: bag, ...o });
A.equal(say({ d: 138 }).club.n, '7 iron'); A.equal(say({ d: 138, adj: 11 }).club.n, '6 iron'); A.equal(say({ d: 128, lie: 'rough' }).club.n, '7 iron'); A.equal(say({ d: 30 }).club.n, 'Lob wedge'); A.ok(say({ d: 30 }).part < 60);
A.equal(say({ d: 400, lie: 'tee' }).club.n, 'Driver'); A.equal(say({ d: 400 }).club.n, '3 wood'); A.equal(K.kind(say({ d: 300, lie: 'sand' }).club.n), 'i'); A.equal(K.suggest({ clubs: [], d: 100 }), null);
// fairway: 40 m wide, straight, 120 to 330 m out, pinched to 8 m past 190: driver would need the narrow part
const ball = [0, 0], green = [0, 380], wide = [[-20, 120], [20, 120], [20, 330], [-20, 330]], pinch = [[-20, 120], [20, 120], [20, 195], [4, 200], [4, 330], [-4, 330], [-4, 200], [-20, 195]], far = [[200, 100], [240, 100], [240, 330], [200, 330]];
A.deepEqual(K.fairways(ball, green, [far, wide]), [wide]); const L = K.landing(ball, green, 200, [wide]); near(L.p[0], 0, 1.5); near(L.w, 40, 4); near(K.span(ball, green, [wide]).from, 120, 6); near(K.span(ball, green, [wide]).to, 330, 6);
A.equal(say({ d: 380, lie: 'tee', ball, green, fw: [wide] }).club.n, 'Driver'); const p = say({ d: 380, lie: 'tee', ball, green, fw: [pinch] }); A.ok(p.club.d < 195 && p.club.d > 170, p.club.n); A.equal(p.skip.n, 'Driver');
A.deepEqual(K.averages([['a', 100], ['a', 110], ['a', 150], ['b', 3]]), { a: { n: 3, d: 110 } });
console.log('strokes gained and club checks pass' + (n ? `, including ${n} published reference values` : ''));
