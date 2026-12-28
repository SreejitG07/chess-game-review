const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../public/computer.js');
const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });
/** Lines for every legal move, all worth the same, with `first` on top if it is given. */
async function rater() {
  const { Chess } = await import('../public/vendor/chess.js');
  return async (ucis) => {
    const chess = new Chess();
    ucis.forEach((u) => chess.move(u));
    return chess.moves({ verbose: true }).map((m) => ({ cp: 0, pv: [m.lan] }));
  };
}
async function start(setup) {
  const { ComputerGame } = await load();
  const seen = { saved: null, state: null, errors: [], at: 1000 };
  const hooks = { onUpdate: (s) => { seen.state = s; }, onSave: (d) => { seen.saved = structuredClone(d); }, onError: (e) => seen.errors.push(e) };
  const game = new ComputerGame({ name: 'Ann', color: 'w', rating: 800, minutes: 0, increment: 0, ...setup }, await rater(), hooks,
    { now: () => seen.at, random: () => 0.5, pause: async () => {} });
  await settle();
  return { game, seen };
}

test('levels go from 400 up in steps of 50, and higher ones choose better moves', async () => {
  const { RATINGS, looseness, pickMove } = await load();
  assert.deepEqual(RATINGS, { from: 400, to: 2000, step: 50 });
  for (let r = RATINGS.from; r < RATINGS.to; r += RATINGS.step) assert.ok(looseness(r) > looseness(r + RATINGS.step), String(r));
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const options = [{ uci: 'good', chance: 60 }, { uci: 'poor', chance: 50 }, { uci: 'awful', chance: 20 }];
  const share = (rating) => Array.from({ length: 4000 }, () => pickMove(options, rating, random)).filter((u) => u === 'good').length / 4000;
  const [low, middle, high] = [400, 1200, 2000].map(share);
  assert.ok(low < middle - 0.05 && middle < high - 0.05, `${low} ${middle} ${high}`);
});

test('answers your moves, moves first as White, and never plays for you', async () => {
  const { game, seen } = await start();
  assert.equal(seen.state.moves.length, 0);
  game.act('move', { uci: 'e2e4' });
  await settle();
  assert.equal(seen.state.moves.length, 2);
  assert.equal(seen.state.players.b.name, 'Computer (800)');
  const black = await start({ color: 'b' });
  assert.equal(black.seen.state.moves.length, 1);
  assert.deepEqual([...seen.errors, ...black.seen.errors], []);
});

test('takes back to your last turn, resigns, and swaps sides for a rematch', async () => {
  const { game, seen } = await start();
  assert.equal(game.canUndo(), false);
  game.act('move', { uci: 'e2e4' });
  game.act('undo'); // while the computer is thinking
  await settle();
  assert.equal(seen.state.moves.length, 0);
  game.act('move', { uci: 'd2d4' });
  await settle();
  game.act('undo');
  assert.equal(seen.state.moves.length, 0);
  game.act('resign');
  assert.deepEqual([seen.state.status, seen.state.result, seen.state.reason], ['over', '0-1', 'White resigned']);
  game.act('rematch');
  await settle();
  assert.deepEqual([seen.state.you, seen.state.round, seen.state.moves.length], ['b', 2, 1]);
});

test('keeps the clock, and loses on time', async () => {
  const { game, seen } = await start({ minutes: 1, increment: 2 });
  game.act('move', { uci: 'e2e4' });
  await settle();
  assert.equal(seen.state.running, 'w');
  seen.at += 10000;
  game.act('move', { uci: 'd2d4' });
  assert.equal(seen.state.clocks.w, 52000);
  await settle();
  seen.at += 60000;
  game.act('move', { uci: 'g1f3' });
  assert.equal(seen.state.reason, 'White ran out of time');
  clearTimeout(game.flag);
});

test('carries on from a saved game', async () => {
  const { game, seen } = await start();
  game.act('move', { uci: 'e2e4' });
  await settle();
  const again = await start(seen.saved);
  assert.deepEqual(again.seen.state.moves, seen.state.moves);
  assert.equal(again.seen.state.players.b.name, 'Computer (800)');
});

test('every opening to practise is legal and is the opening it says', async () => {
  const { PRACTICE } = await import('../public/practice.js');
  const { familyOf, gambitOf, openingOf } = await import('../public/game-kinds.js');
  const { slug } = await import('../public/library.js');
  const { Chess } = await import('../public/vendor/chess.js');
  const book = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/vendor/openings.json'), 'utf8'));
  assert.equal(new Set(PRACTICE.map((o) => o.key)).size, PRACTICE.length);
  for (const o of PRACTICE) {
    const chess = new Chess();
    const fens = o.moves.map((san) => { assert.equal(chess.move(san).san, san); return chess.fen(); });
    const name = openingOf(fens, book)[1];
    const special = { 'sicilian-najdorf': /Najdorf/, 'sicilian-dragon': /Dragon/, 'london-system': /London System/ }[o.key];
    if (special) assert.match(name, special);
    else assert.ok([familyOf(name), gambitOf(name) || ''].map(slug).includes(o.key), `${o.key}: ${name}`);
  }
});

test('starts from a chosen opening, and a rematch repeats it with the same side', async () => {
  const { practiceFor } = await import('../public/practice.js');
  const opening = practiceFor('caro-kann-defense');
  const { game, seen } = await start({ color: 'b', opening, minutes: 5 });
  const sans = () => seen.state.moves.slice(0, 2).map((m) => m.san);
  assert.deepEqual(sans(), ['e4', 'c6']);
  assert.equal(seen.state.moves.length, 3); // the computer, as White, has gone on from there
  assert.equal(seen.state.running, null);
  assert.equal(game.canUndo(), false); // the opening itself cannot be taken back
  game.act('move', { uci: 'd7d5' });
  await settle();
  assert.equal(seen.state.running, 'b');
  game.act('undo');
  assert.equal(seen.state.moves.length, 3);
  const again = await start(seen.saved);
  assert.deepEqual([again.seen.state.moves.length, again.seen.state.opening], [3, 'Caro-Kann Defense']);
  game.act('resign');
  game.act('rematch');
  await settle();
  assert.deepEqual([seen.state.you, seen.state.round, seen.state.moves.length, ...sans()], ['b', 2, 3, 'e4', 'c6']);
  clearTimeout(game.flag);
  clearTimeout(again.game.flag);
});

test('the clocks wait while the coach talks, and run again after the next move', async () => {
  const { game, seen } = await start({ minutes: 5 });
  game.act('move', { uci: 'e2e4' });
  await settle();
  seen.at += 10000;
  game.hold(true);
  assert.equal(seen.state.running, null);
  seen.at += 60000;
  assert.equal(game.remaining('w'), 290000);
  game.hold(false);
  assert.equal(seen.state.running, 'w');
  seen.at += 1000;
  assert.equal(game.remaining('w'), 289000);
  game.hold(true);
  game.act('move', { uci: 'd2d4' });
  assert.equal(seen.saved.moves[2].clock, 289000);
  game.act('resign'); // stops the timer
});
