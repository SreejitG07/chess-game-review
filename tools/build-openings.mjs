// Builds public/opening-lines.json from the opening names: how to reach each named opening, and how
// many known positions lie beyond each one (used to list the main replies first).
// Run with: node tools/build-openings.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { COUNTERS } from '../public/guide.js';
import { Chess } from '../public/vendor/chess.js';

const root = new URL('../public/', import.meta.url);
const book = JSON.parse(readFileSync(new URL('vendor/openings.json', root)));
const key = (fen) => fen.split(' ').slice(0, 2).join(' ');
const start = new Chess().fen();
// Several move orders can reach one position. Prefer the one that passes through the main openings.
const main = new Set(COUNTERS.map(([line]) => {
  const chess = new Chess();
  if (line) line.split(' ').forEach((m) => chess.move(m));
  return key(chess.fen());
}));
const seen = new Map([[key(start), { fen: start, line: [], next: [], main: 0 }]]);
const order = [key(start)];
for (let i = 0; i < order.length; i++) {
  const node = seen.get(order[i]);
  for (const m of new Chess(node.fen).moves({ verbose: true })) {
    const k = key(m.after);
    if (book[k] === undefined) continue;
    const line = [...node.line, m.lan];
    const usual = node.main + main.has(k);
    const known = seen.get(k);
    if (!known) {
      seen.set(k, { fen: m.after, line, next: [], main: usual });
      order.push(k);
    } else if (line.length === known.line.length && usual > known.main) Object.assign(known, { line, main: usual, fen: m.after });
    if (seen.get(k).line.length > node.line.length) node.next.push(k);
  }
}
const bit = new Map(order.map((k, i) => [k, 1n << BigInt(i)]));
const beyond = new Map();
const weights = {};
for (const k of [...order].reverse()) {
  let set = bit.get(k);
  for (const n of seen.get(k).next) set |= beyond.get(n);
  beyond.set(k, set);
  const count = set.toString(2).replaceAll('0', '').length;
  if (count > 4) weights[k] = count;
}
const names = new Map();
for (const k of order) if (book[k] && !names.has(book[k])) names.set(book[k], seen.get(k).line.join(' '));
const lines = [...names].sort(([a], [b]) => a.slice(4).localeCompare(b.slice(4)));
writeFileSync(new URL('opening-lines.json', root), JSON.stringify({ lines, weights }));
console.log(`${lines.length} openings, ${Object.keys(weights).length} weights, ${order.length} of ${Object.keys(book).length} positions reached`);
