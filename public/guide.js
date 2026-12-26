// The opening guide: a recommended move for whoever is to play, and the replies to expect.
import { Chess } from './vendor/chess.js';
import { bookKey, describeBest, openingName, shapeMove, toWhite, winChance } from './review.js';

/** [moves so far, recommended move, why]. The side to move is the one being advised. */
export const COUNTERS = [
  // White
  ['', 'e4', 'It takes the center and opens lines for the queen and bishop. 1. d4 is just as good if you like slower games.'],
  ['e4 e5', 'Nf3', 'It develops a knight and attacks the e5 pawn, so Black has to respond.'],
  ['e4 e5 Nf3 Nc6', 'Bb5', 'The Ruy Lopez. It pressures the knight that defends e5 and gets you ready to castle.'],
  ['e4 e5 Nf3 Nc6 Bb5 a6', 'Ba4', 'Keep the bishop and the pressure. Taking on c6 gives up the bishop pair for little.'],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6', 'O-O', 'Castle first. If Black takes on e4, a rook on e1 wins the pawn back.'],
  ['e4 e5 Nf3 Nc6 Bb5 Nf6', 'O-O', 'Against the Berlin, castle and let the rook pressure the e-file.'],
  ['e4 e5 Nf3 Nf6', 'Nxe5', 'Against the Petrov, take the pawn. After 3...d6 the knight steps back to f3.'],
  ['e4 e5 Nf3 Nf6 Nxe5 d6', 'Nf3', 'Step back. Black wins the pawn back on e4, and you develop with a small lead.'],
  ['e4 e5 Nf3 d6', 'd4', 'Against the Philidor, hit the center while Black is passive.'],
  ['e4 c5', 'Nf3', 'Against the Sicilian, prepare d4 to open the center while you are ahead in development.'],
  ['e4 c5 Nf3 d6', 'd4', 'The Open Sicilian. You trade a pawn to get active pieces and more space.'],
  ['e4 c5 Nf3 Nc6', 'd4', 'The Open Sicilian. You trade a pawn to get active pieces and more space.'],
  ['e4 c5 Nf3 e6', 'd4', 'The Open Sicilian. You trade a pawn to get active pieces and more space.'],
  ['e4 c5 Nf3 d6 d4 cxd4', 'Nxd4', 'Recapture with the knight, which stands well in the center.'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6', 'Nc3', 'Defend e4 and develop.'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', 'Be3', 'The English Attack on the Najdorf: f3, Qd2 and castling queenside come next, then a kingside pawn storm.'],
  ['e4 e6', 'd4', 'Against the French, take the full center.'],
  ['e4 e6 d4 d5', 'Nc3', 'Defend e4 and keep the tension. 3. e5 is a simpler choice that gains space.'],
  ['e4 c6', 'd4', 'Against the Caro-Kann, take the full center.'],
  ['e4 c6 d4 d5', 'e5', 'The Advance. You gain space and leave Black a little cramped.'],
  ['e4 c6 d4 d5 e5 Bf5', 'Nf3', 'Develop calmly with Be2 and castling next. Your space advantage does the work.'],
  ['e4 d5', 'exd5', 'Against the Scandinavian, take the pawn. If the queen recaptures, you can chase her.'],
  ['e4 d5 exd5 Qxd5', 'Nc3', 'Develop and attack the queen, which has to move again.'],
  ['e4 d5 exd5 Nf6', 'd4', 'Let the pawn go and take the center instead.'],
  ['e4 Nf6', 'e5', 'Against Alekhine\'s Defense, push the knight and gain space.'],
  ['e4 Nf6 e5 Nd5', 'd4', 'Support the e5 pawn and open your pieces.'],
  ['e4 d6', 'd4', 'Against the Pirc, take the full center while Black waits.'],
  ['e4 d6 d4 Nf6', 'Nc3', 'Defend e4 and develop.'],
  ['e4 g6', 'd4', 'Against the Modern, take the full center while Black waits.'],
  ['d4 d5', 'c4', 'The Queen\'s Gambit. It pressures d5, and the pawn is not really lost if Black takes it.'],
  ['d4 d5 c4 e6', 'Nc3', 'Add pressure on d5 and develop.'],
  ['d4 d5 c4 c6', 'Nf3', 'Against the Slav, develop and keep the option of e3 or Nc3.'],
  ['d4 d5 c4 dxc4', 'Nf3', 'Stop ...e5 first. You win the c4 pawn back with e3 and Bxc4.'],
  ['d4 d5 c4 e5', 'dxe5', 'Against the Albin Countergambit, take the pawn. After 3...d4, play Nf3 and do not rush e3.'],
  ['d4 Nf6', 'c4', 'Take space and stop Black from settling in with ...d5.'],
  ['d4 Nf6 c4 g6', 'Nc3', 'Prepare e4 to build a big center.'],
  ['d4 Nf6 c4 g6 Nc3 Bg7', 'e4', 'Against the King\'s Indian, build the big center you are being offered.'],
  ['d4 Nf6 c4 g6 Nc3 d5', 'cxd5', 'Against the Grünfeld, take, then play e4 for a strong center.'],
  ['d4 Nf6 c4 e6', 'Nf3', 'Develop and avoid the pin of the Nimzo-Indian.'],
  ['d4 Nf6 c4 c5', 'd5', 'Against the Benoni, push past and gain space.'],
  ['d4 Nf6 c4 e5', 'dxe5', 'Against the Budapest Gambit, take the pawn, then develop with Nf3 or Bf4.'],
  ['d4 f5', 'g3', 'Against the Dutch, put the bishop on g2, where it eyes the weakened long diagonal.'],
  // Black
  ['e4', 'e5', 'It claims your share of the center and frees the queen and bishop. 1...c5, the Sicilian, is the sharper choice.'],
  ['e4 e5 Nf3', 'Nc6', 'Defend e5 while developing.'],
  ['e4 e5 Nf3 Nc6 Bb5', 'a6', 'Against the Ruy Lopez, ask the bishop what it wants to do.'],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4', 'Nf6', 'Develop and attack e4.'],
  ['e4 e5 Nf3 Nc6 Bc4', 'Nf6', 'Against the Italian, attack e4 and prepare to castle.'],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5', 'd5', 'The only good way to block the attack on f7. After exd5, answer Na5 to hit the bishop.'],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5', 'Na5', 'Hit the bishop. Taking back with the knight invites the Fried Liver sacrifice on f7.'],
  ['e4 e5 Nf3 Nc6 d4', 'exd4', 'Against the Scotch, take. Leaving the pawn there costs you the center.'],
  ['e4 e5 Nf3 Nc6 d4 exd4 Nxd4', 'Nf6', 'Develop and attack e4.'],
  ['e4 e5 Nf3 Nc6 Nc3', 'Nf6', 'The Four Knights. Match White\'s development.'],
  ['e4 e5 Nf3 Nc6 c3', 'Nf6', 'Against the Ponziani, attack e4 at once, since White\'s knight cannot use c3.'],
  ['e4 e5 f4', 'exf4', 'Against the King\'s Gambit, take the pawn and make White prove it was worth it.'],
  ['e4 e5 Nc3', 'Nf6', 'Against the Vienna, develop and prepare ...d5.'],
  ['e4 e5 Nc3 Nf6 f4', 'd5', 'Against the Vienna Gambit, strike back in the center. Taking on f4 lets White chase your knight with e5.'],
  ['e4 e5 Bc4', 'Nf6', 'Develop and attack e4. It also stops an early Qh5.'],
  ['e4 e5 Qh5', 'Nc6', 'Defend e5 first. Next, stop the mate on f7 with ...g6 when the bishop comes out.'],
  ['e4 e5 Qh5 Nc6 Bc4', 'g6', 'It stops the mate on f7 and chases the queen. After Qf3, play Nf6.'],
  ['e4 e5 d4', 'exd4', 'Take the pawn. If White recaptures with the queen, Nc6 develops with tempo.'],
  ['e4 e5 d4 exd4 c3', 'd5', 'Against the Danish Gambit, return the pawn to free your game instead of grabbing more.'],
  ['d4', 'd5', 'It stops White from playing e4 for free. 1...Nf6 is the more flexible choice.'],
  ['d4 d5 c4', 'e6', 'Against the Queen\'s Gambit, hold d5 firmly. The Slav, 2...c6, does the same job.'],
  ['d4 d5 c4 e6 Nc3', 'Nf6', 'Develop and support d5.'],
  ['d4 d5 Nf3', 'Nf6', 'Develop and keep e4 under control.'],
  ['d4 d5 Bf4', 'c5', 'Against the London, challenge the center before White is settled. ...Nc6 and ...Qb6 follow well.'],
  ['d4 d5 Nf3 Nf6 Bf4', 'c5', 'Against the London, challenge the center before White is settled. ...Nc6 and ...Qb6 follow well.'],
  ['d4 d5 e4', 'dxe4', 'Against the Blackmar-Diemer Gambit, take the pawn, then develop with Nf6.'],
  ['d4 d5 e4 dxe4 Nc3', 'Nf6', 'Develop and hold on to e4 for now.'],
  ['c4', 'e5', 'Against the English, take the center that White has left open.'],
  ['c4 e5 Nc3', 'Nf6', 'Develop and prepare ...d5.'],
  ['Nf3', 'd5', 'Take the center that White has left open.'],
  ['Nf3 d5 c4', 'e6', 'Hold d5 firmly, then develop as in the Queen\'s Gambit.'],
  ['Nf3 d5 g3', 'Nf6', 'Develop and prepare to castle.'],
  ['f4', 'd5', 'Against Bird\'s Opening, take the center and stop e4.'],
  ['b3', 'e5', 'Take the center and blunt the bishop that is heading for b2.'],
  ['g3', 'e5', 'Take the center that White has left open.'],
  ['b4', 'e5', 'Against the Polish, take the center and attack the b4 pawn with the bishop.'],
  ['Nc3', 'd5', 'Take the center. If White plays e4, pushing to d4 gains time on the knight.'],
  ['g4', 'd5', 'Take the center and attack the g4 pawn at once.'],
];

const START = new Chess().fen();
const recommended = new Map(COUNTERS.map(([line, san, why]) => {
  const chess = new Chess();
  if (line) line.split(' ').forEach((m) => chess.move(m));
  return [bookKey(chess.fen()), { san, why }];
}));
// The list above runs from the most common openings to the rarest.
const commonness = new Map([...recommended.keys()].map((k, i) => [k, i]));

const legal = (fen, uci) => shapeMove(new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));

/** The move to play for the side to move: { move, why, score, tip } first, then good alternatives. */
export function choices(fen, lines, book) {
  const turn = fen.split(' ')[1];
  const out = [];
  const add = (move, why, score) => {
    const same = out.find((c) => c.move.uci === move.uci);
    if (same) same.score ??= score;
    else out.push({ move, why, score, name: nameOf(book, move.after) });
  };
  const tip = recommended.get(bookKey(fen));
  if (tip) add(shapeMove(new Chess(fen).move(tip.san)), tip.why);
  const top = lines?.[0] && winChance(toWhite(lines[0], turn), turn);
  for (const l of lines || []) {
    const score = toWhite(l, turn);
    if (top - winChance(score, turn) < 4) add(legal(fen, l.pv[0]), describeBest(fen, l.pv, score), score);
  }
  return out;
}

/** What the side to move usually plays, main openings first, with a ready answer to each. */
export function replies(fen, lines, book, weights) {
  const known = new Chess(fen).moves({ verbose: true }).map(shapeMove)
    .filter((m) => book[bookKey(m.after)] !== undefined)
    .map((m) => ({ m, rank: commonness.get(bookKey(m.after)) ?? Infinity, size: weights[bookKey(m.after)] || 0 }))
    .sort((a, b) => (a.rank === b.rank ? b.size - a.size : a.rank - b.rank)).slice(0, 8).map((k) => k.m);
  const best = lines?.[0] && legal(fen, lines[0].pv[0]);
  if (best && !known.some((m) => m.uci === best.uci)) known.unshift(best);
  return known.map((move) => ({
    move, best: move.uci === best?.uci, name: nameOf(book, move.after), answer: recommended.get(bookKey(move.after))?.san,
  }));
}

const nameOf = (book, fen) => (book[bookKey(fen)] ? openingName(book[bookKey(fen)]) : '');

/** The latest named opening along a list of moves. */
export function currentOpening(moves, book) {
  const last = moves.findLast((m) => book[bookKey(m.after)]);
  return last ? nameOf(book, last.after) : '';
}

/** Plays a stored line from the starting position. */
export function lineMoves(ucis) {
  let fen = START;
  return ucis.split(' ').filter(Boolean).map((uci) => {
    const move = legal(fen, uci);
    fen = move.after;
    return move;
  });
}
