// Run with: node test-formats.js
const A = require('assert'), F = require('./formats.js'), G = require('./golf.js');
const card = { par: Array(18).fill(4), si: [...Array(18)].map((_, i) => i + 1), sr: 72, slope: 113 };
const R = (rows, o = {}) => ({ card, idx: [...Array(o.n || 18).keys()], players: rows.map((s, i) => ({ name: 'ABCD'[i], dh: o.dh?.[i] ?? 0, s })), ...o });
const nm = i => 'ABCD'[i], one = (r, id) => F.play({ ...r, games: [id] }, nm)[0], F4 = n => Array(n).fill(4);

// Which games suit how many players
A.deepEqual(F.forPlayers(1), []); A.deepEqual(F.forPlayers(2), ['skins', 'match', 'nassau', 'dots']); A.deepEqual(F.forPlayers(3), ['skins', 'nines', 'wolf', 'dots']);
A.deepEqual(F.forPlayers(4), ['skins', 'nassau', 'fourball', 'vegas', 'sixes', 'wolf', 'dots']);
A.deepEqual(F.play(R([F4(18), F4(18)], { games: ['wolf', 'nope', 'skins'] }), nm).map(g => g.id), ['skins']);
A.deepEqual(F.play(R([F4(18)], { games: ['skins'] })), []); A.deepEqual(F.play(R([F4(18), F4(18)], { games: ['skins'], team: 'ambrose' })), []);

// Skins agree with the scoring code already in use, on random rounds with strokes given
for (let t = 0; t < 300; t++) {
  const n = 2 + t % 3, r = R([...Array(n)].map(() => [...Array(18)].map(() => Math.random() < .05 ? null : Math.random() < .05 ? -1 : 3 + Math.floor(Math.random() * 4))), { dh: [0, 5, 12, 23] });
  A.deepEqual(one(r, 'skins').pts, G.games(r).skins);
}
let r = R([[3, 4, 4], [4, 4, 4], [4, 4, 3]], {}); A.deepEqual(one(r, 'skins').pts, [1, 0, 2]); A.deepEqual(one(R([[4, 4], [4, 4]]), 'skins').lines, ['2 carried over']);

// Match play: closed out early, halved, still going, strokes given on the right holes
A.deepEqual(one(R([Array(18).fill(3), F4(18)]), 'match').lines, ['A won 10 & 8']); A.deepEqual(one(R([F4(18), F4(18)]), 'match').lines, ['Halved']);
A.deepEqual(one(R([[3, 4, 4], F4(3)]), 'match').lines, ['A 1 up after 3']); A.deepEqual(one(R([[], []]), 'match').lines, ['Not started']);
A.deepEqual(one(R([[3, ...F4(17)], F4(18)]), 'match').lines, ['A won 1 up']); A.deepEqual(one(R([F4(18), F4(18)], { dh: [0, 1] }), 'match').lines, ['B won 1 up']);

// Nassau: front to A, back to B, overall level. Nine holes has one match
r = R([[3, ...F4(17)], [...F4(17), 3]]); A.deepEqual(one(r, 'nassau').lines, ['Front: A won 1 up', 'Back: B won 1 up', 'Overall: Halved']); A.deepEqual(one(r, 'nassau').pts, [1, 1]);
A.equal(one(R([F4(9), F4(9)], { n: 9 }), 'nassau').lines.length, 1);
r = R([F4(18), F4(18), F4(18), Array(18).fill(3)]); A.deepEqual(one(r, 'nassau').pts, [0, 0, 3, 3]); A.deepEqual(one({ ...r, sides: [[0, 3], [1, 2]] }, 'nassau').pts, [3, 0, 0, 3]);

// Best ball pairs: Stableford takes the better points on each hole
r = R([[3, 6], [5, 4], [4, 4], [4, 4]], { n: 2 }); A.deepEqual(one(r, 'fourball').lines, ['Match: A & B won 1 up', 'Stableford: A & B 5, C & D 4']);

// Vegas: 45 against 44, then 34 against 55, and a ten goes in front
A.deepEqual(one(R([[4], [5], [4], [4]], { n: 1 }), 'vegas').pts, [0, 0, 1, 1]); A.deepEqual(one(R([[4, 3], [5, 4], [4, 5], [4, 5]], { n: 2 }), 'vegas').pts, [20, 20, 0, 0]);
A.deepEqual(one(R([[4], [10], [4], [5]], { n: 1 }), 'vegas').pts, [0, 0, 59, 59]);

// Sixes: everyone partners everyone; A wins every hole so A gets all 18
r = R([Array(18).fill(3), F4(18), F4(18), F4(18)]); A.deepEqual(one(r, 'sixes').pts, [18, 6, 6, 6]); A.equal(one(r, 'sixes').lines[1], 'Holes 7 to 12: A & C 6, B & D 0'); A.equal(one(R([F4(9), F4(9), F4(9), F4(9)], { n: 9 }), 'sixes').lines[2], 'Holes 7 to 9: A & D 0, B & C 0');

// Nines always hands out nine points
A.deepEqual(one(R([[3], [4], [5]], { n: 1 }), 'nines').pts, [5, 3, 1]); A.deepEqual(one(R([[4], [4], [5]], { n: 1 }), 'nines').pts, [4, 4, 1]); A.deepEqual(one(R([[3], [5], [5]], { n: 1 }), 'nines').pts, [5, 2, 2]); A.deepEqual(one(R([[4], [4], [4]], { n: 1 }), 'nines').pts, [3, 3, 3]);
for (let t = 0; t < 200; t++) { const x = R([...Array(3)].map(() => [...Array(18)].map(() => 3 + Math.floor(Math.random() * 4)))); A.equal(Math.round(G.sum(one(x, 'nines').pts) * 100) / 100, 162); }

// Wolf: A is wolf first and picks B, then B goes alone and loses, C alone and wins blind, D has not chosen
r = R([[3, 3, 4, 4], [4, 5, 4, 4], [4, 4, 3, 4], [4, 4, 4, 4]], { n: 4, wolf: [1, -1, -2] }); A.deepEqual(one(r, 'wolf').pts, [3, 2, 7, 1]); A.deepEqual(one(r, 'wolf').lines, ['1 hole needs the wolf’s choice']);
A.deepEqual([0, 1, 2, 3, 4].map(k => F.wolfOf(r, k)), [0, 1, 2, 3, 0]); { const x = R([F4(18), F4(18), F4(18), Array(18).fill(3)], { wolf: Array(18).fill(-1) }); A.equal(F.wolfOf(x, 16), 0); A.deepEqual(one(x, 'wolf').pts, [8, 10, 10, 30]); }
A.deepEqual(one(R([[5], [4], [4], [3]], { n: 1, wolf: [1] }), 'wolf').pts, [0, 0, 3, 3]);

// Dots: a birdie is one, an eagle two, plus whatever was handed out
A.deepEqual(one(R([[3, 2], [4, 4]], { n: 2, dots: [[[1, 'ctp']], [[1, 'chip'], [1, 'putt']]] }), 'dots').pts, [3, 3]);

// Team handicaps: shares go lowest handicap first, whatever order players are typed in
A.equal(F.teamHandicap('ambrose', [20, 10]), 7); A.equal(F.teamHandicap('ambrose', [10, 20]), 7); A.equal(F.teamHandicap('ambrose', [8, 10, 20, 20]), 9); A.equal(F.teamHandicap('ambrose', [8, 12, 18, 24]), 10); A.equal(F.teamHandicap('foursomes', [9, 16]), 13); A.equal(F.teamHandicap('greensomes', [10, 20]), 14);
A.equal(F.teamHandicap('ambrose', [10, null]), null); A.equal(F.teamHandicap('foursomes', [1, 2, 3]), null); A.equal(F.teamHandicap('ambrose', [-2, 6]), 0);

// Nothing breaks on a half-finished or empty round
for (const n of [2, 3, 4]) for (const s of [[], [null, 4], [4], [-1, 4, 5]]) for (const g of F.play(R(Array(n).fill(s), { games: Object.keys(F.GAMES), dh: [null, 3, 40, -2] }), nm)) A.ok(!/undefined|NaN/.test(JSON.stringify(g)), g.id);
console.log('games and team formats pass');
