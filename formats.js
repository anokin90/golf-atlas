// Games between players, and team formats. No page code here, so it can be tested on its own (see test-formats.js).
// Every game works from the same round the scorecard uses, so nothing is entered twice.
const Formats = (() => {
  const G = typeof Golf !== 'undefined' ? Golf : require('./golf.js');
  const PICK = 99;

  // Net scores: result[player][hole] is a number, 99 for a pick up, or null when not played yet
  function nets(r, gross) {
    return r.players.map(p => { const sh = gross ? null : G.shotsFor(r, p.dh); return r.idx.map((_, k) => p.s?.[k] > 0 ? p.s[k] - (sh ? sh[k] : 0) : p.s?.[k] < 0 ? PICK : null); });
  }
  const best = (v, side) => { const a = side.map(i => v[i]); return a.some(x => x == null) ? null : Math.min(...a); };
  // The usual pairs: first two against last two
  const pairs = r => r.sides?.length === 2 && r.sides.flat().every(i => i < r.players.length) ? r.sides : [[0, 1], [2, 3]];

  // Match play over some holes. up > 0 means the first side leads. over: [holes up, holes left, winning side]
  function match(v, A, B, holes) {
    let up = 0, thru = 0, over = null;
    for (let n = 0; n < holes.length; n++) {
      const a = best(v.map(p => p[holes[n]]), A), b = best(v.map(p => p[holes[n]]), B); if (a == null || b == null) break;
      up += a < b ? 1 : b < a ? -1 : 0; thru++; const left = holes.length - n - 1;
      if (Math.abs(up) > left) { over = [Math.abs(up), left, up > 0 ? 0 : 1]; break; }
    }
    return { up, thru, over, left: holes.length - thru, done: !!over || thru === holes.length };
  }
  const result = (m, a, b) => m.over ? `${m.over[2] ? b : a} won ${m.over[1] ? `${m.over[0]} & ${m.over[1]}` : `${m.over[0]} up`}` : !m.thru ? 'Not started' : m.up ? `${m.up > 0 ? a : b} ${Math.abs(m.up)} up${m.done ? '' : ` after ${m.thru}`}` : m.done ? 'Halved' : `All square after ${m.thru}`;

  const seq = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  const zero = r => r.players.map(() => 0);

  const GAMES = {
    // Win a hole outright to take the skin. Ties carry over
    skins: { n: 'Skins', min: 2, max: 4, how: 'Win a hole outright to take the skin. Ties carry it to the next hole.', run(r, v) {
      const pts = zero(r); let pot = 1; r.idx.forEach((_, k) => { const s = v.map(p => p[k]); if (s.some(x => x == null)) return; const m = Math.min(...s), w = s.flatMap((x, i) => x === m ? [i] : []); if (w.length === 1 && m < PICK) { pts[w[0]] += pot; pot = 1; } else pot++; });
      return { pts, unit: ['skin', 'skins'], lines: pot > 1 ? [`${pot - 1} carried over`] : [] };
    } },
    match: { n: 'Match play', min: 2, max: 2, how: 'Hole by hole. The one with more holes won takes the match.', run(r, v, nm) { const m = match(v, [0], [1], seq(0, r.idx.length)); return { lines: [result(m, nm(0), nm(1))] }; } },
    // Three matches in one: front, back and all of it
    nassau: { n: 'Nassau', min: 2, max: 4, not: [3], how: 'Three matches in one: front nine, back nine and overall. With four players it’s pairs, best score counts.', run(r, v, nm) {
      const four = r.players.length === 4, [A, B] = four ? pairs(r) : [[0], [1]], a = A.map(nm).join(' & '), b = B.map(nm).join(' & '), n = r.idx.length, pts = zero(r), lines = [];
      const legs = n > 9 ? [['Front', seq(0, 9)], ['Back', seq(9, n)], ['Overall', seq(0, n)]] : [['Overall', seq(0, n)]];
      for (const [t, h] of legs) { const m = match(v, A, B, h); lines.push(`${t}: ${result(m, a, b)}`); if (m.done && m.up) for (const i of m.up > 0 ? A : B) pts[i]++; }
      return { pts, unit: ['match', 'matches'], lines };
    } },
    // Best score in each pair counts on every hole
    fourball: { n: 'Best ball pairs', min: 4, max: 4, pairs: true, how: 'Two against two. The better score in each pair counts on every hole.', run(r, v, nm) {
      const [A, B] = pairs(r), a = A.map(nm).join(' & '), b = B.map(nm).join(' & '), par = G.parOf(r), sh = r.players.map(p => G.shotsFor(r, p.dh)), side = S => r.idx.reduce((t, _, k) => t + Math.max(...S.map(i => G.points(r.players[i].s?.[k], par[k], sh[i][k]))), 0);
      return { lines: [`Match: ${result(match(v, A, B, seq(0, r.idx.length)), a, b)}`, `Stableford: ${a} ${side(A)}, ${b} ${side(B)}`] };
    } },
    // Each pair's scores make one number, lower digit first: 4 and 5 is 45
    vegas: { n: 'Vegas', min: 4, max: 4, pairs: true, how: 'Each pair’s two scores make one number, so 4 and 5 is 45. The gap between the pairs is the points.', run(r, v, nm) {
      const [A, B] = pairs(r), pts = zero(r); let t = 0; const num = (k, S) => { const [x, y] = S.map(i => v[i][k]).sort((p, q) => p - q); return x == null || y == null || S.some(i => v[i][k] == null) ? null : y >= 10 ? Math.min(y, 19) * 10 + Math.max(0, Math.min(x, 9)) : Math.max(0, x) * 10 + Math.max(0, y); };
      r.idx.forEach((_, k) => { const a = num(k, A), b = num(k, B); if (a != null && b != null) t += b - a; });
      for (const i of A) pts[i] = Math.max(0, t); for (const i of B) pts[i] = Math.max(0, -t);
      return { pts, unit: ['point', 'points'], lines: [t ? `${(t > 0 ? A : B).map(nm).join(' & ')} lead by ${Math.abs(t)}` : 'Level'] };
    } },
    // Partners change every six holes, so everyone plays with everyone
    sixes: { n: 'Sixes', min: 4, max: 4, how: 'Partners change every six holes, so everyone plays with everyone. Each hole won is a point.', run(r, v, nm) {
      const pts = zero(r), n = r.idx.length, step = Math.max(1, Math.ceil(n / 3)), P = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]], lines = [];
      P.forEach(([A, B], j) => { const h = seq(j * step, Math.min(n, (j + 1) * step)); if (!h.length) return; let a = 0, b = 0; for (const k of h) { const x = best(v.map(p => p[k]), A), y = best(v.map(p => p[k]), B); if (x == null || y == null) continue; if (x < y) { a++; A.forEach(i => pts[i]++); } else if (y < x) { b++; B.forEach(i => pts[i]++); } } lines.push(`Holes ${h[0] + 1} to ${h.at(-1) + 1}: ${A.map(nm).join(' & ')} ${a}, ${B.map(nm).join(' & ')} ${b}`); });
      return { pts, unit: ['point', 'points'], lines };
    } },
    // Nine points a hole between three players: 5, 3 and 1, with ties shared
    nines: { n: 'Nines', min: 3, max: 3, how: 'Nine points on every hole: 5 for the best score, 3 for second and 1 for third. Ties share.', run(r, v) {
      const pts = zero(r); r.idx.forEach((_, k) => { const s = v.map(p => p[k]); if (s.some(x => x == null)) return; const o = s.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); for (let i = 0; i < 3;) { let j = i; while (j < 3 && o[j][0] === o[i][0]) j++; const share = [5, 3, 1].slice(i, j).reduce((a, b) => a + b, 0) / (j - i); for (; i < j; i++) pts[o[i][1]] += share; } });
      return { pts, unit: ['point', 'points'], lines: [] };
    } },
    // The wolf changes every hole and picks a partner, or plays alone for more
    wolf: { n: 'Wolf', min: 3, max: 4, ask: true, how: 'A different wolf each hole picks a partner after the tee shots, or plays alone for more points.', run(r, v) {
      const pts = zero(r); let need = 0; r.idx.forEach((_, k) => { if (!hunt(r, v, k, wolfOf(r, k), pts)) need++; });
      return { pts, unit: ['point', 'points'], lines: need ? [`${need} ${need === 1 ? 'hole needs' : 'holes need'} the wolf’s choice`] : [] };
    } },
    // Small prizes handed out by hand, plus birdies counted for you
    dots: { n: 'Dots', min: 2, max: 4, ask: true, how: 'Extra points for good moments: closest on a par 3, up and down from sand, a chip-in. Birdies count by themselves.', run(r) {
      const pts = zero(r), par = G.parOf(r); r.players.forEach((p, i) => r.idx.forEach((_, k) => { const g = p.s?.[k]; if (g > 0 && g < par[k]) pts[i] += par[k] - g; pts[i] += (r.dots?.[k] || []).filter(d => d[0] === i).length; })); return { pts, unit: ['dot', 'dots'], lines: [] };
    } }
  };
  const DOTS = [['ctp', 'Closest to the pin'], ['sand', 'Sand save'], ['chip', 'Chip-in'], ['long', 'Longest drive'], ['putt', 'Long putt']];
  // One hole of Wolf. r.wolf[k] is the partner, -1 for alone, -2 for alone and called before anyone hits. False when nobody has chosen yet
  function hunt(r, v, k, w, pts) {
    const s = v.map(p => p[k]), c = r.wolf?.[k]; if (s.some(x => x == null)) return true; if (c == null) return false;
    const alone = c < 0 || c === w, A = alone ? [w] : [w, c], B = seq(0, s.length).filter(i => !A.includes(i)), a = best(s, A), b = best(s, B), x = c === -2 ? 2 : 1;
    if (a < b) A.forEach(i => pts[i] += alone ? 2 + 2 * x : 2); else if (b < a) B.forEach(i => pts[i] += alone ? x : 3);
    return true;
  }
  // Tee order gives the wolf. On 17 and 18 with four players it goes to whoever is last
  function wolfOf(r, k) {
    const n = r.players.length; if (n !== 4 || r.idx.length !== 18 || k < 16) return k % n;
    const v = nets(r, r.gross), pts = zero(r); for (let j = 0; j < 16; j++) hunt(r, v, j, j % 4, pts); return pts.indexOf(Math.min(...pts));
  }
  const fits = (id, n) => { const g = GAMES[id]; return !!g && n >= g.min && n <= g.max && !g.not?.includes(n); };
  const forPlayers = n => Object.keys(GAMES).filter(id => fits(id, n));
  // Everything the page needs to show the chosen games
  function play(r, nm = i => r.players[i].name || (i ? 'Player ' + (i + 1) : 'You')) {
    if (r.total || r.team || r.players.length < 2) return [];
    return (r.games || []).filter(id => fits(id, r.players.length)).map(id => ({ id, n: GAMES[id].n, ...GAMES[id].run(r, nets(r, r.gross), nm) }));
  }

  // One ball per team. Shares of each Daily Handicap, lowest first
  const TEAM = {
    ambrose: { n: 'Ambrose (scramble)', how: 'Everyone hits, the team picks the best shot, and everyone plays from there. One score per team.', share: { 2: [.35, .15], 3: [.3, .2, .1], 4: [.25, .2, .15, .1] } },
    foursomes: { n: 'Foursomes (alternate shot)', how: 'Two players share one ball and take turns to hit it. One score per team.', share: { 2: [.5, .5] } },
    greensomes: { n: 'Greensomes', how: 'Both hit from the tee, pick the better drive, then take turns. One score per team.', share: { 2: [.6, .4] } }
  };
  function teamHandicap(kind, dhs) {
    const s = TEAM[kind]?.share[dhs.length]; if (!s || dhs.some(d => d == null || d === '' || isNaN(d))) return null;
    const v = dhs.map(Number).sort((a, b) => a - b).reduce((t, d, i) => t + d * s[i], 0); return Math.sign(v) * Math.round(Math.abs(v)) || 0;
  }
  return { GAMES, DOTS, TEAM, nets, match, result, play, forPlayers, fits, wolfOf, teamHandicap, pairs };
})();
if (typeof module !== 'undefined') module.exports = Formats;
