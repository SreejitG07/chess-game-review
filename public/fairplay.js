// Measures how engine-like a player's moves are. It describes what happened; it can't prove why.
import { Chess } from './vendor/chess.js';
import { exchangeGain } from './tactics.js';
import { toWhite, winChance } from './review.js';

/** Seconds in a PGN clock such as "0:09:58.2". */
export const clockSeconds = (text) => text.split(':').reduce((total, part) => total * 60 + Number(part), 0);

/** Seconds spent on each move, or null where the PGN doesn't say. Days-long games don't count. */
function thinkingTimes(moves, control = '') {
  const [, base, extra = 0] = control.match(/^(\d+)(?:\+(\d+(?:\.\d+)?))?$/) || [];
  if (!base) return moves.map(() => null);
  const left = {};
  return moves.map((m) => {
    const before = left[m.color] ?? (m.number === 1 ? Number(base) : null);
    left[m.color] = m.clock ? clockSeconds(m.clock) : null;
    if (before === null || left[m.color] === null) return null;
    return Math.max(0, before + Number(extra) - left[m.color]);
  });
}

/** The moves that say something about a player: past the opening, with a real choice, and the game still open. */
export function evidence(review, color, control) {
  const times = thinkingTimes(review.moves, control);
  return review.moves.flatMap((m, i) => {
    const lines = review.results[i];
    if (m.color !== color || m.cls === 'book' || m.cls === 'forced' || !lines || lines.length < 2 || !m.best.moves.length) return [];
    const [first, second] = lines.map((l) => winChance(toWhite(l, color), color));
    if (first < 10 || first > 90) return [];
    const [best] = m.best.moves;
    const prev = review.moves[i - 1];
    const gap = first - second;
    if (best.captured && ((prev?.captured && prev.to === best.to)
      || (gap >= 10 && exchangeGain(new Chess(m.before), best.to) > 0))) return []; // anyone would see it
    return [{ ply: i + 1, san: m.san, match: m.uci === m.best.ucis[0], loss: Math.min(30, m.loss), hard: gap >= 15, time: times[i] }];
  });
}

// What ordinary players score, fitted to 153 public Lichess blitz and rapid games rated about 800 to 2300.
const typical = (rating) => ({
  rate: Math.min(0.45, 0.16 + 0.00009 * rating),
  loss: 6.3 * Math.exp(-0.0006 * (rating - 1000)),
});
const STYLE = { rate: 0.05, loss: 0.15 }; // honest players of one rating differ from each other by about this much
const UNRATED = 2200; // with no rating to go by, allow for a strong player
const CHESSCOM = 200; // the same player is usually rated lower on Chess.com than on Lichess
export const ENOUGH = 15; // contested moves needed before saying anything
const LOOK = 2.5; // about 1 honest result in 50 scored this high
const UNUSUAL = 4.5; // none of them did

export const LEVELS = {
  few: 'Not enough evidence', normal: 'Nothing unusual', look: 'Worth a closer look', unusual: 'Very unusual',
};

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const percent = (x) => `${Math.round(100 * x)}%`;

/** Average share of matches and winning chances lost, and how far both sit above what's typical. */
function score(moves, rating) {
  const n = moves.length;
  const rate = moves.filter((m) => m.match).length / n;
  const loss = mean(moves.map((m) => m.loss));
  const usual = typical(rating);
  const matchGap = (rate - usual.rate) / Math.sqrt((usual.rate * (1 - usual.rate)) / n + STYLE.rate ** 2);
  const lossGap = (usual.loss - loss) / (usual.loss * Math.sqrt(2.25 / n + STYLE.loss ** 2));
  return { rate, loss, usual, gap: (matchGap + lossGap) / Math.SQRT2 };
}

/** Judges one player's evidence, from one game or several together. */
export function assess(moves, { rating, chesscom } = {}) {
  const known = Number(rating) > 0;
  const strength = Math.max(600, Math.min(2800, known ? Number(rating) + (chesscom ? CHESSCOM : 0) : UNRATED));
  const hard = moves.filter((m) => m.hard);
  const base = { moves: moves.length, matched: moves.filter((m) => m.match), hard: hard.length, found: hard.filter((m) => m.match), known, reasons: [] };
  if (moves.length < ENOUGH) return { ...base, level: 'few' };

  const { rate, loss, usual, gap } = score(moves, strength);
  const level = gap >= UNUSUAL ? 'unusual' : gap >= LOOK ? 'look' : 'normal';
  const reasons = [];
  const who = known ? 'players of this rating' : 'a strong club player';
  if (level !== 'normal') {
    if (rate > usual.rate) reasons.push(`Chose the engine's top move ${percent(rate)} of the time when there was a real choice. About ${percent(usual.rate)} is typical for ${who}.`);
    if (loss < usual.loss) reasons.push(`Gave away ${loss.toFixed(1)}% winning chances per move. About ${usual.loss.toFixed(1)}% is typical.`);
    if (base.hard >= 3 && base.found.length === base.hard) reasons.push(`Found all ${base.hard} of the hard moves, where only one move was good.`);
  }
  const times = moves.map((m) => m.time).filter((t) => t !== null);
  let even = null;
  if (times.length >= ENOUGH && mean(times) >= 3) {
    const average = mean(times);
    even = Math.sqrt(mean(times.map((t) => (t - average) ** 2))) / average < 0.4;
    if (even) reasons.push(`Spent close to ${Math.round(average)} seconds on almost every move. Most people think longer when a move is hard.`);
  }
  return { ...base, level, rate, loss, usual, gap, even, reasons };
}

/** Whether one game is out of line with the same player's other games. */
export function compareGames(now, others) {
  const all = others.flat();
  if (now.length < ENOUGH || all.length < 3 * ENOUGH) return null;
  const share = (moves) => moves.filter((m) => m.match).length / moves.length;
  const [here, usual] = [share(now), share(all)];
  const [lossHere, lossUsual] = [now, all].map((moves) => mean(moves.map((m) => m.loss)));
  const pooled = share([...now, ...all]);
  const spread = 1 / now.length + 1 / all.length;
  const matchGap = (here - usual) / Math.sqrt(Math.max(0.05, pooled * (1 - pooled)) * spread + STYLE.rate ** 2);
  const lossGap = (lossUsual - lossHere) / (Math.max(1, lossUsual) * Math.sqrt(2.25 * spread + STYLE.loss ** 2));
  const gap = (matchGap + lossGap) / Math.SQRT2;
  return { here, usual, lossHere, lossUsual, gap, level: gap >= UNUSUAL ? 'unusual' : gap >= LOOK ? 'look' : 'normal' };
}
