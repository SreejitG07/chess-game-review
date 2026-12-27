// What the puzzle page knows about puzzles, apart from how they look.
import { Chess } from './vendor/chess.js';

export const GROUPS = {
  mate: { label: 'Checkmate', themes: ['mateIn1', 'mateIn2', 'mateIn3'], lesson: 'Look at every check first. A forced checkmate beats winning any piece.' },
  fork: { label: 'Forks', themes: ['fork'], lesson: 'One piece attacks two targets at once, so only one of them can be saved.' },
  pin: { label: 'Pins and skewers', themes: ['pin', 'skewer'], lesson: 'Line pieces win material when two enemy pieces stand on the same line.' },
  hanging: { label: 'Loose pieces', themes: ['hangingPiece', 'trappedPiece'], lesson: 'Before each move, look for pieces that are undefended or have nowhere to go.' },
  discovered: { label: 'Discovered attacks', themes: ['discoveredAttack', 'doubleCheck'], lesson: 'Moving one piece opens a line for another, making two threats in one move.' },
  backrank: { label: 'Back rank', themes: ['backRankMate'], lesson: 'A king behind its own pawns has no way out from a rook or queen on the last rank.' },
  sacrifice: { label: 'Sacrifices', themes: ['sacrifice', 'deflection', 'attraction'], lesson: 'Giving up a piece can be worth it when it drags a defender or the king to a bad square.' },
  endgame: { label: 'Endgames', themes: ['endgame'], lesson: 'With few pieces left, active kings and passed pawns decide the game.' },
};
export const LEVELS = { easy: { label: 'Easy', from: 0, to: 1100 }, medium: { label: 'Medium', from: 1100, to: 1600 }, hard: { label: 'Hard', from: 1600, to: 2300 } };

export const levelOf = (rating) => Object.keys(LEVELS).find((l) => rating >= LEVELS[l].from && rating < LEVELS[l].to);

/** One attempt at a puzzle. The first move in the data belongs to the opponent and sets the puzzle up. */
export class Attempt {
  constructor([id, group, rating, fen, moves]) {
    Object.assign(this, { id, group, rating, line: moves.split(' '), done: 0, clean: true });
    this.chess = new Chess(fen);
    this.startFen = fen;
    this.color = this.chess.turn() === 'w' ? 'b' : 'w';
  }

  get solved() { return this.done >= this.line.length || this.chess.isCheckmate(); }
  get expected() { return this.line[this.done]; }
  get yourTurn() { return !this.solved && this.chess.turn() === this.color; }

  /** Plays the next move of the solution, for either side. */
  advance() {
    const uci = this.expected;
    this.done++;
    return this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }

  /** Plays the user's move if it is right. Any checkmate is right, even if the solution has another. */
  try(from, to, promotion) {
    const move = this.chess.move({ from, to, promotion });
    if (move.lan === this.expected || this.chess.isCheckmate()) { this.done++; return true; }
    this.chess.undo();
    this.clean = false;
    return false;
  }
}

/** The first unsolved puzzle after `last`, going round to the start. Once all are solved, simply the next one. */
export function nextPuzzle(list, solved, last) {
  const at = list.findIndex((p) => p[0] === last) + 1;
  const order = [...list.slice(at), ...list.slice(0, at)];
  return order.find((p) => !solved.has(p[0])) || order[0];
}
