// Shared rounds, friends and club days, over Firebase's plain web addresses (no SDK to load). Access is enforced by
// cloud/rules.json on the server, never by this file. Everything here works without the page, so it can be tested on its own.
const Live = (() => {
  const KEY = 'golf-live-1', ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0 or 1: they get misread
  let cfg = null, me = null, out = [], busy = false, wait = 0, timer = null, onReject = () => {}, store = null; const subs = new Set();
  const load = () => { try { const v = JSON.parse(store?.getItem(KEY)); if (v) { me = v.me || null; out = v.out || []; } } catch {} };
  const keep = () => { try { store?.setItem(KEY, JSON.stringify({ me: me && { uid: me.uid, refresh: me.refresh, email: me.email }, out })); } catch {} };
  const code = n => { const b = new Uint8Array(n * 2); crypto.getRandomValues(b); let s = ''; for (const v of b) if (v < 248 && s.length < n) s += ABC[v % 31]; return s.length < n ? code(n) : s; };
  const id = () => Date.now().toString(36) + code(6).toLowerCase(), clean = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  /* ---------- who you are: a private account made on this phone, with an email added only if you want one ---------- */
  const API = () => cfg.authURL || 'https://identitytoolkit.googleapis.com/v1', TOK = () => cfg.tokenURL || 'https://securetoken.googleapis.com/v1';
  const WORDS = { EMAIL_EXISTS: 'That email already has an account. Sign in instead', INVALID_LOGIN_CREDENTIALS: 'That email and password don’t match', EMAIL_NOT_FOUND: 'That email and password don’t match', INVALID_PASSWORD: 'That email and password don’t match', INVALID_EMAIL: 'That doesn’t look like an email address', WEAK_PASSWORD: 'Use a password of at least 6 characters', TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many tries. Wait a few minutes', CREDENTIAL_TOO_OLD_LOGIN_AGAIN: 'Sign in again first', OPERATION_NOT_ALLOWED: 'This way of signing in isn’t switched on' };
  class Oops extends Error { constructor(m, k) { super(m); this.kind = k; } } // kind: net, no (refused), bad, off
  async function call(path, body) {
    let r; try { r = await fetch(`${API()}/accounts:${path}?key=${encodeURIComponent(cfg.apiKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Oops('No connection. Try again when you have signal', 'net'); }
    const v = await r.json().catch(() => ({})); if (!r.ok) { const k = String(v.error?.message || '').split(/[ :]/)[0]; throw new Oops(WORDS[k] || 'That didn’t work. Try again', r.status >= 500 ? 'net' : 'bad'); } return v;
  }
  const take = v => { me = { uid: v.localId || v.user_id, refresh: v.refreshToken || v.refresh_token, token: v.idToken || v.id_token, exp: Date.now() + (+(v.expiresIn || v.expires_in || 3600) - 120) * 1000, email: v.email || me?.email || '' }; keep(); return me; };
  let asking = null;
  async function token(fresh) {
    if (!cfg) throw new Oops('Sharing isn’t switched on yet', 'off'); if (me?.token && !fresh && Date.now() < me.exp) return me.token;
    return asking ||= (async () => {
      if (!me) return take(await call('signUp', { returnSecureToken: true })).token;
      let r; try { r = await fetch(`${TOK()}/token?key=${encodeURIComponent(cfg.apiKey)}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: me.refresh }) }); } catch { throw new Oops('No connection', 'net'); }
      if (r.ok) return take(await r.json()).token; if (r.status >= 500) throw new Oops('No connection', 'net'); throw new Oops('You’ve been signed out. Sign in again', 'bad');
    })().finally(() => asking = null);
  }
  const addEmail = async (email, password) => { const t = await token(true), v = await call('update', { idToken: t, email, password, returnSecureToken: true }); take({ ...v, localId: me.uid, refreshToken: v.refreshToken || me.refresh, idToken: v.idToken || t, email }); };
  const signIn = async (email, password) => { const v = await call('signInWithPassword', { email, password, returnSecureToken: true }); stop(); out = []; me = null; take({ ...v, email }); };
  const forgot = email => call('sendOobCode', { requestType: 'PASSWORD_RESET', email });
  const signOut = () => { stop(); me = null; out = []; keep(); };

  /* ---------- reading ---------- */
  const url = (path, t, q = {}) => `${cfg.databaseURL}/${path.split('/').map(encodeURIComponent).join('/')}.json?` + new URLSearchParams({ auth: t, ...(cfg.ns ? { ns: cfg.ns } : {}), ...q });
  async function get(path, q) {
    let r; try { r = await fetch(url(path, await token(), q)); if (r.status === 401 && /expired/i.test(await r.clone().text())) r = await fetch(url(path, await token(true), q)); } catch (e) { throw e instanceof Oops ? e : new Oops('No connection', 'net'); }
    if (r.status === 401 || r.status === 403) throw new Oops('Not allowed', 'no'); if (!r.ok) throw new Oops('No connection', 'net'); return r.json();
  }
  // Apply one change from the server to our copy of that part of the tree
  function graft(tree, path, v, merge) {
    const ks = path.split('/').filter(Boolean); if (!ks.length) { if (!merge) return v; const o = { ...(tree || {}) }; for (const k in v) { const t = graft(o, k, v[k]); Object.keys(o).forEach(q => delete o[q]); Object.assign(o, t); } return Object.keys(o).length ? o : null; }
    const o = tree && typeof tree === 'object' ? { ...tree } : {}, [k, ...rest] = ks, n = rest.length || merge ? graft(o[k], rest.join('/'), v, merge) : v; if (n == null) delete o[k]; else o[k] = n; return Object.keys(o).length ? o : null;
  }
  // Follow a place live. cb(value) on every change, cb(null, reason) if access ends
  function follow(path, cb) {
    const s = { path, tree: undefined, es: null, n: 0, at: 0, dead: false }; subs.add(s);
    const again = ms => { s.es?.close(); s.es = null; clearTimeout(s.t); if (!s.dead) s.t = setTimeout(s.open, ms); };
    s.open = async () => {
      clearTimeout(s.t); s.es?.close(); s.es = null; let t; try { t = await token(s.stale); s.stale = false; } catch (e) { if (e.kind === 'net') return again(Math.min(30000, 2000 * 2 ** s.n++)); s.dead = true; return cb(null, e.kind); } if (s.dead) return;
      const es = s.es = new EventSource(url(path, t)); s.at = Date.now(); const on = merge => e => { if (s.es !== es) return; s.n = 0; s.at = Date.now(); const v = JSON.parse(e.data); s.tree = graft(s.tree, v.path, v.data, merge); cb(s.tree ?? null); };
      es.addEventListener('put', on(false)); es.addEventListener('patch', on(true)); es.addEventListener('keep-alive', () => s.at = Date.now());
      es.addEventListener('auth_revoked', () => { s.stale = true; again(100); }); es.addEventListener('cancel', () => { s.dead = true; es.close(); cb(null, 'no'); });
      // The browser hides the reason for a refusal, so ask once the plain way to tell "not allowed" from "no signal"
      es.onerror = async () => { if (s.es !== es) return; s.es = null; es.close(); if (s.tree === undefined) try { await get(path, { shallow: 'true' }); } catch (e) { if (e.kind === 'no') { s.dead = true; return cb(null, 'no'); } } again(Math.min(30000, 1000 * 2 ** s.n++)); };
    };
    s.open(); return () => { s.dead = true; clearTimeout(s.t); s.es?.close(); subs.delete(s); };
  }
  const stop = () => { for (const s of subs) { s.dead = true; clearTimeout(s.t); s.es?.close(); } subs.clear(); };
  // Phones drop connections while asleep without saying so. The server speaks every 30 seconds
  const wake = () => { for (const s of subs) if (!s.dead && (!s.es || s.es.readyState === 2 || Date.now() - s.at > 45000)) { s.n = 0; s.open(); } wait = 0; send(); };

  /* ---------- writing: saved on the phone first, sent when there is signal, in order ---------- */
  function write(u, whole) {
    if (!whole) { for (const b of out) if (!b.whole && !b.going) for (const k in u) delete b.u[k]; out = out.filter(b => Object.keys(b.u).length); const l = out.at(-1); if (l && !l.whole && !l.going && Object.keys(l.u).length < 200) Object.assign(l.u, u); else out.push({ u: { ...u } }); }
    else out.push({ u: { ...u }, whole: 1 });
    keep(); return send();
  }
  async function patch(u) {
    let r; const go = async f => fetch(url('', await token(f)).replace('/.json', '/.json'), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(u) });
    try { r = await go(); if (r.status === 401 && /expired/i.test(await r.clone().text())) r = await go(true); } catch (e) { throw e instanceof Oops ? e : new Oops('No connection', 'net'); }
    if (r.ok) return; throw [400, 401, 403].includes(r.status) ? new Oops('Not allowed', 'no') : new Oops('No connection', 'net');
  }
  async function send() {
    if (busy || !out.length || !cfg) return !out.length; busy = true; clearTimeout(timer);
    try {
      while (out.length) {
        const b = out[0]; b.going = 1;
        try { await patch(b.u); }
        catch (e) {
          if (e.kind !== 'no') { b.going = 0; throw e; }
          // One refused change must not hold back the rest: send the others one at a time
          const ks = Object.keys(b.u); if (b.whole || ks.length === 1) onReject(b.u); else { out.splice(0, 1, ...ks.map(k => ({ u: { [k]: b.u[k] } }))); keep(); continue; }
        }
        out.shift(); keep();
      }
      wait = 0; return true;
    } catch { wait = Math.min(60000, (wait || 2000) * 2); timer = setTimeout(send, wait); return false; } finally { busy = false; }
  }
  const pending = path => out.some(b => Object.keys(b.u).some(k => k === path || path.startsWith(k + '/')));
  // For things that must have happened before moving on, like joining a round
  const now = async u => { await token(); await patch(u); };

  /* ---------- a round in the shared copy ----------
     Each phone keeps its owner first in the list of players, so the shared order is kept separately: r.ord[place] = position on this phone.
     r.live = { id, code, by, pids: [shared id for each player on this phone], seen: what the shared copy last said } */
  const H = k => 'h' + k, small = c => ({ n: c.name, par: c.par, si: c.si, m: c.m || [], sr: c.sr || 0, sl: c.slope || 0, g: c.g || [], t: c.t || [] });
  let clubs = () => []; // the player's clubs, so a watch that joins can suggest one
  const bagOf = () => clubs().filter(c => c.d > 0 && !/putter/i.test(c.n)).map(c => c.n.replace(/[|;]/g, ' ').slice(0, 24) + '|' + Math.round(c.d)).join(';').slice(0, 900);
  const game = r => JSON.stringify({ games: r.games || [], gross: r.gross ? 1 : 0, sides: r.sides || null, wolf: r.wolf || [], dots: r.dots || [], team: r.team || null });
  const order = r => r.ord?.length === r.players.length ? r.ord : r.players.map((_, i) => i);
  const view = r => ({ ...r, players: order(r).map(i => r.players[i]) });
  const card = r => JSON.stringify({ ...small(r.card), idx: r.idx }), spot = (r, rest) => `rounds/${r.live.id}/${rest}`;
  const pName = (p, i) => (p.name || (i ? 'Player ' + (i + 1) : 'Player 1')).slice(0, 40);
  // Everything that differs from what the shared copy last said, as a list of changes
  function changes(r) {
    const u = {}, s = r.live.seen ||= { s: {}, p: {} }; r.players.forEach((p, i) => {
      const pid = r.live.pids[i]; if (!pid) return; const was = s.s[pid] ||= {}; r.idx.forEach((_, k) => { if (p.q?.[k]) return; const v = p.s?.[k] || null, w = was[H(k)] || null; if (v !== w) { u[spot(r, `scores/${pid}/${H(k)}`)] = v; if (v) was[H(k)] = v; else delete was[H(k)]; } });
      const q = s.p[pid]; if (q && p.dh != null && q.dh !== p.dh) { u[spot(r, `players/${pid}/dh`)] = p.dh; q.dh = p.dh; }
      const b = i ? '' : bagOf(); if (q && b && b !== q.bag) { u[spot(r, `players/${pid}/bag`)] = b; q.bag = b; }
    });
    const g = game(r); if (g !== s.g) { u[spot(r, 'game')] = g; s.g = g; } if (r.live.by === me?.uid) { const c = card(r); if (c !== s.c && c.length <= 4000) { u[spot(r, 'meta/card')] = c; s.c = c; } }
    return u;
  }
  const push = r => { const u = changes(r); if (Object.keys(u).length) write(u); return u; };
  // Share a round that is already on this phone
  async function host(r) {
    await token(); const rid = id(), c = code(6), pids = r.players.map((_, i) => 'p' + i); const live = { id: rid, code: c, by: me.uid, pids, seen: { s: {}, p: {} } }, u = { ['doors/' + c]: { to: 'r' + rid, by: me.uid, t: Date.now() } }, R = 'rounds/' + rid + '/';
    u[R + 'meta'] = { by: me.uid, code: c, course: JSON.stringify(r.course).slice(0, 300), card: card(r), date: r.date, t: Date.now() }; u[R + 'members/' + me.uid] = c;
    r.players.forEach((p, i) => { const q = { name: pName(p, i), o: i, ...(p.dh != null ? { dh: p.dh } : {}), ...(i ? {} : { uid: me.uid, ...(bagOf() ? { bag: bagOf() } : {}) }) }; u[R + 'players/p' + i] = q; live.seen.p['p' + i] = q; }); live.seen.c = u[R + 'meta'].card; await now(u); return live;
  }
  // Join with a code. Gives back what is there, so the page can ask which player you are
  async function open(c) {
    c = clean(c); if (c.length !== 6) throw new Oops('A round code has 6 letters and numbers', 'bad'); const d = await get('doors/' + c); if (!d) throw new Oops('No round has that code. Check it and try again', 'bad');
    const kind = d.to[0] === 'e' ? 'events' : 'rounds', rid = d.to.slice(1); try { await now({ [`${kind}/${rid}/members/${me.uid}`]: c }); } catch (e) { throw e.kind === 'no' ? new Oops('That round has finished', 'bad') : e; } const v = await get(`${kind}/${rid}`); return { kind, id: rid, code: c, ...v };
  }
  const people = v => Object.entries(v.players || {}).map(([pid, p]) => ({ pid, ...p })).sort((a, b) => (a.o ?? 9) - (b.o ?? 9) || (a.pid < b.pid ? -1 : 1));
  // Make this phone's copy of a shared round. pid is who you are; leave it out to be added as a new player
  function seat(v, pid, mine, rid = id()) {
    const ps = people(v), u = {}, R = `rounds/${v.id}/`; if (!pid) { pid = 'p' + code(5).toLowerCase(); const o = Math.max(-1, ...ps.map(p => p.o ?? 0)) + 1, q = { name: pName(mine, 1), o, uid: me.uid, ...(mine.dh != null ? { dh: mine.dh } : {}), ...(bagOf() ? { bag: bagOf() } : {}) }; u[R + 'players/' + pid] = q; ps.push({ pid, ...q }); } else u[R + `players/${pid}/uid`] = me.uid;
    const c = JSON.parse(v.meta.card), r = { id: rid, t: Date.now(), date: v.meta.date, done: false, course: JSON.parse(v.meta.course), card: { name: c.n, par: c.par, si: c.si, m: c.m, sr: c.sr, slope: c.sl, g: c.g, t: c.t }, idx: c.idx, players: [] };
    const all = [ps.find(p => p.pid === pid), ...ps.filter(p => p.pid !== pid)]; r.players = all.map(p => ({ name: p.name, ga: null, dh: p.dh ?? null, s: [] })); Object.assign(r.players[0], { p: [], f: [], b: [], x: [] }); r.ord = ps.map(p => all.indexOf(p));
    r.live = { id: v.id, code: v.code, by: v.meta.by, pids: all.map(p => p.pid), seen: { s: {}, p: {}, c: v.meta.card } }; merge(r, v, () => false); r.live.seen.g = game(r); write(u); return r;
  }
  // Bring in what the shared copy says. A change still waiting to be sent from this phone wins. True if anything moved
  function merge(r, v, wait = pending) {
    if (!v?.meta) return false; const s = r.live.seen ||= { s: {}, p: {} }; let ch = false; s.s ||= {}; s.p ||= {};
    for (const p of people(v)) {
      let i = r.live.pids.indexOf(p.pid); if (i < 0) { if (r.players.length >= 4) continue; i = r.players.length; const ord = order(r).slice(); r.players.push({ name: p.name, ga: null, dh: p.dh ?? null, s: [] }); r.live.pids.push(p.pid); r.ord = ord.concat(i); ch = true; }
      const q = r.players[i]; if (i && q.name !== p.name) { q.name = p.name; ch = true; } if (!wait(spot(r, `players/${p.pid}/dh`)) && p.dh != null && q.dh !== p.dh) { q.dh = p.dh; ch = true; } s.p[p.pid] = { dh: p.dh, uid: p.uid, bag: p.bag };
      const was = s.s[p.pid] ||= {}, now = v.scores?.[p.pid] || {}; r.idx.forEach((_, k) => { const h = H(k), n = now[h] || null, mine = q.q?.[k] ? null : q.s[k] || null; if (wait(spot(r, `scores/${p.pid}/${h}`))) return; if (n !== (was[h] || null) || n !== mine) { if (n !== mine) { for (let j = q.s.length; j < k; j++) q.s[j] = null; q.s[k] = n; if (q.q) q.q[k] = 0; ch = true; } if (n) was[h] = n; else delete was[h]; } });
    }
    // Putts counted on your own watch. A number you have since changed on the phone is left alone
    const mine = r.players[0], u = v.putts?.[r.live.pids[0]] || {}, had = s.u ||= {}; r.idx.forEach((_, k) => { const n = u[H(k)]; if (n == null || n === had[H(k)]) return; had[H(k)] = n; mine.p ||= []; if (mine.p[k] === n) return; for (let j = mine.p.length; j < k; j++) mine.p[j] = null; mine.p[k] = n; ch = true; });
    if (v.game && v.game !== s.g && !wait(spot(r, 'game'))) { try { const g = JSON.parse(v.game); Object.assign(r, { games: g.games || [], gross: !!g.gross, wolf: g.wolf || [], dots: g.dots || [] }); if (g.sides) r.sides = g.sides; if (g.team) r.team = g.team; s.g = game(r); ch = true; } catch {} }
    if (v.meta.card && v.meta.card !== s.c && r.live.by !== me?.uid) { try { const c = JSON.parse(v.meta.card); Object.assign(r.card, { par: c.par, si: c.si, m: c.m, sr: c.sr, slope: c.sl }); if (c.g?.length) r.card.g = c.g; if (c.t?.length) r.card.t = c.t; s.c = v.meta.card; ch = true; } catch {} }
    return ch;
  }

  /* ---------- friends ---------- */
  async function register(name) { await token(); const p = await get('people/' + me.uid); if (p?.code) { if (p.name !== name) await now({ [`people/${me.uid}/name`]: name }); return p.code; } for (let i = 0; i < 4; i++) { const c = code(8); try { await now({ ['codes/' + c]: me.uid, [`people/${me.uid}/name`]: name, [`people/${me.uid}/code`]: c }); return c; } catch (e) { if (e.kind !== 'no' || i === 3) throw e; } } }
  async function ask(c, name) { c = clean(c); if (c.length !== 8) throw new Oops('A friend code has 8 letters and numbers', 'bad'); const to = await get('codes/' + c); if (!to) throw new Oops('Nobody has that code. Check it and try again', 'bad'); if (to === me.uid) throw new Oops('That’s your own code', 'bad'); if (await get(`friends/${me.uid}/${to}`)) throw new Oops('You’re already friends', 'bad'); try { await now({ [`asks/${to}/${me.uid}`]: { name, t: Date.now() } }); } catch (e) { throw e.kind === 'no' ? new Oops('You can’t add that person', 'bad') : e; } }
  const accept = from => now({ [`friends/${me.uid}/${from}`]: Date.now(), [`friends/${from}/${me.uid}`]: Date.now(), [`asks/${me.uid}/${from}`]: null });
  const refuse = from => now({ [`asks/${me.uid}/${from}`]: null }), unfriend = u => now({ [`friends/${me.uid}/${u}`]: null, [`friends/${u}/${me.uid}`]: null });
  const block = u => now({ [`blocks/${me.uid}/${u}`]: Date.now(), [`friends/${me.uid}/${u}`]: null, [`friends/${u}/${me.uid}`]: null, [`asks/${me.uid}/${u}`]: null });
  // Everything the friends page shows. Each part is fetched separately, so one person's trouble does not empty the page
  async function circle() {
    await token(); const [f, a, mine] = await Promise.all([get('friends/' + me.uid), get('asks/' + me.uid), get('people/' + me.uid)]), ids = Object.keys(f || {}), ok = p => p.catch(e => { if (e.kind === 'net') throw e; return null; });
    const all = await Promise.all([me.uid, ...ids].map(async u => { const [p, n, posts] = await Promise.all([u === me.uid ? mine : ok(get('people/' + u)), ok(get('now/' + u)), ok(get('posts/' + u, { orderBy: '"t"', limitToLast: '12' }))]); return { uid: u, name: p?.name || 'Golfer', stats: p?.stats || {}, now: n && n.t > Date.now() - 5 * 3600e3 ? n : null, posts: Object.entries(posts || {}).map(([k, v]) => ({ id: k, uid: u, name: p?.name || 'Golfer', ...v })) }; }));
    const feed = all.flatMap(p => p.posts).sort((x, y) => y.t - x.t).slice(0, 40); await Promise.all(feed.map(async q => { const t = await ok(get(`talk/${q.uid}/${q.id}`)); q.likes = Object.keys(t?.likes || {}); q.says = Object.entries(t?.says || {}).map(([k, v]) => ({ id: k, ...v })).sort((x, y) => x.t - y.t); }));
    return { me: { uid: me.uid, code: mine?.code || '', name: mine?.name || '' }, friends: all.slice(1).sort((x, y) => x.name.localeCompare(y.name)), self: all[0], asks: Object.entries(a || {}).map(([u, v]) => ({ uid: u, ...v })), feed };
  }
  const post = v => { const k = id(); write({ [`posts/${me.uid}/${k}`]: { t: Date.now(), ...v } }); return k; };
  const like = (q, on) => now({ [`talk/${q.uid}/${q.id}/likes/${me.uid}`]: on ? true : null });
  const say = (q, name, text) => now({ [`talk/${q.uid}/${q.id}/says/${id()}`]: { from: me.uid, name, text: text.slice(0, 300), t: Date.now() } });
  const chat = u => me.uid < u ? me.uid + '_' + u : u + '_' + me.uid, tell = (u, text) => now({ [`chats/${chat(u)}/${id()}`]: { from: me.uid, to: u, text: text.slice(0, 500), t: Date.now() } });
  // Remove everything this person has put online, then the account itself
  async function erase() {
    const t = await token(true), u = {}, [f, p, posts] = await Promise.all([get('friends/' + me.uid), get('people/' + me.uid), get('posts/' + me.uid, { shallow: 'true' })]);
    for (const k of Object.keys(f || {})) { u[`friends/${me.uid}/${k}`] = null; u[`friends/${k}/${me.uid}`] = null; } for (const k of Object.keys(posts || {})) { u[`posts/${me.uid}/${k}`] = null; u[`talk/${me.uid}/${k}`] = null; } if (p?.code) u['codes/' + p.code] = null; u['now/' + me.uid] = null; u['people/' + me.uid] = null; u['blocks/' + me.uid] = null; await now(u); await call('delete', { idToken: t }); signOut();
  }

  /* ---------- club days: many groups, one leaderboard ---------- */
  async function hostEvent(name, format) { await token(); const e = id(), c = code(6); await now({ ['doors/' + c]: { to: 'e' + e, by: me.uid, t: Date.now() }, [`events/${e}/meta`]: { by: me.uid, code: c, name: name.slice(0, 80), format, t: Date.now() }, [`events/${e}/members/${me.uid}`]: c }); return { id: e, code: c, name, format }; }
  const boardRow = (ev, r, i, t) => ({ [`events/${ev}/board/${r.live ? r.live.id + r.live.pids[i] : r.id + 'p' + i}`]: { by: me.uid, name: pName(r.players[i], i), thru: t.thru, gross: t.gross, to: t.to, ...(t.pts != null ? { pts: t.pts } : {}), ...(r.players[i].dh != null ? { net: t.to - (t.sh || 0) } : {}) } });
  const rank = (rows, format) => { const v = Object.values(rows || {}).filter(q => q.thru > 0), k = format === 'stableford' ? q => -(q.pts ?? -99) : format === 'net' ? q => q.net ?? 99 : q => q.to; v.sort((a, b) => k(a) - k(b) || b.thru - a.thru || a.name.localeCompare(b.name)); let n = 0; return v.map((q, i) => ({ ...q, place: i && k(v[i - 1]) === k(q) ? n : (n = i + 1) })); };

  async function start(o = {}) { store = o.store ?? (typeof localStorage !== 'undefined' ? localStorage : null); onReject = o.onReject || onReject; load(); let c = o.config; if (!c) try { c = await fetch('cloud.json').then(r => r.ok ? r.json() : null); } catch {} cfg = c?.apiKey && c?.databaseURL ? { ...c, databaseURL: c.databaseURL.replace(/\/+$/, '') } : null; if (cfg && out.length) send(); return !!cfg; }
  return { start, clubs: f => { clubs = f; }, on: () => !!cfg, me: () => me, token, addEmail, signIn, signOut, forgot, erase, get, follow, wake, stop, write, now, send, pending, waiting: () => out.length, host, open, seat, merge, push, changes, people, view, order, register, ask, accept, refuse, unfriend, block, circle, post, like, say, chat, tell, hostEvent, boardRow, rank, graft, code, id, clean, Oops };
})();
if (typeof module !== 'undefined') module.exports = Live;
