// Runs the bundled Stockfish under Node so tests exercise the same engine as the browser.
const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

exports.analyseAll = async function analyseAll(jobs, depth = 14) {
  const { createInfoCollector, positionCommand } = await import('../public/engine.js');
  const bin = path.join(__dirname, '../public/vendor/stockfish-19-lite-single.js');
  const child = spawn(process.execPath, [bin], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  let onLine = () => {};
  readline.createInterface({ input: child.stdout }).on('line', (l) => {
    onLine(l);
    if (waiting[0] && l.startsWith(waiting[0].until)) waiting.shift().resolve();
  });
  const send = (cmds, until) => new Promise((resolve) => {
    waiting.push({ until, resolve });
    child.stdin.write(cmds.join('\n') + '\n');
  });
  await send(['uci'], 'uciok');
  await send(['setoption name MultiPV value 2', 'isready'], 'readyok');
  const out = [];
  for (const j of jobs) {
    const info = createInfoCollector();
    onLine = info.push;
    await send([positionCommand(j.startFen, j.ucis), `go depth ${depth}`], 'bestmove');
    out.push(info.lines());
  }
  child.kill();
  return out;
};
