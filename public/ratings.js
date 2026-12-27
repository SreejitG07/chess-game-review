// Current ratings, pictures and recent games for the two players, from Chess.com's or Lichess's public player data.
import { lichessClass, lichessPlayers, lichessRatings, lichessRecent } from './lichess.js';

const CLASSES = ['rapid', 'blitz', 'bullet', 'daily'];

/** Chess.com usernames in a game's headers. Empty unless the game was played there, so names never match strangers. */
export function chesscomPlayers(headers) {
  if (!/(^|\/\/|\.)chess\.com(\/|$)/i.test(headers.Site || '') && !/^https?:\/\/(www\.)?chess\.com\//i.test(headers.Link || '')) return {};
  return Object.fromEntries(['White', 'Black'].filter((side) => /^[\w-]{2,30}$/.test(headers[side] || '')).map((side) => [side, headers[side]]));
}

/** Where a game was played, if it's a site whose players can be looked up: { site, label, players }, or null. */
export function playedOn(headers) {
  for (const [site, label, players] of [['chesscom', 'Chess.com', chesscomPlayers(headers)], ['lichess', 'Lichess', lichessPlayers(headers)]]) {
    if (Object.keys(players).length) return { site, label, players };
  }
  return null;
}

/** The kind of game, sorted the way the site it was played on does it. */
export const gameKind = (headers) => (playedOn(headers)?.site === 'lichess' ? lichessClass : timeClass)(headers.TimeControl);

/** Which rating a time control counts towards, as Chess.com sorts them. */
export function timeClass(control = '') {
  if (/^\d+\/\d+$/.test(control)) return 'daily';
  const [, base, extra = 0] = control.match(/^(\d+)(?:\+(\d+(?:\.\d+)?))?$/) || [];
  if (!base) return null;
  const seconds = Number(base) + 40 * Number(extra);
  return seconds < 180 ? 'bullet' : seconds < 600 ? 'blitz' : 'rapid';
}

/** { rapid: { now, best }, ... } with only the kinds of chess this player has played. */
export function readStats(stats) {
  const out = {};
  for (const c of CLASSES) {
    const now = stats?.[`chess_${c}`]?.last?.rating;
    const best = stats?.[`chess_${c}`]?.best?.rating;
    if (Number.isFinite(now)) out[c] = { now, best: Number.isFinite(best) ? best : null };
  }
  return out;
}

/** Reads public Chess.com data. Resolves to null for something that doesn't exist, and throws if it can't be reached. */
export async function read(url, signal) {
  const limit = AbortSignal.timeout(15000);
  const response = await fetch(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal: signal ? AbortSignal.any([signal, limit]) : limit,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Chess.com answered ${response.status}`);
  return response.json();
}

export const player = (name) => `https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}`;

export const lastPart = (link = '') => link.split(/[?#]/)[0].split('/').filter(Boolean).pop()?.toLowerCase();

/** Whether a link or ID points to this game. A daily game's page address and the link in its PGN use different IDs. */
export function sameGame(g, link) {
  const id = lastPart(link);
  return Boolean(id) && [lastPart(g.url), g.uuid?.toLowerCase(), lastPart(g.pgn?.match(/\[Link "([^"]*)"\]/)?.[1])].includes(id);
}

/** PGNs of a player's finished rated games of one kind, newest first, leaving out the game being reviewed. */
export function pickGames(games, kind, skip) {
  return games.filter((g) => g.rated && g.rules === 'chess' && g.pgn && (!kind || g.time_class === kind) && !sameGame(g, skip)
    && !/\[SetUp "1"\]/.test(g.pgn) && (g.pgn.match(/\d+\.\s/g) || []).length >= 20)
    .sort((a, b) => b.end_time - a.end_time).map((g) => g.pgn);
}

/** Up to `count` recent games from the site this one was played on. */
export const recentFrom = (site, name, options) => (site === 'lichess' ? lichessRecent : recentGames)(name, options);

/** Up to `count` recent games, looking back through the last six months they played in. */
export async function recentGames(name, { kind, skip, count, signal }) {
  const months = (await read(`${player(name)}/games/archives`, signal))?.archives || [];
  const found = [];
  for (const url of months.slice(-6).reverse()) {
    if (!url.startsWith('https://api.chess.com/pub/player/')) continue;
    found.push(...pickGames((await read(url, signal))?.games || [], kind, skip));
    if (found.length >= count) break;
  }
  return found.slice(0, count);
}

const seen = new Map();

/** A profile picture's address, only if it is on Chess.com's own image server. */
export const pictureUrl = (profile) => (/^https:\/\/images\.chesscomfiles\.com\//.test(profile?.avatar || '') ? profile.avatar : null);

/** Resolves to { ratings, picture } or { error }. Never rejects. */
async function lookUp(name, site) {
  const key = `${site}:${name.toLowerCase()}`;
  if (seen.has(key)) return seen.get(key);
  try {
    if (site === 'lichess') {
      const ratings = await lichessRatings(name);
      if (!ratings) return { error: 'missing' };
      seen.set(key, { ratings, picture: null });
      return seen.get(key);
    }
    const stats = await read(`${player(name)}/stats`);
    if (!stats) return { error: 'missing' };
    const profile = await read(player(name)).catch(() => null); // ratings still count without a picture
    const found = { ratings: readStats(stats), picture: pictureUrl(profile) };
    seen.set(key, found);
    return found;
  } catch {
    return { error: 'offline' };
  }
}

/** Looks up both players, one after the other as both sites ask. Null when it wasn't played on either. */
export async function fetchRatings(headers) {
  const place = playedOn(headers);
  if (!place) return null;
  const out = {};
  for (const [side, name] of Object.entries(place.players)) out[side] = await lookUp(name, place.site);
  return out;
}
