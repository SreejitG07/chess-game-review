// Finds finished Chess.com games by link or by player, from Chess.com's public player data.
// Chess.com can't look a game up by its link alone, so the link is matched against a player's own list of games.
import { lastPart, player, read, sameGame } from './ratings.js';

export const isUsername = (text) => /^[\w-]{2,30}$/.test(text);

/** { id, kind, name } from a Chess.com game link, or null. `name` is only there if the link mentions a player. */
export function readLink(text) {
  let url;
  try { url = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || !/(^|\.)chess\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.toLowerCase().split('/');
  const id = parts.includes('game') && parts.find((p) => /^\d{4,}$/.test(p) || /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(p));
  if (!id) return null;
  const name = url.searchParams.get('username') || '';
  return { id, kind: parts.find((p) => p === 'live' || p === 'daily') || null, name: isUsername(name) ? name : null };
}

/** Live and daily games are numbered separately, so the same number can belong to two games. */
const matches = (g, { id, kind }) => sameGame(g, id) && (!kind || (kind === 'daily') === (g.time_class === 'daily'));

/** A player's finished games, one month at a time, newest first. Throws an error with `missing` if there is no such player. */
export async function* playerMonths(name, signal) {
  const list = await read(`${player(name)}/games/archives`, signal);
  if (!list) throw Object.assign(new Error('No such player'), { missing: true });
  for (const url of (list.archives || []).slice().reverse()) {
    if (!url.startsWith('https://api.chess.com/pub/player/')) continue;
    yield ((await read(url, signal))?.games || []).sort((a, b) => b.end_time - a.end_time);
  }
}

/** A player's name as Chess.com writes it, or null if there is no such player. */
export async function chesscomName(name, signal) {
  const found = await read(player(name), signal);
  return found && (lastPart(found.url) === name.toLowerCase() ? found.url.split('/').pop() : found.username);
}

/**
 * Looks for a username on every site at once. `sites` maps a site to a function that resolves to the player's name or null.
 * Resolves to { found: [{ site, name }], failed: [site] }.
 */
export async function findPlayer(name, sites, signal) {
  const keys = Object.keys(sites);
  const answers = await Promise.allSettled(keys.map((site) => sites[site](name, signal)));
  return {
    found: answers.flatMap((a, i) => (a.value ? [{ site: keys[i], name: a.value }] : [])),
    failed: keys.filter((_, i) => answers[i].status === 'rejected'),
  };
}

/** Whether the review can handle a game: ordinary chess with at least one move. */
export const reviewable = (g) => g.rules === 'chess' && /(^|\s)1\.\s*\S/.test((g.pgn || '').replace(/^\[.*$/gm, ''));

/** One game as `name` saw it. */
export function describeGame(g, name) {
  const white = g.white.username.toLowerCase() === name.toLowerCase();
  const [me, them] = white ? [g.white, g.black] : [g.black, g.white];
  return {
    pgn: g.pgn, side: white ? 'w' : 'b', opponent: them.username, rating: them.rating, kind: g.time_class,
    result: me.result === 'win' ? 'Won' : them.result === 'win' ? 'Lost' : 'Draw', ended: new Date(g.end_time * 1000),
  };
}

/** The newest game that can be reviewed, or null. `pages` lists a player's games, newest first. */
export async function latestGame(name, signal, pages = playerMonths) {
  for await (const games of pages(name, signal)) {
    const found = games.find(reviewable);
    if (found) return describeGame(found, name);
  }
  return null;
}

/**
 * Looks for a link in the games of each player, everyone's newest month first.
 * Resolves to { game, name }, or { game: null, missing } with the names Chess.com doesn't know.
 */
export async function findGame(link, names, { signal, onProgress = () => {} } = {}) {
  let searches = names.map((name) => ({ name, months: playerMonths(name, signal) }));
  const missing = [];
  let checked = 0;
  while (searches.length) {
    const open = [];
    for (const search of searches) {
      try {
        const { value, done } = await search.months.next();
        if (done) continue;
        const game = value.find((g) => matches(g, link));
        if (game) return { game, name: search.name };
        onProgress(++checked);
        open.push(search);
      } catch (e) {
        if (!e.missing) throw e;
        missing.push(search.name);
      }
    }
    searches = open;
  }
  return { game: null, missing };
}
