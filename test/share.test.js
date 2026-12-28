const test = require('node:test');
const assert = require('node:assert/strict');

const load = async () => ({ ...await import('../public/share.js'), ...await import('../public/review.js') });

test('a shared game comes back with the same moves, players and side', async () => {
  const { packGame, parseGame, unpackGame } = await load();
  const game = parseGame(`[Event "Live Chess"]\n[White "José O'Neil 😀"]\n[Black "?"]\n[Result "1-0"]\n[WhiteElo "1200"]\n\n1. e4 {[%clk 0:09:58]} e5 (1... c5) 2. Nf3 Nc6 3. Bb5 1-0`);
  const packed = await packGame(game, 'b');
  assert.match(packed, /^[\w-]+$/);
  const { side, pgn } = await unpackGame(packed);
  const back = parseGame(pgn);
  assert.equal(side, 'b');
  assert.deepEqual(back.moves.map((m) => m.uci), game.moves.map((m) => m.uci));
  assert.match(back.headers.White, /^José O'Neil 😀$/);
  assert.equal(back.headers.WhiteElo, '1200');
  assert.equal(back.headers.Result, '1-0');
});

test('keeps a game that starts from another position', async () => {
  const { packGame, parseGame, unpackGame } = await load();
  const game = parseGame('[SetUp "1"]\n[FEN "8/5pk1/4p1p1/3p3p/3P3P/4P1P1/5PK1/8 b - - 0 40"]\n\n40... Kf6 41. Kf3 Kf5 *');
  const back = parseGame((await unpackGame(await packGame(game, 'w'))).pgn);
  assert.equal(back.startFen, game.startFen);
  assert.equal(back.moves.at(-1).after, game.moves.at(-1).after);
});

test('links stay short for library games, and all of them survive the trip', async () => {
  const { packGame, parseGame, unpackGame } = await load();
  const shelf = Object.values(require('../public/games/3.json')).filter((_, i) => i % 15 === 0);
  for (const [White, Black, , Result, , , , , moves] of shelf) {
    const game = parseGame(`[White "${White}"]\n[Black "${Black}"]\n[Result "${Result}"]\n\n${moves} ${Result}`);
    const packed = await packGame(game, 'w');
    assert.ok(packed.length < 2000, `${White}: ${packed.length}`);
    assert.equal(parseGame((await unpackGame(packed)).pgn).moves.length, game.moves.length);
  }
});

test('refuses links that are cut short, changed, or unpack to something huge', async () => {
  const { packGame, parseGame, unpackGame } = await load();
  const packed = await packGame(parseGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6'), 'w');
  await assert.rejects(unpackGame(packed.slice(0, -10)));
  await assert.rejects(unpackGame('hello there'));
  const huge = require('node:zlib').deflateRawSync('w'.repeat(5e6)).toString('base64url');
  await assert.rejects(unpackGame(huge));
});

test('names the file after the players', async () => {
  const { fileName } = await load();
  assert.equal(fileName({ White: 'José Raúl Capablanca', Black: 'a/b' }), 'Jose-Raul-Capablanca-vs-a-b.pgn');
});
