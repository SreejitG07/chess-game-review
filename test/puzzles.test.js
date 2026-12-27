const test = require('node:test');
const assert = require('node:assert/strict');
const puzzles = require('../public/puzzles.json');
const load = () => import('../public/puzzle-rules.js');

test('every puzzle can be solved from start to finish', async () => {
  const { Attempt, GROUPS, levelOf } = await load();
  assert.equal(new Set(puzzles.map((p) => p[0])).size, puzzles.length);
  for (const p of puzzles) {
    assert.ok(GROUPS[p[1]] && levelOf(p[2]), p[0]);
    const a = new Attempt(p);
    a.advance();
    while (!a.solved) {
      assert.ok(a.yourTurn, p[0]);
      const uci = a.expected;
      assert.ok(a.try(uci.slice(0, 2), uci.slice(2, 4), uci[4]), p[0]);
      if (!a.solved) a.advance();
    }
    assert.ok(a.clean);
    if (['mate', 'backrank'].includes(p[1])) assert.ok(a.chess.isCheckmate(), p[0]);
  }
});

test('has plenty of puzzles for every theme and level', async () => {
  const { GROUPS, LEVELS, levelOf } = await load();
  for (const g of Object.keys(GROUPS)) for (const l of Object.keys(LEVELS)) {
    assert.ok(puzzles.filter((p) => p[1] === g && levelOf(p[2]) === l).length >= 10, `${g} ${l}`);
  }
});

test('takes back wrong moves and accepts any checkmate', async () => {
  const { Attempt } = await load();
  // After ...d4, both Ra8 and Rb8 are mate.
  const a = new Attempt(['x', 'mate', 800, '6k1/5ppp/8/3p4/8/8/RR4PP/6K1 b - - 0 1', 'd5d4 a2a8']);
  a.advance();
  const fen = a.chess.fen();
  assert.equal(a.try('a2', 'a7'), false);
  assert.deepEqual([a.chess.fen(), a.clean, a.solved], [fen, false, false]);
  assert.equal(a.try('b2', 'b8'), true);
  assert.ok(a.solved);
});

test('moves on to unsolved puzzles, then round again', async () => {
  const { nextPuzzle } = await load();
  const list = [['a'], ['b'], ['c']];
  assert.equal(nextPuzzle(list, new Set(), undefined)[0], 'a');
  assert.equal(nextPuzzle(list, new Set(['b']), 'a')[0], 'c');
  assert.equal(nextPuzzle(list, new Set(['b', 'c']), 'c')[0], 'a');
  assert.equal(nextPuzzle(list, new Set(['a', 'b', 'c']), 'a')[0], 'b');
});
