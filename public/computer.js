// A game against the computer. It runs in this browser and keeps the same kind of state the server sends for friend games.
import { SIDE, boardResult, other, timeResult, wins } from './outcome.js';
import { winChance, toWhite } from './review.js';
import { Chess } from './vendor/chess.js';

export const RATINGS = { from: 400, to: 2000, step: 50 };

/**
 * How loosely a level judges its moves, on average, in percent of winning chances. Fitted on 226 positions from public
 * Lichess games, so that each level finds the best move about as often, and gives away about as much per move, as people
 * of that Chess.com rating (see `typical` in fairplay.js). Below 600 there was little to go by, so it carries the trend on.
 */
export function looseness(rating) {
  const x = (rating - 400) / 1600;
  return Math.exp(2.861 - 1.992 * x + 0.404 * x * x);
}

/** Picks a move as a player of this rating might. Attention varies, so good moves and real slips both come up. */
export function pickMove(options, rating, random = Math.random) {
  const best = Math.max(...options.map((o) => o.chance));
  const loose = Math.max(0.05, -looseness(rating) * Math.log(1 - random()));
  const weights = options.map((o) => Math.exp((o.chance - best) / loose));
  let at = random() * weights.reduce((a, b) => a + b, 0);
  return (options.find((_, i) => (at -= weights[i]) < 0) || options.find((o) => o.chance === best)).uci;
}

/** Engine lines for the player to move, as moves with their winning chances. */
export const toOptions = (lines, turn) => lines.map((l) => ({ uci: l.pv[0], chance: winChance(toWhite(l, turn), turn) }));

export class ComputerGame {
  /**
   * `opening` is one from practice.js, or nothing for a game from the first move.
   * @param setup    { name, color, rating, minutes, increment, opening }, or what `onSave` was last given
   * @param rate     (ucis) => Promise of engine lines for every legal move
   * @param hooks    { onUpdate(state), onSave(data), onError(error) }
   */
  constructor(setup, rate, hooks, { now = () => Date.now(), random = Math.random, pause } = {}) {
    Object.assign(this, { rate, hooks, now, random });
    this.pause = pause || ((ms) => new Promise((resolve) => { setTimeout(resolve, ms); }));
    this.data = setup.moves ? setup : {
      name: setup.name || 'You', color: setup.color, rating: setup.rating, round: 1, status: 'playing', result: null, reason: null, moves: [],
      time: setup.minutes ? { initial: setup.minutes * 60000, increment: setup.increment * 1000 } : null,
      opening: setup.opening || null,
    };
    this.data.id ??= crypto.randomUUID?.() || String(this.now()); // tells games apart in the history
    if (!setup.moves) this.playOpening();
    this.turn = 0; // goes up whenever the position changes, so late engine answers are dropped
    this.load();
  }

  /** Puts the chosen opening's moves on the board. They cost no time. */
  playOpening() {
    const { data } = this;
    const chess = new Chess();
    data.moves = (data.opening?.moves || []).map((san) => ({ uci: chess.move(san).lan, san, clock: data.time && data.time.initial }));
  }

  /** How many moves the players have made themselves. */
  played() {
    return this.data.moves.length - (this.data.opening?.moves.length || 0);
  }

  load() {
    this.chess = new Chess();
    for (const m of this.data.moves) this.chess.move(m.uci);
    this.next();
  }

  next() {
    this.turn++;
    clearTimeout(this.flag);
    const { data, chess } = this;
    this.clocks = data.time && Object.fromEntries(['w', 'b'].map((c) => [c, data.moves.findLast((m, i) => (i % 2 ? 'b' : 'w') === c)?.clock ?? data.time.initial]));
    // Clocks start once both sides have made their first move, as in friend games.
    this.since = data.time && data.status === 'playing' && this.played() > 1 ? this.now() : null;
    if (this.since) this.flag = setTimeout(() => this.checkFlag(), this.clocks[chess.turn()] + 5);
    this.hooks.onSave(data);
    this.hooks.onUpdate(this.state());
    if (data.status === 'playing' && chess.turn() !== data.color) this.think();
  }

  /** Stops the clocks while the coach is talking, and starts them again afterwards. */
  hold(on) {
    if (on === Boolean(this.held) || (on && !this.since)) return;
    if (on) {
      const color = this.chess.turn();
      this.clocks[color] = this.remaining(color);
      this.since = null;
      clearTimeout(this.flag);
    } else {
      this.since = this.now();
      this.flag = setTimeout(() => this.checkFlag(), this.clocks[this.chess.turn()] + 5);
    }
    this.held = on;
    this.hooks.onUpdate(this.state());
  }

  remaining(color) {
    return Math.max(0, this.clocks[color] - (this.since && this.chess.turn() === color ? this.now() - this.since : 0));
  }

  state() {
    const { data, clocks } = this;
    const computer = { name: `Computer (${data.rating})`, online: true };
    const you = { name: data.name, online: true };
    return {
      id: data.id, round: data.round, you: data.color, status: data.status, time: data.time, moves: [...data.moves], result: data.result, reason: data.reason,
      players: data.color === 'w' ? { w: you, b: computer } : { w: computer, b: you },
      clocks: clocks && { w: this.remaining('w'), b: this.remaining('b') }, running: this.since ? this.chess.turn() : null,
      drawOffer: null, rematch: null, signs: null, opening: data.opening?.name || null,
    };
  }

  async think() {
    const { turn, data } = this;
    try {
      const left = this.clocks ? this.remaining(this.chess.turn()) : Infinity;
      const [lines] = await Promise.all([
        this.rate(data.moves.map((m) => m.uci)),
        this.pause(Math.min(500 + 1300 * this.random(), left / 40)), // an instant reply feels abrupt
      ]);
      if (turn === this.turn) this.play(pickMove(toOptions(lines, this.chess.turn()), data.rating, this.random));
    } catch (error) {
      if (turn === this.turn) this.hooks.onError(error);
    }
  }

  play(uci) {
    if (this.checkFlag()) return;
    const color = this.chess.turn();
    const left = this.clocks && this.remaining(color) + (this.since ? this.data.time.increment : 0);
    const move = this.chess.move(uci);
    this.data.moves.push({ uci: move.lan, san: move.san, clock: left });
    const result = boardResult(this.chess);
    if (result) this.finish(...result);
    else this.next();
  }

  checkFlag() {
    if (this.data.status !== 'playing' || !this.since || this.remaining(this.chess.turn()) > 0) return false;
    this.finish(...timeResult(this.chess));
    return true;
  }

  finish(result, reason) {
    Object.assign(this.data, { status: 'over', result, reason });
    this.next();
  }

  act(action, { uci } = {}) {
    const { data } = this;
    const yours = this.chess.turn() === data.color;
    this.hold(false);
    if (action === 'rematch' && data.status === 'over') {
      // To practise an opening you keep your side. Otherwise the two of you swap.
      const color = data.opening ? data.color : other(data.color);
      Object.assign(data, { round: data.round + 1, color, status: 'playing', result: null, reason: null });
      this.playOpening();
      this.load();
    } else if (data.status !== 'playing') return;
    else if (action === 'move' && yours) this.play(uci);
    else if (action === 'resign') this.finish(wins(other(data.color)), `${SIDE[data.color]} resigned`);
    else if (action === 'undo' && this.canUndo()) {
      data.moves.splice(yours ? -2 : -1); // back to your last turn
      this.load();
    }
  }

  canUndo() {
    return this.data.status === 'playing' && this.data.moves.some((_, i) => i >= this.data.moves.length - this.played() && (i % 2 ? 'b' : 'w') === this.data.color);
  }
}
