// Turns a parsed game plus engine output into classifications, accuracy and explanations.
import { Chess } from './vendor/chess.js';
import {
  NAME, VALUE, SIDE, other, at, list, pieces, playUci, exchangeGain,
  hanging, withTurn, forkTargets, lineTactic, materialSwing,
} from './tactics.js';

// ---------- PGN ----------

export function splitGames(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  return clean.split(/\n(?=\[Event\s)/).map((g) => g.trim()).filter(Boolean);
}

export function parseGame(pgn) {
  const chess = new Chess();
  const tidy = pgn.split('\n').map((line) =>
    line.startsWith('[') ? line : line.replace(/\b0-0-0\b/g, 'O-O-O').replace(/\b0-0\b/g, 'O-O')).join('\n');
  chess.loadPgn(tidy);
  const history = chess.history({ verbose: true });
  if (!history.length) throw new Error('No moves found in this PGN.');
  const comments = new Map(chess.getComments().map((c) => [c.fen, c.comment || '']));
  return {
    headers: chess.getHeaders(),
    startFen: history[0].before,
    end: endReason(chess),
    moves: history.map((m) => ({
      ...shapeMove(m),
      clock: comments.get(m.after)?.match(/%clk\s+([\d:.]+)/)?.[1],
    })),
  };
}

/** The plain fields the app needs from a chess.js move. */
export const shapeMove = (m) => ({
  san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to,
  color: m.color, piece: m.piece, captured: m.captured, promotion: m.promotion,
  before: m.before, after: m.after, number: Number(m.before.split(' ')[5]),
});

function endReason(chess) {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  return null;
}

/** One engine job per position, or a ready-made score where the game has ended. */
export function buildJobs(game) {
  const ucis = game.moves.map((m) => m.uci);
  return [game.startFen, ...game.moves.map((m) => m.after)].map((fen, i) => ({
    startFen: game.startFen, ucis: ucis.slice(0, i), fen,
  }));
}

export function terminalScore(fen) {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { mate: 0, winner: other(chess.turn()) };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0 };
  return null;
}

// ---------- Scores (always from White's side) ----------

export function toWhite(line, turn) {
  const sign = turn === 'w' ? 1 : -1;
  return line.mate !== undefined ? { mate: line.mate * sign } : { cp: line.cp * sign };
}

const mateFor = (s) => (s.mate === undefined ? null : s.winner || (s.mate > 0 ? 'w' : 'b'));

/** Winning chances 0-100 for `color`, using the logistic curve Lichess fitted to real games. */
export function winChance(score, color) {
  const mate = mateFor(score);
  const white = mate ? (mate === 'w' ? 100 : 0) : 100 / (1 + Math.exp(-0.00368208 * score.cp));
  return color === 'w' ? white : 100 - white;
}

export function formatScore(score) {
  const mate = mateFor(score);
  if (mate) return score.mate === 0 ? '#' : `${mate === 'b' ? '-' : ''}M${Math.abs(score.mate)}`;
  const pawns = score.cp / 100;
  return (pawns > 0 ? '+' : '') + pawns.toFixed(Math.abs(pawns) >= 10 ? 1 : 2);
}

export function verdict(score) {
  const mate = mateFor(score);
  if (mate) return score.mate === 0 ? `checkmate for ${SIDE[mate]}` : `a forced mate for ${SIDE[mate]}`;
  const size = Math.abs(score.cp);
  if (size < 50) return 'roughly equal';
  const side = SIDE[score.cp > 0 ? 'w' : 'b'];
  if (size < 150) return `slightly better for ${side}`;
  return size < 300 ? `clearly better for ${side}` : `winning for ${side}`;
}

// ---------- Classification ----------

export const CLASSES = {
  brilliant: { label: 'Brilliant', glyph: '!!', phrase: 'is brilliant' },
  great: { label: 'Great', glyph: '!', phrase: 'is a great move' },
  best: { label: 'Best', glyph: '★', phrase: 'is the best move' },
  excellent: { label: 'Excellent', glyph: '✓', phrase: 'is excellent' },
  good: { label: 'Good', glyph: '•', phrase: 'is good' },
  book: { label: 'Book', glyph: '≡', phrase: 'is a book move' },
  forced: { label: 'Forced', glyph: '→', phrase: 'is forced' },
  inaccuracy: { label: 'Inaccuracy', glyph: '?!', phrase: 'is an inaccuracy' },
  mistake: { label: 'Mistake', glyph: '?', phrase: 'is a mistake' },
  miss: { label: 'Miss', glyph: '×', phrase: 'is a miss' },
  blunder: { label: 'Blunder', glyph: '??', phrase: 'is a blunder' },
};
export const isError = (cls) => ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(cls);

function classify({ move, prev, loss, prevLoss, winAfter, lines, legalCount, inBook, isBest, winBest, winSecond }) {
  if (legalCount === 1) return 'forced';
  if (move.san.endsWith('#')) return 'best';
  if (inBook && loss < 10) return 'book';
  if ((isBest || loss < 2) && winAfter >= 50 && (winSecond ?? 100) < 97 && isSacrifice(move)) return 'brilliant';
  if (isBest) {
    const recapture = prev?.captured && prev.to === move.to;
    const easyCapture = move.captured && exchangeGain(new Chess(move.before), move.to) > 0;
    const onlyMove = lines.length > 1 && winBest - winSecond >= 15;
    return onlyMove && winAfter >= 40 && !recapture && !easyCapture ? 'great' : 'best';
  }
  if (loss < 2) return 'excellent';
  if (loss < 5) return 'good';
  if (loss < 10) return 'inaccuracy';
  if (prevLoss >= 10 && winAfter >= 40) return 'miss';
  return loss < 20 ? 'mistake' : 'blunder';
}

/** Leaves a piece en prise on purpose, rather than trading it or abandoning one already lost. */
function isSacrifice(move) {
  const already = hanging(move.before, move.color);
  if (already.has(move.from)) return false;
  const paid = move.captured ? VALUE[move.captured] : 0;
  return [...hanging(move.after, move.color)]
    .some(([square, h]) => h.type !== 'p' && !already.has(square) && h.gain - paid >= 2);
}

// ---------- Explanations ----------

const HOME_MINORS = { w: ['b1', 'c1', 'f1', 'g1'], b: ['b8', 'c8', 'f8', 'g8'] };
const homeMinors = (chess, color) => HOME_MINORS[color].filter((s) => {
  const p = chess.get(s);
  return p && p.color === color && (p.type === 'n' || p.type === 'b');
}).length;
const rights = (fen, color) => {
  const field = fen.split(' ')[2];
  return color === 'w' ? /[KQ]/.test(field) : /[kq]/.test(field);
};

/** What a move achieves, as verb phrases that follow its notation: "forks the king and queen". */
const achievements = (...args) => achievementDetails(...args).map((a) => a.text);

/**
 * The same, with the board evidence for each phrase.
 * Returns [{ text, arrows: [[from, to]], marks: [square] }], drawn on the position after the move.
 */
export function achievementDetails(fen, uci, { prev, line = [], score } = {}) {
  const before = new Chess(fen);
  const color = before.turn();
  const enemy = other(color);
  const wasCheck = before.isCheck();
  const minorsHome = homeMinors(before, color);
  const gainNow = before.get(uci.slice(2, 4)) ? exchangeGain(new Chess(fen), uci.slice(2, 4)) : 0;
  const after = new Chess(fen);
  const move = playUci(after, uci);
  if (!move) return [];
  if (after.isCheckmate()) return [{ text: 'is checkmate', arrows: [], marks: [pieces(after, enemy).find((p) => p.type === 'k').square] }];

  const out = [];
  const add = (text, arrows = [], marks = []) => out.push({ text, arrows, marks });
  if (score && mateFor(score) === color) add(`forces mate in ${Math.abs(score.mate)}`);

  const path = [[move.from, move.to]];
  if (move.captured) {
    const target = at(move.captured, move.to);
    if (prev?.captured && prev.to === move.to) add(`recaptures on ${move.to}`, path);
    else if (gainNow >= VALUE[move.captured]) add(`takes ${target} for free`, path);
    else if (gainNow > 0) add(`wins material by taking ${target}`, path);
    else add(`takes ${target}`, path);
  }
  if (move.promotion) add(`promotes to a ${NAME[move.promotion]}`);

  const fork = forkTargets(after, move.to);
  if (fork.length) {
    add(`forks ${list(fork.map((t) => (t.type === 'k' ? 'the king' : at(t.type, t.square))))}`,
      fork.map((t) => [move.to, t.square]));
  } else {
    const tactic = lineTactic(after, move.to);
    if (tactic?.kind === 'pin') {
      add(`pins ${at(tactic.front.type, tactic.front.square)} to the ${NAME[tactic.back.type]}`,
        [[move.to, tactic.back.square]], [tactic.front.square]);
    } else if (tactic) {
      add(`skewers the ${NAME[tactic.front.type]} and ${at(tactic.back.type, tactic.back.square)}`,
        [[move.to, tactic.back.square]], [tactic.front.square]);
    }
  }

  const inDanger = hanging(fen, color);
  const stillInDanger = hanging(after.fen(), color);
  const saved = [...inDanger].filter(([s, h]) => h.type !== 'p' && s !== move.from && !stillInDanger.has(s));
  if (inDanger.has(move.from) && !stillInDanger.has(move.to) && !move.captured) {
    add(`moves the attacked ${NAME[move.piece]} to safety`, [[move.from, move.to]]);
  } else if (saved.length) {
    add(`deals with the threat to ${at(saved[0][1].type, saved[0][0])}`, [], [saved[0][0]]);
  }

  if (!fork.length) {
    const old = hanging(fen, enemy);
    const fresh = [...hanging(after.fen(), enemy)]
      .filter(([s, h]) => !old.has(s) && h.type !== 'p')
      .sort((a, b) => b[1].gain - a[1].gain);
    if (fresh.length) {
      const [square, { type }] = fresh[0];
      const attackers = withTurn(after.fen(), color)?.attackers(square, color) || [];
      const from = attackers.includes(move.to) ? move.to : attackers[0];
      add(`threatens ${at(type, square)}`, from ? [[from, square]] : [], [square]);
    }
  }

  if (!out.length) {
    const swing = materialSwing(fen, line, color);
    if (swing.net >= 1) add(`wins ${swing.text} in the line that follows`);
  }
  if (/[kq]/.test(move.flags)) add('castles the king to safety');
  if (wasCheck && !out.length) add('gets out of check');
  if (HOME_MINORS[color].includes(move.from) && 'nb'.includes(move.piece) && minorsHome) {
    add(`develops the ${NAME[move.piece]}`, path);
  }
  if (move.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(move.to)) add('takes space in the center');
  if (move.piece === 'p' && !out.length && isPassed(after, move.to, color)) add('pushes a passed pawn');
  if (move.piece === 'r' && !out.length
    && !pieces(after).some((p) => p.type === 'p' && p.square[0] === move.to[0])) {
    add('puts the rook on an open file');
  }
  if (after.isCheck() && !out.length) add('gives check');
  return out.slice(0, 2);
}

function isPassed(chess, square, color) {
  const file = square.charCodeAt(0);
  const rank = Number(square[1]);
  return !pieces(chess, other(color)).some((p) => p.type === 'p'
    && Math.abs(p.square.charCodeAt(0) - file) <= 1
    && (color === 'w' ? Number(p.square[1]) > rank : Number(p.square[1]) < rank));
}

/** Why the opponent's best reply hurts, when that reply is a capture or a tactic. */
function replyReason(move, reply, line) {
  const me = move.color;
  const them = SIDE[other(me)];
  const after = new Chess(move.after);
  const gain = after.get(reply.to) ? exchangeGain(after, reply.to) : 0;

  if (reply.captured && gain > 0) {
    const victim = at(reply.captured, reply.to);
    if (reply.to === move.to) {
      const defended = new Chess(move.after).attackers(reply.to, me).length > 0;
      return move.captured
        ? `Taking on ${move.to} costs more than it wins, because ${them} takes back with ${reply.san}.`
        : `It puts the ${NAME[reply.captured]} on ${reply.to}, where ${them} can take it with ${reply.san}. ${defended ? 'It is defended, but not well enough.' : 'Nothing defends it there.'}`;
    }
    if (hanging(move.before, me).has(reply.to)) {
      return `It ignores the threat to ${victim}. ${them} can simply take it with ${reply.san}.`;
    }
    const wasGuard = new Chess(move.before).attackers(reply.to, me).includes(move.from);
    const isGuard = after.attackers(reply.to, me).includes(move.to);
    if (wasGuard && !isGuard) {
      return `The ${NAME[move.piece]} was guarding ${victim}. Now that it has moved, ${them} can take with ${reply.san}.`;
    }
    return `It leaves ${victim} open to ${reply.san}.`;
  }

  const next = new Chess(move.after);
  playUci(next, line[0]);
  const fork = forkTargets(next, reply.to);
  if (fork.length) {
    return `It allows ${reply.san}, which forks ${list(fork.map((t) => (t.type === 'k' ? 'the king' : at(t.type, t.square))))}.`;
  }
  const tactic = lineTactic(next, reply.to);
  if (tactic) {
    return tactic.kind === 'pin'
      ? `It allows ${reply.san}, which pins ${at(tactic.front.type, tactic.front.square)} to the ${NAME[tactic.back.type]}.`
      : `It allows ${reply.san}, which skewers the ${NAME[tactic.front.type]} and ${at(tactic.back.type, tactic.back.square)}.`;
  }
  const old = hanging(move.after, me);
  const threatened = [...hanging(next.fen(), me)].filter(([s]) => !old.has(s))
    .sort((a, b) => b[1].gain - a[1].gain).slice(0, 2).map(([s, h]) => at(h.type, s));
  if (threatened.length) {
    return `It allows ${reply.san}, which threatens ${threatened.length > 1 ? 'both ' : ''}${list(threatened)}.`;
  }
  const mine = line[1] && playUci(next, line[1]);
  const followUp = mine && line[2] && playUci(next, line[2]);
  if (followUp?.captured) {
    return `After ${reply.san} ${mine.san}, ${them} follows up with ${followUp.san}, taking the ${NAME[followUp.captured]}.`;
  }
  return null;
}

/** Principle-based reasons, used when no tactic accounts for the drop. */
function positionalReasons(move, game, index, bestMove) {
  const out = [];
  const before = new Chess(move.before);
  const after = new Chess(move.after);
  const { color } = move;
  const castled = /^O-O/.test(move.san);
  const undeveloped = homeMinors(after, color);

  if (!castled && 'kr'.includes(move.piece) && rights(move.before, color) && !rights(move.after, color)) {
    out.push('It gives up the right to castle, so the king is harder to shelter.');
  }
  if (move.piece === 'p') {
    const king = pieces(before, color).find((p) => p.type === 'k').square;
    const homeRank = color === 'w' ? '1' : '8';
    const pawnRank = color === 'w' ? '2' : '7';
    if (king[1] === homeRank && !'de'.includes(king[0]) && move.from[1] === pawnRank
      && Math.abs(king.charCodeAt(0) - move.from.charCodeAt(0)) <= 1) {
      out.push(`It moves a pawn that was sheltering the king on ${king}.`);
    }
  }
  if (move.number <= 12 && undeveloped >= 2) {
    const earlier = [...(game.earlier || []), ...game.moves.slice(0, index)].filter((m) => m.color === color);
    if (move.piece === 'q' && !move.captured) {
      out.push(`It moves the queen while ${undeveloped} minor pieces are still on their starting squares.`);
    } else if ('nb'.includes(move.piece) && !move.captured && earlier.some((m) => m.to === move.from)
      && !hanging(move.before, color).has(move.from)) {
      out.push(`It moves the same ${NAME[move.piece]} again while ${undeveloped} minor pieces are still undeveloped.`);
    } else if (move.piece === 'p' && 'abgh'.includes(move.from[0]) && !move.captured) {
      out.push(`It spends a move on a flank pawn while ${undeveloped} minor pieces are still undeveloped.`);
    }
  }
  if (move.piece === 'b' && move.captured === 'n'
    && pieces(before, color).filter((p) => p.type === 'b').length === 2) {
    out.push('It gives up the bishop pair by trading a bishop for a knight.');
  }
  if (move.piece === 'n' && 'ah'.includes(move.to[0]) && !move.captured) {
    out.push('It puts the knight on the edge of the board, where it controls fewer squares.');
  }
  if (bestMove && /^O-O/.test(bestMove.san)) out.push('It delays castling when the king could have been tucked away.');
  return out.slice(0, 2);
}

/** The first few moves of a line in words: "dxc4, then Qxd8 and Rxd8". */
const sequence = ({ san }) => (san.length > 1 ? `${san[0]}, then ${list(san.slice(1, 3))}` : san[0]);

function explainError(ctx) {
  const { move, cls, best, reply, scoreBefore, scoreAfter, game, index, prev } = ctx;
  const me = move.color;
  const enemy = other(me);
  const why = [];
  let cost = null;
  if (cls === 'miss') why.push(`${SIDE[enemy]}'s last move was an error, and this lets it go unpunished.`);

  const allowsMate = mateFor(scoreAfter) === enemy && mateFor(scoreBefore) !== enemy;
  const missedMate = mateFor(scoreBefore) === me && mateFor(scoreAfter) !== me;
  let explained = false;

  if (new Chess(move.after).isStalemate()) {
    why.push(`It is stalemate. ${SIDE[enemy]} has no legal move and is not in check, so the game is drawn at once.`);
    explained = true;
  }
  if (allowsMate) {
    const n = Math.abs(scoreAfter.mate);
    why.push(n <= 1
      ? `It allows checkmate on the next move with ${reply.san[0]}.`
      : `It allows a forced mate in ${n}, starting with ${reply.san[0]}.`);
    explained = true;
  }
  if (missedMate) {
    why.push(`There was a forced mate in ${Math.abs(scoreBefore.mate)}, and this lets the king escape.`);
    explained = true;
  }
  if (!allowsMate && reply.moves.length) {
    const lost = materialSwing(move.before, [move.uci, ...reply.ucis], me);
    const kept = materialSwing(move.before, best.ucis, me);
    if (lost.net < 0 && kept.net > lost.net) {
      why.push(replyReason(move, reply.moves[0], reply.ucis) || `The trouble starts with ${sequence(reply)}.`);
      cost = `In the engine's main line, ${SIDE[me]} ends up losing ${lost.text}.`;
      explained = true;
    } else if (kept.net >= 1 && kept.net > lost.net && !missedMate) {
      why.push(`It passes up a chance to win ${kept.text}.`);
      explained = true;
    }
  }
  if (!explained) {
    const reasons = positionalReasons(move, game, index, best.moves[0]);
    why.push(...reasons);
    if (reply.moves.length) {
      const does = achievements(move.after, reply.ucis[0], { prev: move, line: reply.ucis });
      const routine = does.every((d) => d.startsWith('recaptures'));
      if (does.length && !routine) why.push(`It allows ${reply.san[0]}, which ${list(does)}.`);
      else if (!reasons.length) {
        why.push(`Nothing is lost right away, but ${SIDE[enemy]} gets the easier game after ${sequence(reply)}.`);
      }
    }
  }
  const from = verdict(scoreBefore);
  const to = verdict(scoreAfter);
  const change = from === to
    ? `The position was already ${to}, and this makes it ${winChance(scoreAfter, me) < 50 ? 'worse' : 'less so'} for ${SIDE[me]}.`
    : `The position goes from ${from} to ${to}.`;

  const does = achievements(move.before, best.ucis[0], { prev, line: best.ucis, score: scoreBefore });
  let instead = does.length
    ? `${best.san[0]} ${list(does)}.`
    : `${best.san[0]} keeps the position ${verdict(scoreBefore)}. No single tactic explains it, so step through the line below to see the idea.`;
  if (allowsMate && !does.includes('is checkmate')) instead += ' It also prevents the mate.';
  return { why: [...why, cost, change].filter(Boolean), reasons: why, cost, change, instead };
}

/** The engine's candidate moves, best first: [{ move, score, why }]. Clearly worse ones are left out. */
export function rankMoves(fen, lines = [], prev) {
  const turn = fen.split(' ')[1];
  const top = lines[0] && winChance(toWhite(lines[0], turn), turn);
  return lines.map((l) => ({ line: l, score: toWhite(l, turn) }))
    .filter(({ score }) => top - winChance(score, turn) < 10)
    .map(({ line, score }) => ({
      move: shapeMove(readLine(fen, line.pv.slice(0, 1)).moves[0]), score, why: describeBest(fen, line.pv, score, prev),
    }));
}

/** One sentence on why the engine's first choice in a position is good. */
export function describeBest(fen, ucis, score, prev) {
  const { san } = readLine(fen, ucis);
  const does = achievements(fen, ucis[0], { prev, line: ucis, score });
  return does.length ? `${san[0]} ${list(does)}.` : `${san[0]} keeps the position ${verdict(score)}.`;
}

function explainGood(ctx) {
  const { move, cls, best, scoreAfter, prev, opening, reply } = ctx;
  if (cls === 'book') return [opening ? `This is known theory: ${openingName(opening)}.` : 'This is a known opening move.'];
  if (cls === 'forced') return ['It was the only legal move.'];
  const does = achievements(move.before, move.uci, { prev, score: scoreAfter });
  const out = [];
  if (cls === 'brilliant') out.push('It gives up material on purpose, and the engine agrees the sacrifice works.');
  if (cls === 'great') out.push('It was the only move that kept the position. Everything else was clearly worse.');
  if (does.length) out.push(`${move.san} ${list(does)}.`);
  if ((cls === 'good' || cls === 'excellent') && best.ucis[0] !== move.uci) {
    out.push(`${best.san[0]} was ${cls === 'good' ? 'a little stronger' : 'the engine\'s top choice, but the difference is tiny'}.`);
  }
  if (!out.length) out.push(`The position is ${verdict(scoreAfter)}.`);
  return out;
}

/** "C50 Italian Game" -> "Italian Game (C50)" */
export const openingName = (entry) => entry.replace(/^(\S+) (.+)$/, '$2 ($1)');

// ---------- Whole-game review ----------

export const bookKey = (fen) => fen.split(' ').slice(0, 2).join(' ');

export function readLine(fen, ucis = []) {
  const chess = new Chess(fen);
  const moves = [];
  for (const uci of ucis.slice(0, 12)) {
    const m = playUci(chess, uci);
    if (!m) break;
    moves.push(m);
  }
  return { ucis: moves.map((m) => m.from + m.to + (m.promotion || '')), san: moves.map((m) => m.san), moves };
}

/**
 * @param game     result of parseGame
 * @param results  engine lines per position (side-to-move scores), one more than there are moves
 * @param openings map of board+turn -> "ECO Name" ('' for a book position with no name of its own)
 */
export function reviewGame(game, results, openings = {}) {
  const fens = [game.startFen, ...game.moves.map((m) => m.after)];
  const scores = fens.map((fen, i) => terminalScore(fen)
    || (results[i][0] ? toWhite(results[i][0], fen.split(' ')[1]) : { cp: 0 }));

  let opening = '';
  let inBook = true;
  let prevLoss = 0;
  const moves = game.moves.map((move, i) => {
    const { color } = move;
    const lines = results[i];
    const best = readLine(move.before, lines[0]?.pv);
    const reply = readLine(move.after, results[i + 1]?.[0]?.pv);
    const isBest = best.ucis[0] === move.uci;
    const winBest = winChance(scores[i], color);
    const winAfter = winChance(scores[i + 1], color);
    const loss = isBest ? 0 : Math.max(0, winBest - winAfter);
    const entry = openings[bookKey(move.after)];
    inBook = inBook && entry !== undefined;
    if (inBook && entry) opening = entry;

    const cls = classify({
      move, prev: game.moves[i - 1], loss, prevLoss, winAfter, lines, inBook, isBest, winBest,
      winSecond: lines[1] ? winChance(toWhite(lines[1], color), color) : undefined,
      legalCount: new Chess(move.before).moves().length,
    });
    prevLoss = loss;
    if (isError(cls)) inBook = false;
    const ctx = {
      move, cls, best, reply, scoreBefore: scores[i], scoreAfter: scores[i + 1],
      game, index: i, prev: game.moves[i - 1], opening,
    };
    return {
      ...move, cls, loss, best, reply, score: scores[i + 1], opening,
      ...(isError(cls) && best.ucis.length ? explainError(ctx) : { why: explainGood(ctx) }),
    };
  });
  const phases = findPhases(game.moves);
  return { moves, scores, results, opening, phases, stats: { w: stats(moves, scores, 'w', phases), b: stats(moves, scores, 'b', phases) } };
}

/**
 * Reviews one move on its own. `prev` is { move, lines } for the move before it, if there was one.
 * `earlier` holds the moves before that, so habits like moving a piece twice are still noticed.
 */
export function reviewMove(move, linesBefore, linesAfter, prev, openings, earlier = []) {
  const moves = prev ? [prev.move, move] : [move];
  const results = [...(prev ? [prev.lines] : []), linesBefore, linesAfter];
  return reviewGame({ startFen: moves[0].before, moves, earlier }, results, openings).moves.at(-1);
}

export const PHASES = { opening: 'Opening', middle: 'Middlegame', end: 'Endgame' };

/**
 * Which part of the game each move belongs to. The middlegame starts once pieces come off (ten or fewer left, not counting
 * kings and pawns), a back rank empties, or move 15 has passed. The endgame starts when six or fewer pieces are left.
 */
export function findPhases(moves) {
  let phase = 'opening';
  return moves.map(({ before, number }) => {
    const ranks = before.split(' ')[0].split('/');
    const pieces = ranks.join('').match(/[nbrq]/gi)?.length || 0;
    const home = Math.min(ranks[0].match(/[nbrqk]/g)?.length || 0, ranks[7].match(/[NBRQK]/g)?.length || 0);
    if (pieces <= 6) phase = 'end';
    else if (phase === 'opening' && (pieces <= 10 || home < 4 || number > 15)) phase = 'middle';
    return phase;
  });
}

/** Accuracy follows Lichess's published formula, so it will differ a little from chess.com's. */
function stats(moves, scores, color, phases) {
  const counts = Object.fromEntries(Object.keys(CLASSES).map((k) => [k, 0]));
  const chances = scores.map((s) => winChance(s, 'w'));
  const size = Math.max(2, Math.min(8, Math.round(moves.length / 10)));
  const own = [];
  moves.forEach((m, i) => {
    if (m.color !== color) return;
    counts[m.cls]++;
    const start = Math.max(0, Math.min(i + 1 - size + 1, chances.length - size));
    const window = chances.slice(start, start + size);
    const mean = window.reduce((a, b) => a + b, 0) / window.length;
    const spread = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length);
    own.push({
      phase: phases[i],
      accuracy: Math.max(1, Math.min(100, 103.1668 * Math.exp(-0.04354 * m.loss) - 3.1669 + 1)),
      weight: Math.max(0.5, Math.min(12, spread)),
    });
  });
  const overall = (list) => {
    if (!list.length) return null;
    const weighted = list.reduce((a, m) => a + m.accuracy * m.weight, 0) / list.reduce((a, m) => a + m.weight, 0);
    const harmonic = list.length / list.reduce((a, m) => a + 1 / m.accuracy, 0);
    return (weighted + harmonic) / 2;
  };
  return { accuracy: overall(own), counts, phases: Object.fromEntries(Object.keys(PHASES).map((p) => [p, overall(own.filter((m) => m.phase === p))])) };
}
