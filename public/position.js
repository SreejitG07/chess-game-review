// Reads the long-term features of a position: pawn structure, open files, strong squares, active and passive pieces.
import { VALUE, other, pieces } from './tactics.js';

export const FILES = 'abcdefgh';
const fileOf = (s) => FILES.indexOf(s[0]);
const rankOf = (s) => Number(s[1]);
/** How far up the board a square is for `color`: 1 is its own back rank, 8 the far one. */
export const height = (s, color) => (color === 'w' ? rankOf(s) : 9 - rankOf(s));
const squareAt = (file, rank) => (file >= 0 && file < 8 && rank >= 1 && rank <= 8 ? FILES[file] + rank : null);
const ahead = (s, color, by = 1) => squareAt(fileOf(s), rankOf(s) + (color === 'w' ? by : -by));
export const inFront = (s, color) => ahead(s, color);
const shade = (s) => (fileOf(s) + rankOf(s)) % 2;
export const distance = (a, b) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)));
const near = (a, b) => Math.abs(fileOf(a) - fileOf(b)) === 1;

/** Squares a pawn of `color` on `s` attacks. */
export const pawnHits = (s, color) => [-1, 1].map((d) => squareAt(fileOf(s) + d, rankOf(s) + (color === 'w' ? 1 : -1))).filter(Boolean);

const squaresOf = (chess, color, type) => pieces(chess, color).filter((p) => p.type === type).map((p) => p.square);

export function readPosition(chess) {
  const pawns = { w: squaresOf(chess, 'w', 'p'), b: squaresOf(chess, 'b', 'p') };
  const kings = { w: squaresOf(chess, 'w', 'k')[0], b: squaresOf(chess, 'b', 'k')[0] };
  // Pawns of both colours standing nose to nose.
  const locked = pawns.w.filter((s) => pawns.b.includes(ahead(s, 'w')));
  const files = [...FILES].map((name) => {
    const has = (c) => pawns[c].some((s) => s[0] === name);
    return { name, w: has('w'), b: has('b'), open: !has('w') && !has('b') };
  });
  const central = locked.filter((s) => 'cdef'.includes(s[0])).length;
  const open = files.filter((f) => f.open);
  const kind = central >= 2 && !open.length ? 'closed' : open.some((f) => 'de'.includes(f.name)) && central === 0 ? 'open' : 'mixed';
  const others = pieces(chess).filter((p) => !'pk'.includes(p.type));
  const queens = others.filter((p) => p.type === 'q').length;
  const points = (c) => pieces(chess, c).reduce((sum, p) => sum + (p.type === 'k' ? 0 : VALUE[p.type]), 0);
  return {
    pawns, kings, locked, files, kind, points: { w: points('w'), b: points('b') },
    endgame: others.length <= 6 && (!queens || others.length <= 3), queens,
  };
}

/** Pawns with no enemy pawn left to stop them, furthest first. */
export function passedPawns({ pawns }, color) {
  const enemy = pawns[other(color)];
  return pawns[color].filter((s) => !enemy.some((e) => Math.abs(fileOf(e) - fileOf(s)) <= 1 && height(e, color) > height(s, color)))
    .sort((a, b) => height(b, color) - height(a, color));
}

/** Pawns of `color` that no other pawn can defend and that the opponent can reach down a file. */
export function weakPawns({ pawns, files }, color) {
  return pawns[color].filter((s) => {
    if (files[fileOf(s)][other(color)]) return false; // shielded by an enemy pawn on the same file
    const neighbours = pawns[color].filter((p) => near(p, s));
    if (!neighbours.length) return true;
    const stop = ahead(s, color);
    return neighbours.every((p) => height(p, color) > height(s, color))
      && pawns[other(color)].some((e) => pawnHits(e, other(color)).includes(stop));
  });
}

/** Squares in the opponent's half that a pawn of `color` guards and no enemy pawn can ever attack. */
export function outposts({ pawns }, color) {
  const guarded = [...new Set(pawns[color].flatMap((s) => pawnHits(s, color)))];
  return guarded.filter((s) => {
    const h = height(s, color);
    return h >= 4 && h <= 6 && 'bcdefg'.includes(s[0]) && !pawns[color].includes(s) && !pawns[other(color)].includes(s)
      && !pawns[other(color)].some((e) => near(e, s) && height(e, color) > h);
  }).sort((a, b) => Math.abs(3.5 - fileOf(a)) - Math.abs(3.5 - fileOf(b)));
}

const HOPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
/** The shortest knight path from `from` to `to` as a list of squares, over empty squares that no enemy pawn covers. */
export function knightPath(chess, from, to, { pawns }) {
  const { color } = chess.get(from);
  const covered = new Set(pawns[other(color)].flatMap((s) => pawnHits(s, other(color))));
  const paths = [[from]];
  const seen = new Set([from]);
  while (paths.length) {
    const path = paths.shift();
    const last = path.at(-1);
    if (last === to) return path;
    if (path.length > 4) continue;
    for (const [f, r] of HOPS) {
      const next = squareAt(fileOf(last) + f, rankOf(last) + r);
      if (!next || seen.has(next) || covered.has(next) || chess.get(next)?.color === color || (chess.get(next) && next !== to)) continue;
      seen.add(next);
      paths.push([...path, next]);
    }
  }
  return null;
}

/** Bishops shut in by their own side's blocked pawns, with those pawns. */
export function badBishops(chess, facts, color) {
  const stuck = facts.pawns[color].filter((s) => 'cdef'.includes(s[0]) && chess.get(ahead(s, color))?.type === 'p');
  return squaresOf(chess, color, 'b').map((square) => ({ square, pawns: stuck.filter((s) => shade(s) === shade(square)) }))
    .filter((b) => b.pawns.length >= 2);
}

/** Pawn moves that challenge an enemy pawn, as { from, to, hits }. Captures count too. */
export function pawnBreaks(moves, { pawns }) {
  return moves.filter((m) => m.piece === 'p' && 'bcdefg'.includes(m.to[0])).flatMap((m) => {
    const hits = m.captured === 'p' ? [m.to] : pawnHits(m.to, m.color).filter((s) => pawns[other(m.color)].includes(s));
    return hits.length ? [{ from: m.from, to: m.to, hits }] : [];
  });
}

/** The side of the board a blocked pawn chain points at: { wing: 'king' | 'queen', front, base }, or null. */
export function chainWing({ pawns, locked }, color) {
  const fronts = pawns[color].filter((s) => 'de'.includes(s[0]) && locked.includes(color === 'w' ? s : ahead(s, color)));
  for (const front of fronts) {
    const bases = pawns[color].filter((s) => pawnHits(s, color).includes(front));
    const base = bases.find((s) => 'de'.includes(s[0])) || bases[0]; // with both neighbours there, the center one sets the direction
    if (base) return { wing: fileOf(front) > fileOf(base) ? 'king' : 'queen', front, base };
  }
  return null;
}

/** How many squares the piece on `square` can go to without being lost to a pawn. */
export function reach(chess, square, { pawns }) {
  const { color } = chess.get(square);
  const covered = new Set(pawns[other(color)].flatMap((s) => pawnHits(s, other(color))));
  return new Set(chess.moves({ square, verbose: true }).map((m) => m.to).filter((to) => !covered.has(to))).size;
}

/** Squares on and around a king. */
export const kingZone = (king) => [-1, 0, 1].flatMap((f) => [-1, 0, 1].map((r) => squareAt(fileOf(king) + f, rankOf(king) + r))).filter(Boolean);

/** Pawns of its own standing right in front of a king. */
export const shield = ({ pawns, kings }, color) => pawns[color].filter((s) => {
  const up = height(s, color) - height(kings[color], color);
  return Math.abs(fileOf(s) - fileOf(kings[color])) <= 1 && up >= 1 && up <= 2;
});
