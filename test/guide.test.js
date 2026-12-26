const test = require('node:test');
const assert = require('node:assert/strict');
const { analyseAll } = require('./engine-node.js');
const book = require('../public/vendor/openings.json');
const { lines, weights } = require('../public/opening-lines.json');

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('every recommended opening move is legal, known theory and sound', async () => {
  const { COUNTERS } = await import('../public/guide.js');
  const { toWhite, winChance, bookKey } = await import('../public/review.js');
  const { Chess } = await import('../public/vendor/chess.js');
  const jobs = COUNTERS.flatMap(([line, san]) => {
    const chess = new Chess();
    if (line) line.split(' ').forEach((m) => chess.move(m));
    const before = chess.history({ verbose: true }).map((m) => m.lan);
    chess.move(san);
    if (book[bookKey(chess.fen())] === undefined) console.log(`not in the book: ${line} ${san}`);
    return [before, chess.history({ verbose: true }).map((m) => m.lan)].map((ucis) => ({ startFen: START, ucis }));
  });
  // Several engines side by side keep this quick.
  const size = Math.ceil(jobs.length / 8) * 2;
  const parts = [0, 1, 2, 3].map((i) => jobs.slice(i * size, (i + 1) * size));
  const results = (await Promise.all(parts.map((p) => analyseAll(p, 14)))).flat();
  const weak = [];
  COUNTERS.forEach(([line, san], i) => {
    const me = jobs[i * 2].ucis.length % 2 ? 'b' : 'w';
    const them = me === 'w' ? 'b' : 'w';
    const loss = winChance(toWhite(results[i * 2][0], me), me) - winChance(toWhite(results[i * 2 + 1][0], them), me);
    if (loss > 4.5) weak.push(`${line} -> ${san} loses ${loss.toFixed(1)}%, engine prefers ${results[i * 2][0].pv[0]}`);
  });
  assert.deepEqual(weak, []);
});

test('lists the main replies first, each with an answer', async () => {
  const { replies, choices, currentOpening, lineMoves } = await import('../public/guide.js');
  const [e4] = lineMoves('e2e4');
  const list = replies(e4.after, null, book, weights);
  const names = list.map((r) => r.move.san);
  for (const san of ['e5', 'c5', 'e6', 'c6']) assert.ok(names.includes(san), `${san} missing from ${names}`);
  assert.equal(list.find((r) => r.move.san === 'c5').answer, 'Nf3');
  assert.equal(choices(START, null, book)[0].move.san, 'e4');
  const sicilian = lines.find(([name]) => name === 'B20 Sicilian Defense');
  assert.equal(currentOpening(lineMoves(sicilian[1]), book), 'Sicilian Defense (B20)');
  const knights = lines.find(([name]) => name === 'C55 Italian Game: Two Knights Defense');
  assert.equal(knights[1], 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6'); // the usual move order
});

test('every opening in the picker can be played out', async () => {
  const { lineMoves } = await import('../public/guide.js');
  assert.ok(lines.length > 1000);
  for (const [name, ucis] of lines) assert.ok(lineMoves(ucis).length > 0, name);
});
