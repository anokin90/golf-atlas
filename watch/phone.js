// The phone's side of a shared round, for the watch apps' tests. Uses the web app's own live.js against Firebase's local emulators.
//   node --experimental-eventsource watch/phone.js <folder for the codes>
const A = require('assert'), fs = require('fs'), path = require('path'), dir = process.argv[2], Live = require('../live.js');
const cfg = { apiKey: 'x', databaseURL: 'http://127.0.0.1:9000', ns: process.env.NS || 'demo-golf-default-rtdb', authURL: 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1', tokenURL: 'http://127.0.0.1:9099/securetoken.googleapis.com/v1' };
const mem = new Map(), until = async (f, what, ms = 90000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw Error('timed out: ' + what); await new Promise(r => setTimeout(r, 100)); } };
const file = n => path.join(dir, n), put = (n, v) => { fs.writeFileSync(file(n) + '.t', v); fs.renameSync(file(n) + '.t', file(n)); };
(async () => {
  fs.mkdirSync(dir, { recursive: true }); for (const n of ['code', 'watch-code']) fs.rmSync(file(n), { force: true }); fs.writeFileSync(file('cloud.json'), JSON.stringify(cfg));
  await Live.start({ config: cfg, store: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) } }); await Live.token(); Live.clubs(() => [{ n: 'Driver', d: 210 }, { n: '7 iron', d: 140 }, { n: 'Putter', d: 0 }]);
  const card = { name: 'White', par: [4, 4, 3, 5, 4, 4, 3, 4, 5], si: [7, 11, 15, 3, 9, 1, 17, 13, 5], m: [], g: [[0, 380]], t: [[0, 0], [30, 400]], sr: 0, slope: 0 };
  const r = { id: 'r1', date: '2026-12-26', course: { id: 'ow1', name: 'Test Links', st: 'NSW' }, card, idx: [0, 1, 2, 3, 4, 5, 6, 7, 8], players: [{ name: 'Ann', dh: 12, s: [] }, { name: 'Bob', dh: 5, s: [5] }] };
  // The first wait is long: the watch app's tests may still be compiling
  r.live = await Live.host(r); Live.push(r); let swings = {}; Live.follow('rounds/' + r.live.id, v => { if (v) { Live.merge(r, v); swings = v.swings?.p0 || {}; } }); put('code', r.live.code);
  await until(() => r.players[0].s[0] === 4 && r.players[0].p?.[0] === 2, 'the watch’s first score and putts', 900000); const w = await until(() => Object.values(swings)[0], 'a swing from the watch'); A.ok(w.t > 1.6e9 && w.t < 4e9, 'swing time in seconds'); A.equal(w.lat, -33.9); A.equal(w.tempo, 3.1);
  r.players[0].s[1] = 6; Live.push(r); await until(() => r.players[0].s[2] === 3, 'the watch answering the phone’s score'); console.log('phone: joined round works both ways');
  // The other way round: a round that began on the watch
  const c = await until(() => fs.existsSync(file('watch-code')) && fs.readFileSync(file('watch-code'), 'utf8').trim(), 'a code from the watch'); const v = await until(async () => { const v = await Live.open(c); return v.scores?.p0?.h1 && v; }, 'the watch’s scores'); const q = Live.seat(v, 'p0', { name: 'Ann' });
  A.equal(q.players[0].name, 'Ann'); A.deepEqual(q.players[0].s.slice(0, 2), [5, 3]); A.equal(q.players[0].p[0], 2); A.equal(q.course.name, 'Watch Links'); A.deepEqual(q.card.par, [4, 3, 5]); A.deepEqual(q.idx, [0, 1, 2]); A.deepEqual(q.card.g[0], [10, 20]);
  console.log('phone: a round from the watch opens on the phone'); process.exit(0);
})().catch(e => { console.error('PHONE FAIL', e.message); process.exit(1); });
