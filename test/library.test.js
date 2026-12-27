const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const folder = path.join(__dirname, '../public/games');
const read = (file) => JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
const index = read('index.json');
const moves = Object.assign({}, ...fs.readdirSync(folder).filter((f) => f !== 'index.json').map(read));

test('every game in the index has its moves, and both agree', async () => {
  const { RESULTS, unpack } = await import('../public/library.js');
  const games = unpack(index);
  assert.equal(new Set(games.map((g) => g.id)).size, games.length);
  assert.equal(Object.keys(moves).length, games.length);
  for (const g of games) {
    const [white, black, year, result, , , , , sans] = moves[g.id];
    assert.deepEqual([white, black, year, result.replace('1/2-1/2', RESULTS[2])], [g.white, g.black, g.year, RESULTS[g.result]], g.id);
    assert.equal(Math.ceil(sans.split(' ').length / 2), g.moves, g.id);
  }
});

test('the celebrated and title games are legal, and the pictured positions are real', async () => {
  const { Chess } = await import('../public/vendor/chess.js');
  const { unpack } = await import('../public/library.js');
  const games = unpack(index);
  const great = games.filter((g) => g.great);
  assert.ok(great.length >= 50);
  for (const g of [...great, ...games.filter((x) => x.match >= 0).filter((_, i) => i % 5 === 0)]) {
    const chess = new Chess();
    moves[g.id][8].split(' ').forEach((m) => chess.move(m));
    if (g.great) assert.equal(chess.fen().split(' ')[0], g.great.board, g.id);
  }
});

test('title matches have the right scores', async () => {
  const { scores, unpack } = await import('../public/library.js');
  const games = unpack(index);
  const score = (year, name) => scores(games.filter((g) => g.match === index.matches.findIndex((m) => m[0] === year && m[1] === name)));
  assert.deepEqual(score(1960, 'Tal - Botvinnik'), [['Mikhail Tal', 12.5], ['Mikhail Botvinnik', 8.5]]);
  assert.deepEqual(score(1972, 'Fischer - Spassky'), [['Bobby Fischer', 12.5], ['Boris Spassky', 8.5]]);
  assert.deepEqual(score(2013, 'Carlsen - Anand'), [['Magnus Carlsen', 6.5], ['Viswanathan Anand', 3.5]]);
  assert.ok(index.matches.every((_, i) => games.some((g) => g.match === i)));
});

test('names openings, gambits and endings', async () => {
  const { endgameOf, endingAt, familyOf, gambitOf } = await import('../public/game-kinds.js');
  assert.equal(familyOf("Queen's Gambit Declined: Tartakower Defense"), "Queen's Gambit");
  assert.equal(gambitOf('Italian Game: Evans Gambit, Main Line'), 'Evans Gambit');
  assert.equal(gambitOf("King's Gambit Accepted: Kieseritzky Gambit"), 'Kieseritzky Gambit');
  assert.equal(gambitOf('Blumenfeld Countergambit'), 'Blumenfeld Countergambit');
  assert.equal(gambitOf('Ruy Lopez: Closed'), null);
  assert.equal(endingAt('8/5pk1/8/8/8/8/R4PK1/3r4 w - - 0 1'), 'rook');
  assert.equal(endingAt('8/5pk1/8/2b5/3B4/8/5PK1/8 w - - 0 1'), 'bishop');
  assert.equal(endingAt('8/5pk1/8/3b4/3B4/8/5PK1/8 w - - 0 1'), 'opposite');
  assert.equal(endingAt('8/5pk1/8/8/8/8/5PK1/QR6 w - - 0 1'), null);
  assert.deepEqual(endgameOf([...Array(3).fill('4k3/8/8/8/8/8/8/QK6 w - - 0 1'), ...Array(10).fill('4k3/p7/8/8/8/8/P7/K7 w - - 0 1')]), ['pawn', 4]);
});

test('search finds games by surname, year and opening, without accents', async () => {
  const { search, unpack } = await import('../public/library.js');
  const games = unpack(index);
  assert.ok(search(games, 'tal botvinnik 1960').length >= 21);
  assert.ok(search(games, 'grunfeld').length > 20);
  assert.equal(search(games, 'opera game').length, 1);
  assert.deepEqual(search(games, '  '), []);
});
