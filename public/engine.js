// Talks UCI to a pool of Stockfish workers. One worker analyses one position at a time.

const ENGINE_URL = 'vendor/stockfish-19-lite-single.js';

/** Collects UCI "info" lines into the latest result per MultiPV slot. */
export function createInfoCollector() {
  const lines = [];
  return {
    push(text) {
      // Bound scores are provisional, so wait for the exact one.
      if (!text.startsWith('info ') || / (lower|upper)bound/.test(text)) return;
      const m = text.match(/ depth (\d+) .*?score (cp|mate) (-?\d+).* pv (.+)$/);
      if (!m) return;
      const slot = Number(text.match(/ multipv (\d+)/)?.[1] ?? 1) - 1;
      lines[slot] = { depth: Number(m[1]), [m[2]]: Number(m[3]), pv: m[4].trim().split(/\s+/) };
    },
    lines: () => lines.filter(Boolean),
  };
}

export function positionCommand(startFen, ucis) {
  return `position fen ${startFen}${ucis.length ? ' moves ' + ucis.join(' ') : ''}`;
}

class Engine {
  constructor() {
    this.worker = new Worker(ENGINE_URL);
    this.failed = new Promise((_, reject) => {
      this.worker.onerror = (e) => reject(new Error('The chess engine failed to load. ' + (e.message || '')));
    });
    this.failed.catch(() => {});
    this.ready = this.exchange(['uci'], 'uciok')
      .then(() => this.exchange(['setoption name Hash value 32', 'setoption name MultiPV value 3', 'isready'], 'readyok'));
  }

  exchange(commands, until, onLine) {
    const done = new Promise((resolve) => {
      this.worker.onmessage = ({ data }) => {
        const text = String(data);
        onLine?.(text);
        if (text.startsWith(until)) resolve();
      };
      commands.forEach((c) => this.worker.postMessage(c));
    });
    return Promise.race([done, this.failed]);
  }

  async analyse(startFen, ucis, { depth, movetime }, onUpdate) {
    await this.ready;
    const info = createInfoCollector();
    await this.exchange(
      [positionCommand(startFen, ucis), `go depth ${depth} movetime ${movetime}`],
      'bestmove',
      (text) => {
        info.push(text);
        if (onUpdate && text.startsWith('info ') && info.lines().length) onUpdate(info.lines());
      },
    );
    return info.lines();
  }
}

/** Rates every legal move at a low depth, for the computer opponent. The coach asks for more depth. */
export class MoveRater {
  constructor(startFen) {
    this.startFen = startFen;
    this.engine = new Engine();
    this.busy = this.engine.ready.then(() => this.engine.exchange(['setoption name MultiPV value 256', 'isready'], 'readyok'));
  }

  rate(ucis, limits = { depth: 8, movetime: 1500 }) {
    const lines = this.busy.then(() => this.engine.analyse(this.startFen, ucis, limits));
    this.busy = lines.catch(() => {});
    return lines;
  }
}

/** A single engine for interactive use: a new request interrupts the one in progress. */
export class LiveEngine {
  constructor() {
    this.engine = new Engine();
    this.latest = 0;
    this.busy = Promise.resolve();
  }

  /** Resolves with the engine lines, or null if a newer request replaced this one. */
  analyse(job, limits, onUpdate) {
    const id = ++this.latest;
    this.engine.worker.postMessage('stop');
    const current = this.busy.then(async () => {
      if (id !== this.latest) return null;
      const lines = await this.engine.analyse(job.startFen, job.ucis, limits,
        (partial) => { if (id === this.latest) onUpdate?.(partial); });
      return id === this.latest ? lines : null;
    });
    this.busy = current.catch(() => {});
    return current;
  }

  cancel() {
    this.latest++;
    this.engine.worker.postMessage('stop');
  }

  destroy() {
    this.latest++;
    this.engine.worker.terminate();
  }
}

export class EnginePool {
  constructor(size = Math.max(1, Math.min(6, Math.floor((navigator.hardwareConcurrency || 4) / 2)))) {
    this.engines = Array.from({ length: size }, () => new Engine());
    this.cancelled = false;
  }

  /** Runs every job, calling onResult(index, lines) as each one finishes. */
  async run(jobs, limits, onResult) {
    let next = 0;
    await Promise.all(this.engines.map(async (engine) => {
      while (next < jobs.length && !this.cancelled) {
        const i = next++;
        const lines = await engine.analyse(jobs[i].startFen, jobs[i].ucis, limits);
        if (!this.cancelled) onResult(i, lines);
      }
    }));
  }

  destroy() {
    this.cancelled = true;
    this.engines.forEach((e) => e.worker.terminate());
  }
}
