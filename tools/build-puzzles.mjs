// Picks a small, well-liked set from the Lichess puzzle collection (CC0): node tools/build-puzzles.mjs lichess_db_puzzle.csv
import fs from 'node:fs';
import { GROUPS, LEVELS } from '../public/puzzle-rules.js';

const EACH = 20;
const chosen = Object.fromEntries(Object.keys(GROUPS).map((g) => [g, Object.fromEntries(Object.keys(LEVELS).map((l) => [l, []]))]));
const rows = fs.readFileSync(process.argv[2], 'utf8').split('\n').slice(1).map((line) => line.split(',')).filter((r) => r.length > 7)
  .map(([id, fen, moves, rating, deviation, popularity, plays, themes]) => ({ id, fen, moves, rating: +rating, deviation: +deviation, popularity: +popularity, plays: +plays, themes: themes.split(' ') }))
  .filter((p) => p.popularity >= 92 && p.plays >= 1500 && p.deviation <= 85 && p.moves.split(' ').length <= 8)
  .sort((a, b) => b.popularity - a.popularity || b.plays - a.plays);
for (const p of rows) {
  const level = Object.keys(LEVELS).find((l) => p.rating >= LEVELS[l].from && p.rating < LEVELS[l].to);
  // Each puzzle goes in one group only, whichever it fits that is emptiest.
  const group = level && Object.keys(GROUPS).filter((g) => GROUPS[g].themes.some((t) => p.themes.includes(t)) && chosen[g][level].length < EACH)
    .sort((a, b) => chosen[a][level].length - chosen[b][level].length)[0];
  if (group) chosen[group][level].push(p);
}
const out = Object.entries(chosen).flatMap(([group, levels]) => Object.values(levels)
  .flatMap((list) => list.sort((a, b) => a.rating - b.rating).map((p) => [p.id, group, p.rating, p.fen, p.moves])));
fs.writeFileSync(new URL('../public/puzzles.json', import.meta.url), `[\n${out.map((p) => JSON.stringify(p)).join(',\n')}\n]\n`);
console.log(out.length, 'puzzles', Object.entries(chosen).map(([g, l]) => `${g} ${Object.values(l).map((x) => x.length)}`).join(', '));
