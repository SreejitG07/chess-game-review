// Builds the "Why is this best?" and "Why is this a blunder?" walkthroughs: short spoken steps, each with its own board picture.
import {
  CLASSES, achievementDetails, readLine, shapeMove, toWhite, verdict, winChance,
} from './review.js';
import { SIDE, list, materialSwing, other } from './tactics.js';

const COLORS = { move: '#baff00', attack: '#ffb02e', enemy: '#ff5a47' };
const arrow = (from, to, kind) => ({ from, to, color: COLORS[kind] });

const standing = (score) => (score.mate === undefined
  ? `the position is ${verdict(score)}`
  : `${SIDE[score.winner || (score.mate > 0 ? 'w' : 'b')]} has a forced mate`);

/**
 * @param fen     position in which the best move is played
 * @param lines   engine lines for that position, best first
 * @param score   its score from White's side
 * @param prev    the move played just before, if any
 * @param instead what was actually played: { move, reply, score, loss }
 * @returns [{ text, line, arrows, marks, score }] where `line` is the moves made since `fen`
 */
export function buildLesson({ fen, lines, score, prev, instead }) {
  const { ucis, moves: raw } = readLine(fen, lines[0].pv);
  const moves = raw.map(shapeMove);
  const [best] = moves;
  const me = SIDE[best.color];
  const them = SIDE[other(best.color)];
  const steps = [];
  const add = (text, line, arrows = [], marks = [], at = score) => steps.push({ text, line, arrows, marks, score: at });

  add(`The best move for ${me} is ${best.san}.`, [], [arrow(best.from, best.to, 'move')]);

  const reasons = achievementDetails(fen, ucis[0], { prev, line: ucis, score });
  const isPath = ([from, to]) => from === best.from && to === best.to;
  reasons.forEach((r, i) => add(
    `${i ? 'It also' : 'It'} ${r.text}.`, [best],
    r.arrows.map((a) => arrow(...a, isPath(a) ? 'move' : 'attack')), r.marks,
  ));
  if (best.san.endsWith('#')) return steps;
  if (!reasons.length) {
    add('There is no immediate threat behind it. Its value shows in what comes next.', [best], [arrow(best.from, best.to, 'move')]);
  }

  // A short mate is worth showing to the end; otherwise the reply and follow-up make the point.
  const plies = score.mate && Math.abs(score.mate) <= 3 ? Math.abs(score.mate) * 2 : 3;
  moves.slice(1, plies).forEach((m, i) => {
    const mine = m.color === best.color;
    const does = mine
      ? achievementDetails(m.before, ucis[i + 1], { prev: moves[i], line: ucis.slice(i + 1) }) : [];
    const opener = mine ? `Then ${me} plays` : i ? `${them} plays` : `${them}'s best answer is`;
    if (mine && m.san.startsWith('O-O')) {
      add(`Then ${me} castles, and the king is safer.`, moves.slice(0, i + 2), [arrow(m.from, m.to, 'move')]);
      return;
    }
    const outcome = does.length && !m.san.endsWith('#') ? `, which ${list(does.map((d) => d.text))}` : '';
    add(`${opener} ${m.san}${m.san.endsWith('#') ? ', and that is checkmate' : outcome}.`, moves.slice(0, i + 2),
      [arrow(m.from, m.to, mine ? 'move' : 'enemy'),
        ...does.flatMap((d) => d.arrows).filter(([from]) => from !== m.from).map((a) => arrow(...a, 'attack'))],
      does.flatMap((d) => d.marks));
  });

  const second = lines[1] && readLine(fen, lines[1].pv).moves[0];
  if (instead && instead.loss >= 5) {
    const reply = instead.reply.moves[0];
    add(reply
      ? `Compare that with ${instead.move.san}. ${them} can answer with ${reply.san}, and ${standing(instead.score)}.`
      : `Compare that with ${instead.move.san}. After it, ${standing(instead.score)}.`,
    [instead.move], reply ? [arrow(reply.from, reply.to, 'enemy')] : [], [instead.move.to], instead.score);
  } else if (second) {
    const secondScore = toWhite(lines[1], best.color);
    const gap = winChance(score, best.color) - winChance(secondScore, best.color);
    add(gap < 5
      ? `It is a close call, though. ${second.san} is almost as good.`
      : `The next best try is ${second.san}, but after that ${standing(secondScore)}.`,
    [], [arrow(second.from, second.to, 'attack')], [], secondScore);
  }

  const swing = score.mate === undefined ? materialSwing(fen, ucis, best.color) : { net: 0 };
  const gain = swing.net > 0 && !reasons.some((r) => r.text.includes('in the line that follows'))
    ? ` In the engine's main line, ${me} wins ${swing.text}.` : '';
  const behind = winChance(score, best.color) < 44 ? ` That is the most ${me} can get here.` : '';
  add(`So with ${best.san}, ${standing(score)}.${gain}${behind}`, [best], [arrow(best.from, best.to, 'move')]);
  return steps;
}

/**
 * Why a bad move is bad, without giving away what should have been played.
 * @param m      a reviewed move, as returned by reviewGame
 * @param before the score before it, from White's side
 */
export function buildMistake(m, before) {
  const them = SIDE[other(m.color)];
  const replies = m.reply.moves.map(shapeMove);
  const [reply] = replies;
  const punish = reply ? [arrow(reply.from, reply.to, 'enemy')] : [];
  const steps = [];
  const add = (text, line, arrows = [], marks = [], score = m.score) => steps.push({ text, line, arrows, marks, score });

  add(`${m.san} ${CLASSES[m.cls].phrase}. Before it, ${standing(before)}.`, [], [arrow(m.from, m.to, 'attack')], [], before);
  m.reasons.forEach((text) => add(text, [m], reply && text.includes(reply.san) ? punish : [], [m.to]));

  // Play out the punishment: a short mate to the end, otherwise the reply and its follow-up.
  const { mate } = m.score;
  const plies = mate && Math.abs(mate) <= 3 ? Math.abs(mate) * 2 - 1 : 3;
  replies.slice(0, plies).forEach((r, i) => {
    const theirs = r.color !== m.color;
    const does = theirs
      ? achievementDetails(r.before, r.uci, { prev: i ? replies[i - 1] : m, line: m.reply.ucis.slice(i) }) : [];
    const opener = i === 0 ? `Watch what happens. ${them} plays` : theirs ? `Then ${them} plays` : `${SIDE[m.color]}'s best try is`;
    const outcome = r.san.endsWith('#') ? ', and that is checkmate'
      : does.length ? `, which ${list(does.map((d) => d.text))}` : '';
    add(`${opener} ${r.san}${outcome}.`, [m, ...replies.slice(0, i + 1)],
      [arrow(r.from, r.to, theirs ? 'enemy' : 'move'),
        ...does.flatMap((d) => d.arrows).filter(([from]) => from !== r.from).map((a) => arrow(...a, 'attack'))],
      does.flatMap((d) => d.marks));
  });

  add([m.cost, m.change].filter(Boolean).join(' '), [m], punish, [m.to]);
  return steps;
}

const WORDS = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
const square = (s) => s.toUpperCase();

/** Rewrites chess notation the way a person would say it: "Bxf7+" -> "bishop takes F7, check". */
export function speakable(text) {
  return text
    .replace(/\bO-O-O([+#]?)/g, (_, end) => `castling queenside${ending(end)}`)
    .replace(/\bO-O([+#]?)/g, (_, end) => `castling kingside${ending(end)}`)
    .replace(/\b([KQRBN])([a-h]?[1-8]?)(x?)([a-h][1-8])([+#]?)/g, (_, p, from, x, to, end) =>
      `${WORDS[p]}${from ? ` from ${square(from)}` : ''} ${x ? 'takes' : 'to'} ${square(to)}${ending(end)}`)
    .replace(/\b(?:([a-h])x)?([a-h][1-8])(?:=([QRBN]))?([+#]?)/g, (_, file, to, promo, end) =>
      `${file ? `${square(file)} pawn takes ` : ''}${square(to)}${promo ? `, promoting to a ${WORDS[promo]}` : ''}${ending(end)}`);
}
const ending = (mark) => (mark === '+' ? ', check' : mark === '#' ? ', checkmate' : '');

