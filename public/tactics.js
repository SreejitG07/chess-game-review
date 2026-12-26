// Board facts used to explain moves: what hangs, what is forked, what a line wins.
import { Chess } from './vendor/chess.js';

export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const SIDE = { w: 'White', b: 'Black' };
export const other = (c) => (c === 'w' ? 'b' : 'w');
export const at = (type, square) => `the ${NAME[type]} on ${square}`;

export function list(items) {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

export const pieces = (chess, color) =>
  chess.board().flat().filter((p) => p && (!color || p.color === color));

export function playUci(chess, uci) {
  try {
    return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
}

/** The same position with `color` to move, or null if that would be illegal. */
export function withTurn(fen, color) {
  const parts = fen.split(' ');
  if (parts[1] !== color) {
    parts[1] = color;
    parts[3] = '-';
  }
  const chess = new Chess(parts.join(' '));
  const king = pieces(chess, other(color)).find((p) => p.type === 'k');
  return chess.isAttacked(king.square, color) ? null : chess;
}

/** Material the side to move nets by starting an exchange on `square` (0 if it shouldn't). */
export function exchangeGain(chess, square) {
  const target = chess.get(square);
  if (!target) return 0;
  const attackers = chess.attackers(square, chess.turn())
    .sort((a, b) => VALUE[chess.get(a).type] - VALUE[chess.get(b).type]);
  for (const from of attackers) {
    const move = playUci(chess, from + square + 'q');
    if (!move) continue; // pinned, or a king stepping into check
    const bonus = move.promotion ? VALUE.q - VALUE.p : 0;
    const gain = VALUE[target.type] + bonus - exchangeGain(chess, square);
    chess.undo();
    return Math.max(0, gain);
  }
  return 0;
}

/** Map of square -> { type, gain } for pieces of `owner` the opponent could profitably take. */
export function hanging(fen, owner) {
  const found = new Map();
  const chess = withTurn(fen, other(owner));
  if (!chess) return found;
  for (const p of pieces(chess, owner)) {
    if (p.type === 'k') continue;
    const gain = exchangeGain(chess, p.square);
    if (gain > 0) found.set(p.square, { type: p.type, gain });
  }
  return found;
}

/** Two or more worthwhile targets attacked at once by the piece that just landed on `square`. */
export function forkTargets(chess, square) {
  const piece = chess.get(square);
  if (!piece || piece.type === 'k' || exchangeGain(chess, square) > 0) return [];
  const enemy = other(piece.color);
  const targets = pieces(chess, enemy).filter((t) =>
    t.type !== 'p'
    && chess.attackers(t.square, piece.color).includes(square)
    && (VALUE[t.type] > VALUE[piece.type] || chess.attackers(t.square, enemy).length === 0));
  return targets.length > 1 ? targets.sort((a, b) => VALUE[b.type] - VALUE[a.type]) : [];
}

const ORTHOGONAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const RAYS = { r: ORTHOGONAL, b: DIAGONAL, q: [...ORTHOGONAL, ...DIAGONAL] };

/** A pin or skewer made by the line piece on `square`: { kind, front, back } or null. */
export function lineTactic(chess, square) {
  const piece = chess.get(square);
  if (!piece || !RAYS[piece.type] || exchangeGain(chess, square) > 0) return null;
  for (const [df, dr] of RAYS[piece.type]) {
    const seen = [];
    let file = square.charCodeAt(0) + df;
    let rank = Number(square[1]) + dr;
    while (file >= 97 && file <= 104 && rank >= 1 && rank <= 8 && seen.length < 2) {
      const s = String.fromCharCode(file) + rank;
      const p = chess.get(s);
      if (p) {
        if (p.color === piece.color) break;
        seen.push({ ...p, square: s });
      }
      file += df;
      rank += dr;
    }
    if (seen.length < 2) continue;
    const [front, back] = seen;
    if (front.type !== 'p' && VALUE[back.type] > VALUE[front.type] && VALUE[back.type] > VALUE[piece.type]) {
      return { kind: 'pin', front, back };
    }
    if (VALUE[front.type] > VALUE[back.type] && VALUE[front.type] > VALUE[piece.type] && back.type !== 'p') {
      return { kind: 'skewer', front, back };
    }
  }
  return null;
}

function counts(chess) {
  const c = { w: {}, b: {} };
  for (const p of pieces(chess)) c[p.color][p.type] = (c[p.color][p.type] || 0) + 1;
  return c;
}

/**
 * Follows an engine line and reports the material change for `color` at the last calm position
 * (nobody mid-exchange). Returns { net, text } where text names the pieces, or net 0 if unclear.
 */
export function materialSwing(fen, ucis, color, maxPlies = 10) {
  const chess = new Chess(fen);
  const start = counts(chess);
  let end = null;
  for (const uci of ucis.slice(0, maxPlies)) {
    if (!playUci(chess, uci)) break;
    if (chess.isCheck()) continue;
    const mover = chess.turn();
    const calm = pieces(chess, other(mover)).every((p) => p.type === 'k' || exchangeGain(chess, p.square) === 0);
    if (calm) end = counts(chess);
  }
  if (!end) return { net: 0, text: '' };

  const delta = (c, t) => (end[c][t] || 0) - (start[c][t] || 0);
  const lost = [];
  const won = [];
  let net = 0;
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    const d = delta(color, t) - delta(other(color), t);
    net += d * VALUE[t];
    for (let i = 0; i < Math.abs(d); i++) (d < 0 ? lost : won).push(t);
  }
  // A bishop for a knight is an even trade, so leave it out of the description.
  for (const [a, b] of [['b', 'n'], ['n', 'b']]) {
    while (lost.includes(a) && won.includes(b)) {
      lost.splice(lost.indexOf(a), 1);
      won.splice(won.indexOf(b), 1);
    }
  }
  const [gone, back] = net < 0 ? [lost, won] : [won, lost];
  return { net, text: net ? tradeText(gone, back) : '' };
}

function tradeText(main, comp) {
  const words = (types) => {
    const tally = {};
    types.forEach((t) => { tally[t] = (tally[t] || 0) + 1; });
    return list(Object.entries(tally).map(([t, n]) =>
      n === 1 ? `a ${NAME[t]}` : `${['', '', 'two', 'three', 'four'][n] || n} ${NAME[t]}s`));
  };
  if (main.join() === 'r' && comp.length === 1 && 'bn'.includes(comp[0])) {
    return `the exchange (a rook for a ${NAME[comp[0]]})`;
  }
  return words(main) + (comp.length ? ` for ${words(comp)}` : '');
}
