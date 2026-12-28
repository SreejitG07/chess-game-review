const test = require('node:test');
const assert = require('node:assert/strict');

const load = async () => ({ ...await import('../public/strategy.js'), ...await import('../public/position.js'), ...await import('../public/vendor/chess.js') });
/** Engine lines in which the named moves are equally good and all the others lose. */
async function linesFor(fen, good, cp = 0) {
  const { Chess } = await load();
  const names = new Set(good);
  const moves = new Chess(fen).moves({ verbose: true });
  for (const g of good) assert.ok(moves.some((m) => m.san === g), `${g} is legal`);
  return moves.map((m) => ({ depth: 10, cp: names.has(m.san) ? cp : -600, pv: [m.lan] }));
}
const plansFor = async (fen, good, cp, prev) => (await load()).advise(fen, await linesFor(fen, good, cp), prev);

const CLOSED = 'r1bq1rk1/ppp1npbp/3p1np1/3Pp3/2P1P3/2N2N2/PP2BPPP/R1BQ1RK1 w - - 0 9';

test('tells closed positions from open ones', async () => {
  const { Chess, readPosition } = await load();
  const kind = (fen) => readPosition(new Chess(fen)).kind;
  assert.equal(kind(CLOSED), 'closed');
  assert.equal(kind('r1bq1rk1/ppp2ppp/2n2n2/2b5/2B5/2N2N2/PPP2PPP/R1BQ1RK1 w - - 0 8'), 'open');
  assert.equal(kind('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), 'mixed');
});

test('in a closed position it recommends knights, and says when that stops being true', async () => {
  const [plan] = await plansFor(CLOSED, ['Ng5', 'Be3', 'Ne1', 'Rb1']);
  assert.equal(plan.key, 'closed');
  assert.match(plan.title, /knights/);
  assert.match(plan.move.text, /^Ng5\./);
  assert.match(plan.parts[3].text, /bishops/);
  assert.deepEqual(plan.parts.map((p) => p.label), ['What is going on', 'The plan', 'Why strong players do it', 'When to do it', 'The psychology']);
});

test('never recommends a plan that no good move follows', async () => {
  const plans = await plansFor(CLOSED, ['Be3', 'Rb1', 'Qc2']);
  assert.ok(plans.length);
  assert.ok(!plans.some((p) => p.key === 'closed'));
  for (const p of plans) assert.match(p.move.text, /^(Be3|Rb1|Qc2)\./);
});

test('something urgent comes before any plan, without naming the move', async () => {
  const mate = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 30';
  const lines = (await linesFor(mate, ['Ra8#'])).map((l) => (l.pv[0] === 'a1a8' ? { depth: 10, mate: 1, pv: l.pv } : l));
  const plans = (await load()).advise(mate, lines);
  assert.deepEqual(plans.map((p) => p.key), ['chance']);
  assert.ok(!plans[0].parts.some((p) => p.text.includes('Ra8')));
  assert.equal((await plansFor('rnbqkbnr/ppp2ppp/8/1B1pp3/4P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 3', ['c6', 'Bd7', 'Nc6']))[0].key, 'check');
});

test('knows endgames, the opening, chains and strong squares', async () => {
  assert.equal((await plansFor('8/5pk1/4p1p1/3p3p/3P3P/4P1P1/5PK1/8 w - - 0 40', ['Kf3', 'Kf1', 'f3']))[0].key, 'king');
  assert.equal((await plansFor('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['e4', 'd4', 'Nf3']))[0].key, 'develop');
  const { Chess, chainWing, knightPath, outposts, readPosition } = await load();
  const facts = (fen) => readPosition(new Chess(fen));
  assert.equal(chainWing(facts(CLOSED), 'w').wing, 'queen');
  assert.equal(chainWing(facts(CLOSED), 'b').wing, 'king');
  const post = '6k1/pp3ppp/3p4/4p3/4P3/2N5/PPP2PPP/6K1 w - - 0 1';
  assert.deepEqual(outposts(facts(post), 'w'), ['d5']);
  assert.deepEqual(knightPath(new Chess(post), 'c3', 'd5', facts(post)), ['c3', 'd5']);
});

test('does not call a capture a quiet improvement', async () => {
  const [plan] = await plansFor('rnb1k1r1/pppp2pp/8/2b5/4Np1q/8/PPPP1NPP/R1BQK2R b KQq - 0 8', ['Bxf2+', 'd5', 'Nc6']);
  assert.notEqual(plan.key, 'patience');
  for (const p of await plansFor('rnb1k1r1/pppp2pp/8/2b5/4Np1q/8/PPPP1NPP/R1BQK2R b KQq - 0 8', ['Bxf2+'])) assert.ok(!['patience', 'worst'].includes(p.key));
});
