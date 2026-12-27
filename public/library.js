// The game library's data: what each row holds, how games are grouped, and how to search them. No page code here.
import { ENDGAMES, familyOf, gambitOf } from './game-kinds.js';

export const RESULTS = ['1-0', '0-1', '\u00bd-\u00bd'];

/** Rows in games/index.json are arrays to keep the file small. See `write` in tools/build-games.mjs. */
export function unpack(data) {
  const kinds = Object.keys(ENDGAMES);
  return data.games.map(([id, white, black, year, result, event, round, opening, moves, sacrifice, ending, match, best, great]) => {
    const name = data.openings[opening];
    return {
      id, white: data.names[white], black: data.names[black], year, result, event: data.events[event], round, moves, sacrifice: !!sacrifice,
      eco: name.slice(0, 3), opening: name.slice(4), family: familyOf(name.slice(4)), gambit: gambitOf(name.slice(4)),
      ending: ending ? kinds[ending[0]] : null, from: ending ? ending[1] : 0, match,
      best: (best || []).map((i) => data.players[i][0]), great: great ? { name: great[0], note: great[1], board: great[2] } : null,
    };
  });
}

export function groupBy(games, key) {
  const groups = new Map();
  for (const g of games) {
    const k = key(g);
    if (k === null || k === undefined) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(g);
  }
  return groups;
}

export const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f']/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Points each player scored, best first: [['Mikhail Tal', 12.5], ...]. */
export function scores(games) {
  const total = {};
  for (const g of games) {
    total[g.white] = (total[g.white] || 0) + [1, 0, 0.5][g.result];
    total[g.black] = (total[g.black] || 0) + [0, 1, 0.5][g.result];
  }
  return Object.entries(total).sort((a, b) => b[1] - a[1]);
}

export const points = (n) => (n % 1 ? `${Math.floor(n) || ''}\u00bd` : String(n));

const flat = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Games where every word typed appears in a name, the opening, the event, the title or the year. */
export function search(games, text) {
  const words = flat(text).split(/[\s,]+/).filter(Boolean);
  if (!words.length) return [];
  return games.filter((g) => {
    g.text ??= flat([g.white, g.black, g.year, g.event, g.eco, g.opening, g.great?.name].join(' '));
    return words.every((w) => g.text.includes(w));
  });
}
