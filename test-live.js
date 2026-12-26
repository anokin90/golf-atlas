// Run with the Firebase emulators for auth (9099) and database (9000) running with cloud/rules.json:
//   node --experimental-eventsource test-live.js
const A = require('assert'), fs = require('fs'), G = require('./golf.js'), F = require('./formats.js');
const NS = process.env.NS || 'demo-golf-default-rtdb', DB = 'http://127.0.0.1:9000', CFG = { apiKey: 'x', databaseURL: DB, ns: NS, authURL: 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1', tokenURL: 'http://127.0.0.1:9099/securetoken.googleapis.com/v1' };
const sleep = ms => new Promise(r => setTimeout(r, ms)), until = async (f, what, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) A.fail('timed out: ' + what); await sleep(20); } };
const no = async (p, what) => { try { await p; } catch (e) { return e; } A.fail('was allowed: ' + what); };
// Each phone is its own copy of the module with its own storage and its own network switch
const src = fs.readFileSync(__dirname + '/live.js', 'utf8');
function phone() { const m = new Map(), net = { on: true, sent: 0 }, f = (...a) => { if (!net.on) return Promise.reject(new TypeError('offline')); if (a[1]?.method === 'PATCH') net.sent++; return fetch(...a); }, mod = { exports: {} }; new Function('module', 'fetch', 'localStorage', src)(mod, f, { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }); const L = mod.exports; L.net = net; L.mem = m; return L; }
const boot = async (o = {}) => { const p = phone(); p.bad = []; await p.start({ config: CFG, onReject: u => p.bad.push(u), ...o }); return p; };
const card = { name: 'White', par: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5], si: [7, 11, 15, 3, 9, 1, 17, 13, 5, 8, 12, 16, 4, 10, 2, 18, 14, 6], m: [], sr: 72, slope: 125 };
const round = names => ({ id: 'r' + Math.random().toString(36).slice(2), t: Date.now(), date: '2026-12-26', done: false, course: { id: 'ow1', name: 'The Australian Golf Club', st: 'NSW' }, card: JSON.parse(JSON.stringify(card)), idx: [...Array(18).keys()], players: names.map(([name, dh]) => ({ name, dh, s: [] })) });

(async () => {
  // Nothing set up: everything stays off and nothing throws
  { const p = phone(); A.equal(await p.start({ config: { apiKey: '', databaseURL: '' } }), false); A.equal(p.on(), false); const e = await no(p.token(), 'token without a project'); A.equal(e.kind, 'off'); }
  // The tree keeps up with changes from the server
  { const g = phone().graft; A.deepEqual(g(null, '/', { a: 1 }), { a: 1 }); A.deepEqual(g({ a: { b: 1 } }, '/a/c', 2), { a: { b: 1, c: 2 } }); A.deepEqual(g({ a: { b: 1 } }, '/a/b', null), null); A.deepEqual(g({ a: { b: 1 } }, '/', { a: { b: 1, d: 3 }, 'x/y': 4 }, true), { a: { b: 1, d: 3 }, x: { y: 4 } }); A.deepEqual(g({ a: 1, b: 2 }, '/', { a: null }, true), { b: 2 }); A.deepEqual(g({ s: { p: { h0: 4 } } }, '/s/p', { h1: 5 }, true), { s: { p: { h0: 4, h1: 5 } } }); }

  const [ann, bob, cat, eve] = await Promise.all([boot(), boot(), boot(), boot()]); await Promise.all([ann, bob, cat, eve].map(p => p.token()));
  // Ann shares a round for three, Bob joins as himself, Cat is not on the list and joins as an extra
  const ra = round([['Ann', 12], ['Bob', 5], ['Dee', 20]]); ra.players[0].s = [5, 4]; ra.live = await ann.host(ra); ann.push(ra); await until(() => !ann.waiting(), 'first send'); A.equal(ra.live.code.length, 6);
  A.equal((await no(bob.open('ABC'), 'short code')).kind, 'bad'); A.match((await no(bob.open('ZZZZZZ'), 'wrong code')).message, /No round/);
  const c = ra.live.code, vb = await bob.open(c.slice(0, 3).toLowerCase() + ' ' + c.slice(3)); A.deepEqual(bob.people(vb).map(p => p.name), ['Ann', 'Bob', 'Dee']); const rb = bob.seat(vb, 'p1', { name: 'Bob' });
  A.deepEqual(rb.players.map(p => p.name), ['Bob', 'Ann', 'Dee']); A.deepEqual(rb.players[1].s.slice(0, 2), [5, 4]); A.deepEqual(rb.ord, [1, 0, 2]); A.deepEqual(bob.view(rb).players.map(p => p.name), ['Ann', 'Bob', 'Dee']); A.equal(rb.players[0].dh, 5); A.deepEqual(rb.card.par, card.par);
  const rc = cat.seat(await cat.open(c), null, { name: 'Cat', dh: 9 }); A.deepEqual(rc.players.map(p => p.name), ['Cat', 'Ann', 'Bob', 'Dee']);
  // Everyone follows along live
  const log = { a: 0, b: 0, c: 0 }, F0 = [[ann, ra, 'a'], [bob, rb, 'b'], [cat, rc, 'c']]; F0.forEach(([p, r, k]) => p.follow('rounds/' + r.live.id, (v, why) => { if (why) A.fail(why); if (p.merge(r, v)) log[k]++; }));
  await until(() => ra.players.length === 4, 'Cat shows up for Ann'); A.equal(ra.players[3].name, 'Cat'); await until(() => rb.players.length === 4, 'Cat shows up for Bob');
  const set = (p, r, i, k, v) => { for (let j = r.players[i].s.length; j < k; j++) r.players[i].s[j] = null; r.players[i].s[k] = v; p.push(r); }, S = (p, r) => p.view(r).players.map(q => q.s.map(v => v || 0));
  const t0 = Date.now(); set(bob, rb, 0, 0, 4); await until(() => ra.players[1].s[0] === 4 && rc.players[2].s[0] === 4, 'Bob’s score reaches the others'); const lag = Date.now() - t0;
  set(cat, rc, 0, 0, 6); set(ann, ra, 2, 0, 7); set(ann, ra, 0, 2, 3); await until(() => JSON.stringify(S(ann, ra)) === JSON.stringify(S(bob, rb)) && JSON.stringify(S(bob, rb)) === JSON.stringify(S(cat, rc)) && rb.players[1].s[2] === 3, 'all three agree');
  A.deepEqual(F.play({ ...ann.view(ra), games: ['skins'] })[0].pts, F.play({ ...cat.view(rc), games: ['skins'] })[0].pts);
  // Corrections and clearing a hole travel too
  set(bob, rb, 0, 0, 5); await until(() => ra.players[1].s[0] === 5, 'correction'); set(bob, rb, 0, 0, null); await until(() => !ra.players[1].s[0], 'cleared'); set(bob, rb, 0, 0, 4); await until(() => ra.players[1].s[0] === 4, 'back');
  // Games are chosen once for everyone, and mean the same players on every phone
  ra.games = ['nassau', 'dots']; ra.sides = [[0, 1], [2, 3]]; ra.dots = [[[1, 'ctp']]]; ann.push(ra); await until(() => rb.games?.length === 2 && rc.dots?.length === 1, 'games arrive'); A.deepEqual(rb.sides, [[0, 1], [2, 3]]); { const pts = [[ann, ra], [bob, rb], [cat, rc]].map(([p, r]) => JSON.stringify(F.play(p.view(r)))); A.equal(pts[0], pts[1]); A.equal(pts[1], pts[2]); }
  // The card belongs to whoever shared the round
  ra.card.par[4] = 5; ann.push(ra); await until(() => rb.card.par[4] === 5, 'par change'); rb.card.par[4] = 3; bob.push(rb); await sleep(150); A.equal(ra.card.par[4], 5);

  // No signal for a few holes: scores wait on the phone, survive a restart, and go when signal is back
  bob.net.on = false; for (let k = 3; k < 7; k++) set(bob, rb, 0, k, 4); set(bob, rb, 0, 3, 6); await sleep(100); A.ok(bob.waiting() >= 1); A.ok(!ra.players[1].s[3]);
  set(ann, ra, 1, 5, 9); await until(() => rc.players[2].s[5] === 9, 'Ann fills in for Bob'); await sleep(60); A.equal(rb.players[0].s[5], 4, 'Bob’s own unsent score stays on his phone');
  const saved = JSON.parse(bob.mem.get('golf-live-1')).out; A.ok(JSON.stringify(saved).includes('/h6')); const bob2 = phone(); bob2.mem.set('golf-live-1', bob.mem.get('golf-live-1')); bob.stop(); await bob2.start({ config: CFG }); A.equal(bob2.me().uid, bob.me().uid);
  await until(() => !bob2.waiting(), 'sent after restart'); await until(() => ra.players[1].s[3] === 6 && ra.players[1].s[5] === 4 && ra.players[1].s[6] === 4, 'the others catch up'); const rb2 = JSON.parse(JSON.stringify(rb)); bob2.follow('rounds/' + rb2.live.id, v => bob2.merge(rb2, v)); await until(() => rb2.players[0].s[6] === 4, 'restored');
  // Many quick taps are few messages
  { const n = ann.net.sent; for (let i = 0; i < 40; i++) set(ann, ra, 0, 8, 2 + i % 7); await until(() => !ann.waiting(), 'taps'); A.ok(ann.net.sent - n < 12, `${ann.net.sent - n} messages for 40 taps`); const last = 2 + 39 % 7; await until(() => rc.players[1].s[8] === last, 'last tap wins'); }

  // Eve has the app but no code: she can see and change nothing
  const R = 'rounds/' + ra.live.id, uid = eve.me().uid; A.equal((await no(eve.get(R), 'reading a round')).kind, 'no'); A.equal((await no(eve.get('rounds'), 'listing rounds')).kind, 'no'); await no(eve.get('doors'), 'listing codes'); await no(eve.get('people'), 'listing people'); await no(eve.get(''), 'reading everything');
  await no(eve.now({ [R + '/scores/p0/h0']: 1 }), 'changing a score'); await no(eve.now({ [`${R}/members/${uid}`]: 'AAAAAA' }), 'joining with a wrong code'); await no(eve.now({ [`${R}/members/${uid}`]: true }), 'joining without a code');
  { let why; eve.follow(R, (v, w) => why = w); await until(() => why, 'refused follow'); A.equal(why, 'no'); }
  // Members can’t break the round: silly scores, another person’s account, a new owner, junk
  for (const [what, u] of Object.entries({ 'score of 0': { [R + '/scores/p0/h0']: 0 }, 'score of 99': { [R + '/scores/p0/h0']: 99 }, 'text score': { [R + '/scores/p0/h0']: 'x' }, 'hole 100': { [R + '/scores/p0/h100']: 4 }, 'new owner': { [R + '/meta/by']: 'x' }, 'taking the card': { [R + '/meta/card']: '{}' }, 'another uid': { [R + '/players/p2/uid']: uid }, 'long name': { [R + '/players/p2/name']: 'x'.repeat(41) }, junk: { [R + '/junk']: 1 }, 'wiping it': { [R]: null }, 'removing Ann': { [`${R}/members/${ann.me().uid}`]: null }, 'swing in Paris': { [R + '/swings/p0/a']: { t: 1, lat: 48, lon: 2 } } })) await no(cat.now(u), what);
  // A watch joins as a member and scores for its owner, without taking the place away from the phone
  { const w = await boot(), v = await w.open(c); A.equal(w.people(v)[0].name, 'Ann'); await w.now({ [R + '/scores/p0/h11']: 5, [R + '/putts/p0/h11']: 2 }); await until(() => ra.players[0].s[11] === 5 && ra.players[0].p?.[11] === 2, 'score and putts from the watch'); ra.players[0].p[11] = 1; await w.now({ [R + '/scores/p0/h12']: 4 }); await until(() => ra.players[0].s[12] === 4, 'next score'); A.equal(ra.players[0].p[11], 1); await no(w.now({ [R + '/putts/p0/h11']: 40 }), '40 putts'); }
  await cat.now({ [R + '/swings/p0/a']: { t: 1, lat: -33.9, lon: 151.2, peak: 18.5 } });
  // One refused change does not hold back the good ones
  cat.write({ [R + '/scores/p0/h9']: 99, [R + '/scores/p0/h10']: 4 }); await until(() => !cat.waiting(), 'queue empties'); await until(() => ra.players[0].s[10] === 4, 'the good one arrived'); A.ok(!ra.players[0].s[9]); A.equal(cat.bad.length, 1);

  // Friends: nothing is visible until both agree
  const [ca, cb, ce] = [await ann.register('Ann'), await bob2.register('Bob'), await eve.register('Eve')]; A.equal(ca.length, 8); A.equal(await ann.register('Annie'), ca); ann.write({ ['people/' + ann.me().uid + '/stats']: { hcp: 12.3, rounds: 4 } }); await until(() => !ann.waiting(), 'stats');
  await no(bob2.get('people/' + ann.me().uid), 'profile before friends'); A.match((await no(ann.ask(ca, 'Ann'), 'own code')).message, /own code/); A.match((await no(ann.ask('AAAAAAAA', 'Ann'), 'no such code')).message, /Nobody/);
  await bob2.ask(ca, 'Bob'); await no(bob2.now({ [`friends/${ann.me().uid}/${bob2.me().uid}`]: 1, [`friends/${bob2.me().uid}/${ann.me().uid}`]: 1 }), 'accepting your own request'); let w = await ann.circle(); A.deepEqual(w.asks.map(a => a.name), ['Bob']); A.equal(w.friends.length, 0);
  await ann.accept(bob2.me().uid); w = await bob2.circle(); A.deepEqual(w.friends.map(f => [f.name, f.stats.hcp]), [['Annie', 12.3]]); A.equal((await ann.circle()).asks.length, 0); A.match((await no(bob2.ask(ca, 'Bob'), 'twice')).message, /already/);
  // Posts, likes, comments and messages between friends, and nobody else
  const pid = ann.post({ text: 'Broke 90!', round: { course: 'The Australian', gross: 89, to: 17 } }); await until(() => !ann.waiting(), 'post'); w = await bob2.circle(); const q = w.feed[0]; A.equal(q.text, 'Broke 90!'); A.equal(q.round.gross, 89); await bob2.like(q, true); await bob2.say(q, 'Bob', 'Well played'); w = await ann.circle(); A.deepEqual(w.feed[0].likes, [bob2.me().uid]); A.equal(w.feed[0].says[0].text, 'Well played');
  const P = `posts/${ann.me().uid}/${pid}`, T = `talk/${ann.me().uid}/${pid}`; await no(eve.get(P), 'a stranger’s post'); await no(eve.get(T), 'a stranger’s comments'); await no(eve.like(q, true), 'a stranger’s like'); await no(eve.say(q, 'Eve', 'hi'), 'a stranger’s comment'); await no(bob2.now({ [P]: null }), 'deleting a friend’s post'); await no(bob2.now({ [`${T}/likes/${ann.me().uid}`]: true }), 'liking as someone else'); await no(bob2.now({ [`${T}/says/x`]: { from: ann.me().uid, name: 'Ann', text: 'fake', t: Date.now() } }), 'commenting as someone else'); await no(bob2.say(q, 'Bob', ''), 'an empty comment');
  await ann.now({ [`${T}/says/${w.feed[0].says[0].id}`]: null }); A.equal((await ann.circle()).feed[0].says.length, 0);
  await bob2.tell(ann.me().uid, 'Saturday?'); const m = await ann.get('chats/' + ann.chat(bob2.me().uid)); A.equal(Object.values(m)[0].text, 'Saturday?'); await no(eve.get('chats/' + ann.chat(bob2.me().uid)), 'other people’s messages'); await no(eve.tell(ann.me().uid, 'hi'), 'messaging a stranger'); await no(eve.now({ [`chats/${ann.chat(bob2.me().uid)}/z`]: { from: eve.me().uid, to: ann.me().uid, text: 'x', t: Date.now() } }), 'joining a chat');
  await no(eve.now({ ['codes/' + ca]: eve.me().uid }), 'taking someone’s code'); await no(eve.now({ [`people/${ann.me().uid}/name`]: 'X' }), 'renaming someone'); await no(eve.now({ [`people/${eve.me().uid}/code`]: ca }), 'claiming another code');
  // Unfriend and block
  await bob2.unfriend(ann.me().uid); await no(ann.get('people/' + bob2.me().uid), 'profile after unfriending'); await no(bob2.get(P), 'post after unfriending'); await ann.block(eve.me().uid); A.match((await no(eve.ask(ca, 'Eve'), 'asking after a block')).message, /can’t add/);

  // A club day across two groups
  const ev = await ann.hostEvent('Boxing Day Stableford', 'stableford'), ve = await cat.open(ev.code); A.equal(ve.kind, 'events'); A.equal(ve.meta.name, 'Boxing Day Stableford'); await no(eve.get('events/' + ev.id), 'a club day without the code');
  const row = (p, r, i) => { const t = G.tally(r, r.players[i]); return p.boardRow(ev.id, r, i, t); }; const solo = round([['Dan', 10]]); solo.players[0].s = Array(18).fill(4); await cat.now(row(cat, solo, 0)); await ann.now(row(ann, ra, 0)); const bd = (await cat.get('events/' + ev.id)).board; A.equal(ann.rank(bd, 'stableford')[0].name, 'Dan'); await no(ann.now({ [`events/${ev.id}/board/x`]: { by: cat.me().uid, name: 'Fake', thru: 18 } }), 'a score in someone else’s name'); await no(cat.now({ [`events/${ev.id}/board/${ra.live.id}p0/pts`]: 60 }), 'changing another group’s score');
  A.deepEqual(ann.rank({ a: { name: 'A', thru: 9, to: 2 }, b: { name: 'B', thru: 18, to: 2 }, c: { name: 'C', thru: 18, to: 5 }, d: { name: 'D', thru: 0, to: 0 } }, 'gross').map(r => [r.name, r.place]), [['B', 1], ['A', 1], ['C', 3]]);

  // Adding an email keeps the same account, and signing in on a new phone finds it
  const mail = 'a' + Date.now() + '@example.com'; A.match((await no(ann.addEmail('nope', 'secret1'), 'bad email')).message, /email address/); A.match((await no(ann.addEmail(mail, '1'), 'weak password')).message, /6 characters/); await ann.addEmail(mail, 'secret1'); const ann2 = await boot(); A.match((await no(ann2.signIn(mail, 'wrong1'), 'wrong password')).message, /don’t match/); await ann2.signIn(mail, 'secret1'); A.equal(ann2.me().uid, ann.me().uid); A.equal((await ann2.circle()).me.code, ca); A.match((await no(cat.addEmail(mail, 'secret1'), 'email in use')).message, /already/); await ann2.token(true);
  // Deleting the account takes everything with it
  const ub = bob2.me().uid; await bob2.erase(); A.equal(bob2.me(), null); await no(ann.get('people/' + ub), 'deleted profile'); A.equal(await ann.get('codes/' + cb), null);
  console.log(`live scoring, friends, club days and access rules pass. A score reached the other phones in ${lag} ms`); process.exit(0);
})().catch(e => { console.error('FAIL', e.stack?.split('\n').slice(0, 6).join('\n')); process.exit(1); });
