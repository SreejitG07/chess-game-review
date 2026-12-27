const test = require('node:test');
const assert = require('node:assert/strict');
const { analyseAll } = require('./engine-node.js');

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('compares the user\'s own move with the line the engine suggested', async () => {
  const { Explorer } = await import('../public/explore.js');
  const { readLine } = await import('../public/review.js');
  const { buildLesson } = await import('../public/coach.js');
  const [first] = await analyseAll([{ startFen: START, ucis: [] }], 10);
  const explorer = new Explorer({ startFen: START, moves: [] }, { results: first, scores: [{ cp: 30 }], moves: [] }, {}, () => {});
  explorer.engine = { cancel() {}, destroy() {}, analyse: async (job) => (await analyseAll([job], 12))[0].at(-1) };
  const settled = async () => { for (let i = 0; i < 400 && !explorer.node?.review; i++) await new Promise((r) => setTimeout(r, 25)); };

  const { moves } = readLine(START, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5']);
  explorer.open(0, moves, { index: 4, planned: true });
  await settled();
  assert.equal(explorer.departure, -1);
  assert.equal(explorer.nodes.length, 5, 'the rest of the line stays available');

  explorer.play('h2', 'h4'); // instead of Bb5
  await settled();
  assert.equal(explorer.departure, 4);
  assert.equal(explorer.plan[4].san, 'Bb5');
  assert.ok(explorer.node.review.why.length);

  explorer.go(4);
  explorer.play('f1', 'c4'); // a good move, but not the one in the line
  await settled();
  const { review } = explorer.node;
  const steps = buildLesson({
    fen: review.before, lines: [{ pv: [review.uci, ...review.reply.ucis] }], score: review.score, verdict: 'is good',
    rival: { ...explorer.plan[4], score: { cp: 30 } },
  });
  assert.equal(steps[0].text, 'Bc4 is good.');
  assert.ok(steps.some((s) => /^The engine (slightly )?prefers Bb5/.test(s.text)));
  assert.ok(!steps.some((s) => s.text.includes('The best move for')));

  const { buildSequence } = await import('../public/coach.js');
  const talk = buildSequence({ fen: START, moves, score: { cp: 30 } });
  assert.equal(talk.length, moves.length + 2);
  assert.match(talk[1].text, /^White starts with e4, /);
  assert.match(talk[2].text, /^Black answers with e5, /);
  assert.match(talk[5].text, /^Then White plays Bb5, /);
  assert.match(talk.at(-1).text, /neither side wins any material/);

  explorer.resumePlan();
  assert.deepEqual([explorer.index, explorer.departure, explorer.nodes.length], [4, -1, 5]);
  assert.ok(explorer.nodes[3].review, 'finished verdicts are kept');
});
