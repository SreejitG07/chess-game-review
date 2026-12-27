const test = require('node:test');
const assert = require('node:assert/strict');
const { analyseAll } = require('./engine-node.js');
const load = () => import('../public/fairplay.js');

/** `n` contested moves, a given share matching the engine, each other one losing `loss`. */
const moves = (n, share, loss, time = (i) => 5 + (i % 7) * 4) => Array.from({ length: n }, (_, i) => {
  const match = Math.floor((i + 1) * share) > Math.floor(i * share);
  return { ply: i + 1, san: 'Nf3', match, loss: match ? 0 : loss, hard: i % 10 === 0, time: time(i) };
});

test('ordinary play is not flagged, engine-like play is', async () => {
  const { assess } = await load();
  assert.equal(assess(moves(30, 0.3, 7), { rating: 1500 }).level, 'normal');
  assert.equal(assess(moves(30, 0.85, 1), { rating: 1500 }).level, 'unusual');
  assert.ok(assess(moves(30, 0.85, 1), { rating: 1500 }).reasons.length >= 2);
  // The same strong play means less from a master than from a beginner.
  assert.ok(assess(moves(30, 0.5, 4), { rating: 2500 }).gap < assess(moves(30, 0.5, 4), { rating: 900 }).gap);
});

test('says nothing on too few moves, and copes with no rating or clocks', async () => {
  const { assess } = await load();
  assert.equal(assess(moves(14, 1, 0), { rating: 900 }).level, 'few');
  assert.equal(assess([]).level, 'few');
  const blank = assess(moves(30, 0.3, 7, () => null), { rating: '?' });
  assert.equal(blank.level, 'normal');
  assert.equal(blank.known, false);
  assert.equal(blank.even, null);
});

test('even thinking time is mentioned but does not decide the result', async () => {
  const { assess, clockSeconds } = await load();
  const result = assess(moves(30, 0.3, 7, () => 8), { rating: 1500 });
  assert.equal(result.even, true);
  assert.equal(result.level, 'normal');
  assert.match(result.reasons.join(' '), /8 seconds/);
  assert.equal(clockSeconds('0:09:58.2'), 598.2);
});

test('compares a game with the same player\'s others', async () => {
  const { compareGames } = await load();
  const usual = Array.from({ length: 8 }, () => moves(25, 0.3, 7));
  assert.equal(compareGames(moves(30, 0.3, 7), usual).level, 'normal');
  assert.equal(compareGames(moves(30, 0.9, 1), usual).level, 'unusual');
  assert.equal(compareGames(moves(30, 0.9, 1), [moves(20, 0.3, 7)]), null);
});

test('counts only moves with a real choice, and reads time spent', async () => {
  const { evidence } = await load();
  const { parseGame, buildJobs, reviewGame, terminalScore } = await import('../public/review.js');
  const clocks = ['9:58', '9:57', '9:50', '9:55', '9:40', '9:50', '9:35', '9:45'].map((c) => `{[%clk 0:0${c}]}`);
  const sans = ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'];
  const pgn = sans.map((s, i) => `${i / 2 + 1 | 0}${i % 2 ? '...' : '.'} ${s} ${clocks[i]}`).join(' ');
  const game = parseGame(`${pgn} 1-0`);
  const jobs = buildJobs(game);
  const lines = await analyseAll(jobs.slice(0, -1), 10);
  assert.ok(terminalScore(jobs.at(-1).fen));
  const review = reviewGame(game, [...lines, []], {});
  const white = evidence(review, 'w', '600+0');
  assert.deepEqual(white.slice(0, 3).map((m) => m.time), [2, 8, 10]);
  assert.ok(!white.some((m) => m.san === 'Qxf7#')); // already won, so it shows nothing
  const black = evidence(review, 'b', '600+0');
  assert.ok(black.every((m) => m.loss >= 0 && m.loss <= 30));
  assert.equal(black.at(-1).san, 'Nf6');
  assert.equal(black.at(-1).match, false);
});
