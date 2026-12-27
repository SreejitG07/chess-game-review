const test = require('node:test');
const assert = require('node:assert/strict');
const { analyseAll } = require('./engine-node.js');
const openings = require('../public/vendor/openings.json');

const load = () => import('../public/review.js');
async function review(pgn) {
  const { parseGame, buildJobs, reviewGame } = await load();
  const game = parseGame(pgn);
  return reviewGame(game, await analyseAll(buildJobs(game), 12), openings).moves;
}

test('reads chess.com style PGN with clocks, annotations and variations', async () => {
  const { parseGame } = await load();
  const g = parseGame('[White "A"]\n[Black "B"]\n\n1. e4 {[%clk 0:09:58.2]} 1... e5 {[%clk 0:09:55]} 2. Nf3 $1 (2. f4 exf4) 2... Nc6! 3. Bc4 Bc5 4. 0-0 Nf6 1/2-1/2');
  assert.deepEqual(g.moves.map((m) => m.san), ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6']);
  assert.equal(g.moves[0].clock, '0:09:58.2');
});

test('starts from a custom position', async () => {
  const { parseGame } = await load();
  const g = parseGame('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 30"]\n\n30... Kd7 31. e4 *');
  assert.equal(g.moves[0].number, 30);
  assert.equal(g.moves[0].color, 'b');
});

test('splits files with several games and rejects bad input', async () => {
  const { splitGames, parseGame } = await load();
  assert.equal(splitGames('[Event "1"]\n\n1. e4 *\r\n\r\n[Event "2"]\n\n1. d4 *').length, 2);
  assert.throws(() => parseGame('1. e4 e5 2. Ke3'));
  assert.throws(() => parseGame('hello there'));
});

test('exchange counting respects defenders and pins', async () => {
  const { Chess } = await import('../public/vendor/chess.js');
  const { exchangeGain } = await import('../public/tactics.js');
  assert.equal(exchangeGain(new Chess('4k3/8/2p5/3p4/8/8/3R4/4K3 w - - 0 1'), 'd5'), 0);
  assert.equal(exchangeGain(new Chess('4k3/8/8/3p4/8/8/3R4/4K3 w - - 0 1'), 'd5'), 1);
  assert.equal(exchangeGain(new Chess('4r1k1/8/8/3p4/8/4N3/8/4K3 w - - 0 1'), 'd5'), 0);
});

test('explains allowing mate and offers a move that stops it', async () => {
  const moves = await review('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
  const nf6 = moves[5];
  assert.equal(nf6.cls, 'blunder');
  assert.match(nf6.why[0], /checkmate on the next move with Qxf7#/);
  assert.match(nf6.instead, /prevents the mate/);
  assert.equal(moves[6].cls, 'best');
});

test('explains a piece left hanging', async () => {
  const moves = await review('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Nc3 axb5 5. Nxb5 *');
  assert.equal(moves[6].cls, 'blunder');
  assert.match(moves[6].why[0], /ignores the threat to the bishop on b5/);
});

test('reviews a single what-if move the same way as a game move', async () => {
  const { parseGame, buildJobs, reviewMove } = await load();
  // Instead of 3... Nf6??, Black defends against Qxf7 mate with 3... g6.
  const game = parseGame('1. e4 e5 2. Bc4 Nc6 3. Qh5 g6 *');
  const results = await analyseAll(buildJobs(game), 12);
  const [prev, move] = game.moves.slice(-2);
  const r = reviewMove(move, results[5], results[6], { move: prev, lines: results[4] }, {});
  assert.ok(['best', 'great', 'excellent'].includes(r.cls), r.cls);
});

test('what-if moves get the same reasons as game moves, including earlier habits', async () => {
  const { parseGame, buildJobs, reviewGame, reviewMove } = await load();
  // The knight on d7 moved two turns ago, so noticing that takes the moves before the previous one.
  const game = parseGame('1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 Nbd7 7. Rc1 c6 8. Bd3 dxc4 9. Bxc4 Nb8 *');
  const results = await analyseAll(buildJobs(game), 10);
  const inGame = reviewGame(game, results, {}).moves.at(-1);
  const [prev, move] = game.moves.slice(-2);
  const whatIf = reviewMove(move, results.at(-2), results.at(-1), { move: prev, lines: results.at(-3) }, {}, game.moves.slice(0, -2));
  assert.match(whatIf.why.join(' '), /moves the same knight again/);
  assert.deepEqual(whatIf.why, inGame.why);
});

test('says chess notation in words', async () => {
  const { speakable } = await import('../public/coach.js');
  assert.equal(speakable('The best move for White is Bxf7+.'), 'The best move for White is bishop takes F7, check.');
  assert.equal(speakable('exd8=Q# or O-O-O'), 'E pawn takes D8, promoting to a queen, checkmate or castling queenside');
  assert.equal(speakable('Nbd2 and the pawn on a2'), 'knight from B to D2 and the pawn on A2');
});

test('walks through why a move is bad without naming the best move', async () => {
  const { parseGame, buildJobs, reviewGame, isError } = await load();
  const { buildMistake } = await import('../public/coach.js');
  const { Chess } = await import('../public/vendor/chess.js');
  const pgns = [
    '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0',
    '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1',
    '[SetUp "1"]\n[FEN "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1"]\n\n1. Qf7 1/2-1/2',
  ];
  let checked = 0;
  for (const pgn of pgns) {
    const game = parseGame(pgn);
    const review = reviewGame(game, await analyseAll(buildJobs(game), 12), {});
    review.moves.forEach((m, i) => {
      if (!isError(m.cls)) return;
      checked++;
      const steps = buildMistake(m, review.scores[i]);
      const text = steps.map((s) => s.text).join(' ');
      if (process.env.SHOW) console.log(`\n${steps.map((s) => s.text).join('\n   ')}`);
      assert.ok(m.reasons.length && steps.length >= 3, text);
      assert.doesNotMatch(text, /undefined|null|NaN/);
      assert.ok(!text.includes(`best move is ${m.best.san[0]}`));
      for (const s of steps) {
        const board = new Chess(s.line.at(-1)?.after || m.before);
        for (const a of s.arrows) assert.ok(board.get(a.from) || s.line.at(-1)?.from === a.from, `${s.text} ${a.from}`);
      }
      if (m.san === 'Nf6') assert.match(steps.at(-2).text, /Qxf7#, and that is checkmate/);
      if (m.san === 'Qf7') assert.match(text, /stalemate/);
    });
  }
  assert.ok(checked >= 5, String(checked));
});

test('builds a walkthrough whose arrows match the board', async () => {
  const { parseGame, buildJobs, reviewGame } = await load();
  const { buildLesson } = await import('../public/coach.js');
  const { Chess } = await import('../public/vendor/chess.js');
  const game = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1');
  const review = reviewGame(game, await analyseAll(buildJobs(game), 12), openings);
  review.moves.forEach((m, i) => {
    const steps = buildLesson({
      fen: m.before, lines: review.results[i], score: review.scores[i], prev: game.moves[i - 1],
      instead: m.uci === m.best.ucis[0] ? null : { move: m, reply: m.reply, score: m.score, loss: m.loss },
    });
    assert.ok(steps.length >= 2);
    for (const s of steps) {
      assert.doesNotMatch(s.text, /undefined|null|NaN/);
      const board = new Chess(s.line.at(-1)?.after || m.before);
      // Each arrow starts at a piece, or at the square the last move left.
      for (const a of s.arrows) assert.ok(board.get(a.from) || s.line.at(-1)?.from === a.from, `${s.text} ${a.from}`);
    }
    if (process.env.SHOW) console.log(`\n${m.san}: ${steps.map((s) => s.text).join('\n   ')}`);
  });
});

test('ranks several candidate moves and leaves out much weaker ones', async () => {
  const { rankMoves } = await load();
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  // White can take a free queen; nothing else comes close.
  const free = '4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1';
  const [open, only] = await analyseAll([{ startFen: START, ucis: [] }, { startFen: free, ucis: [] }], 12);
  const many = rankMoves(START, open);
  assert.equal(many.length, 3);
  assert.ok(many[0].score.cp >= many[1].score.cp && many[1].score.cp >= many[2].score.cp);
  assert.ok(many.every((m) => m.why.startsWith(m.move.san)));
  assert.deepEqual(rankMoves(free, only).map((m) => m.move.san), ['Nxd5']);
});

test('splits a game into opening, middlegame and endgame', async () => {
  const { findPhases } = await load();
  const at = (fen, number = 5) => ({ before: `${fen} w - - 0 ${number}`, number });
  const full = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  const ten = 'r2qk2r/pppppppp/2n5/2b5/2B5/2N5/PPPPPPPP/R2QK2R';
  const six = '3rk2r/pppppppp/8/2b5/2B5/8/PPPPPPPP/3RK2R';
  assert.deepEqual(findPhases([at(full), at(ten), at(full), at(six), at(ten)]), ['opening', 'middle', 'middle', 'end', 'end']);
  assert.deepEqual(findPhases([at(full, 15), at(full, 16)]), ['opening', 'middle']);
  assert.deepEqual(findPhases([at('rnbqk2r/pppppppp/5n2/2b5/8/8/PPPPPPPP/RNBQKBNR'), at('r1b1k3/ppppqppp/2n2n2/2b4r/8/8/PPPPPPPP/RNBQKBNR')]), ['opening', 'middle']);
  assert.deepEqual(findPhases([at('4k3/8/8/8/8/8/4P3/4K3', 30)]), ['end']);
});
