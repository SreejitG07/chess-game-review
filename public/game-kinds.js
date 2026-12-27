// Works out what kind of game a game was: its opening, its gambit and its endgame.
import { bookKey } from './review.js';

/** The last named opening position a game reached, as [ECO code, name], or null. */
export function openingOf(fens, book) {
  const entry = fens.slice(0, 50).findLast((fen) => book[bookKey(fen)]);
  return entry ? [book[bookKey(entry)].slice(0, 3), book[bookKey(entry)].slice(4)] : null;
}

/** "Sicilian Defense: Najdorf Variation" belongs to the family "Sicilian Defense". */
export function familyOf(name) {
  return name.split(/[:,]/)[0].replace(/ (Accepted|Declined)$/, '').trim();
}

/** The gambit in an opening's name, if there is one: "Italian Game: Evans Gambit, Main Line" gives "Evans Gambit". */
export function gambitOf(name) {
  const part = name.split(/[:,]/).map((p) => p.trim()).findLast((p) => /gambit\b/i.test(p));
  return part ? part.replace(/(gambit)\b.*$/i, '$1') : null;
}

export const ENDGAMES = {
  pawn: 'Pawn endings', rook: 'Rook endings', queen: 'Queen endings', opposite: 'Opposite-coloured bishops', bishop: 'Same-coloured bishops',
  knight: 'Knight endings', 'bishop-knight': 'Bishop against knight', 'rook-minor': 'Rook against bishop or knight',
  'rook-and-minor': 'Rook and minor piece each', 'queen-rook': 'Queen against rook', 'rook-pawns': 'Rook against pawns', 'queen-pawns': 'Queen against pawns',
};

/** The kind of ending on the board, or null if there is too much left. */
export function endingAt(fen) {
  const board = fen.split(' ')[0];
  const left = { w: '', b: '' };
  const shades = [];
  let pawns = 0;
  let square = 0;
  for (const ch of board) {
    if (ch === '/') continue;
    if (ch >= '1' && ch <= '8') { square += Number(ch); continue; }
    const type = ch.toLowerCase();
    if (type === 'p') pawns++;
    else if (type !== 'k') left[ch === type ? 'b' : 'w'] += type;
    if (type === 'b') shades.push(((square >> 3) + square) % 2);
    square++;
  }
  if (!pawns) return null;
  const [more, less] = [left.w, left.b].map((s) => [...s].sort().join('')).sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  switch (`${more}|${less}`) {
    case '|': return 'pawn';
    case 'r|r': case 'rr|rr': return 'rook';
    case 'q|q': return 'queen';
    case 'n|n': return 'knight';
    case 'b|b': return shades[0] === shades[1] ? 'bishop' : 'opposite';
    case 'b|n': return 'bishop-knight';
    case 'b|r': case 'n|r': return 'rook-minor';
    case 'br|br': case 'nr|nr': case 'br|nr': return 'rook-and-minor';
    case 'q|r': case 'rr|q': return 'queen-rook';
    case 'r|': return 'rook-pawns';
    case 'q|': return 'queen-pawns';
    default: return null;
  }
}

/** The ending a game spent longest in and the ply it began at, if it lasted at least five moves each: ['rook', 63]. */
export function endgameOf(fens) {
  const spent = {};
  fens.forEach((fen, i) => {
    const kind = endingAt(fen);
    if (kind) (spent[kind] ??= { from: i + 1, plies: 0 }).plies++;
  });
  const [longest] = Object.entries(spent).sort((a, b) => b[1].plies - a[1].plies);
  return longest?.[1].plies >= 10 ? [longest[0], longest[1].from] : null;
}
