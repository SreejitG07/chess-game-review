// "What if" lines: the user's own moves from any point in the game, scored as they are played.
import { Chess } from './vendor/chess.js';
import { LiveEngine } from './engine.js';
import { describeBest, reviewMove, shapeMove, terminalScore, toWhite } from './review.js';

const LIMITS = { depth: 16, movetime: 1500 };

export class Explorer {
  /** @param onChange called whenever a score, verdict or position changes */
  constructor(game, review, openings, onChange) {
    Object.assign(this, { game, review, openings, onChange });
    this.active = false;
    this.engine = null;
    this.error = null;
  }

  /**
   * Branches off after `base` game moves, optionally with some moves already on the board.
   * With `planned`, `moves` is a line the engine suggested from move `from` on, and the user's own moves are compared with it.
   */
  open(base, moves = [], { index = moves.length, planned = false, from = 0 } = {}) {
    // Moves shared with the line already open keep their scores.
    const known = this.active && this.base === base ? this.nodes : [];
    let same = true;
    this.active = true;
    this.base = base;
    this.nodes = moves.map((m, i) => {
      const move = shapeMove(m);
      same &&= known[i]?.move.uci === move.uci;
      return same ? known[i] : { move };
    });
    this.plan = planned ? this.nodes.map((n) => n.move) : null;
    this.planFrom = from;
    this.index = index;
    this.evaluate();
  }

  /** Where the line on show leaves the engine's suggestion, or -1 while it still follows it. */
  get departure() {
    return this.plan ? this.nodes.slice(0, this.index).findIndex((n, i) => n.move.uci !== this.plan[i]?.uci) : -1;
  }

  /** Puts the engine's line back, at the point where the user left it. */
  resumePlan() {
    this.open(this.base, this.plan, { index: Math.max(0, this.departure), planned: true, from: this.planFrom });
  }

  scoreAt(index) { return index ? this.nodes[index - 1].score : this.review.scores[this.base]; }

  /** The score of `uci` from position `index`, if the engine looked at that move. */
  scoreOf(index, uci) {
    const line = this.linesAt(index)?.find((l) => l.pv[0] === uci);
    return line ? toWhite(line, this.nodes[index].move.color) : null;
  }

  close() {
    this.active = false;
    this.engine?.cancel();
  }

  destroy() {
    this.active = false;
    this.engine?.destroy();
    this.engine = null;
  }

  get node() { return this.index ? this.nodes[this.index - 1] : null; }
  get fen() { return this.node ? this.node.move.after : this.fenAt(this.base); }
  get score() { return this.node ? this.node.score : this.review.scores[this.base]; }

  fenAt(ply) { return ply ? this.game.moves[ply - 1].after : this.game.startFen; }

  play(from, to, promotion) {
    const chess = new Chess(this.fen);
    const move = shapeMove(chess.move({ from, to, promotion }));
    // Replaying the move already in the line just steps along it.
    if (this.nodes[this.index]?.move.uci !== move.uci) {
      this.nodes.length = this.index;
      this.nodes.push({ move });
    }
    this.go(this.index + 1);
  }

  go(index) {
    this.index = Math.max(0, Math.min(this.nodes.length, index));
    this.evaluate();
  }

  /** The engine's first choice at position `index` of the line, once known. */
  bestAt(index) {
    const pv = this.linesAt(index)?.[0]?.pv;
    if (!pv) return null;
    const fen = index ? this.nodes[index - 1].move.after : this.fenAt(this.base);
    const score = index ? this.nodes[index - 1].score : this.review.scores[this.base];
    const [uci] = pv;
    const move = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { ...shapeMove(move), score, why: describeBest(fen, pv, score, this.before(index)?.move) };
  }

  /** What should have been played instead of the move on show (or now, if none was made yet). */
  best() { return this.bestAt(Math.max(0, this.index - 1)); }

  /** Everything the spoken walkthrough needs about best(). */
  lessonContext() {
    const i = Math.max(0, this.index - 1);
    const { node } = this;
    return {
      fen: i ? this.nodes[i - 1].move.after : this.fenAt(this.base),
      lines: this.linesAt(i),
      score: i ? this.nodes[i - 1].score : this.review.scores[this.base],
      prev: this.before(i)?.move,
      instead: node && node.move.uci !== this.best().uci
        ? { move: node.move, reply: node.review.reply, score: node.score, loss: node.review.loss } : null,
      base: [...this.game.moves.slice(0, this.base), ...this.nodes.slice(0, i).map((n) => n.move)],
    };
  }

  /** The strongest answer to the position on show. */
  bestReply() { return this.bestAt(this.index); }

  toggleBest() {
    this.showBest = !this.showBest;
    this.onChange();
  }

  playBest() {
    const { from, to, promotion } = this.best();
    this.index = Math.max(0, this.index - 1);
    this.play(from, to, promotion);
  }

  linesAt(index) {
    return index ? this.nodes[index - 1].lines : this.review.results[this.base];
  }

  /** What happened just before position `index`, needed to spot recaptures and missed chances. */
  before(index) {
    if (index > 0) return { move: this.nodes[index - 1].move, lines: this.linesAt(index - 1) || [] };
    if (this.base > 0) return { move: this.game.moves[this.base - 1], lines: this.review.results[this.base - 1] };
    return null;
  }

  async evaluate() {
    this.showBest = false;
    const request = this.request = {};
    this.error = null;
    this.engine?.cancel();
    this.onChange();
    const ucis = this.game.moves.slice(0, this.base).map((m) => m.uci);
    try {
      // Earlier positions first: a verdict compares the scores before and after a move.
      // Two positions are enough for a verdict on the last move, so long lines open quickly.
      for (let i = Math.max(1, this.index - 1); i <= this.index; i++) {
        const node = this.nodes[i - 1];
        if (!node.lines) {
          const { after } = node.move;
          const over = terminalScore(after);
          let lines = [];
          if (over) node.score = over;
          else {
            const turn = after.split(' ')[1];
            this.engine ??= new LiveEngine();
            lines = await this.engine.analyse(
              { startFen: this.game.startFen, ucis: [...ucis, ...this.nodes.slice(0, i).map((n) => n.move.uci)] },
              LIMITS,
              (partial) => {
                if (this.request !== request || !partial[0]) return;
                node.score = toWhite(partial[0], turn);
                if (i === this.index) this.onChange();
              },
            );
            if (!lines || this.request !== request) return;
            if (lines[0]) node.score = toWhite(lines[0], turn);
          }
          node.lines = lines;
        }
        const played = [...this.game.moves.slice(0, this.base), ...this.nodes.slice(0, i - 1).map((n) => n.move)];
        if (this.linesAt(i - 1)) node.review ??= reviewMove(node.move, this.linesAt(i - 1) || [], node.lines, this.before(i - 1), this.openings,
          played.slice(0, -1));
      }
    } catch (e) {
      if (this.request !== request) return;
      console.error(e);
      this.error = e.message;
      this.engine?.destroy();
      this.engine = null;
    }
    if (this.request === request) this.onChange();
  }
}
