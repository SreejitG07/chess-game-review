// Current Chess.com ratings for the two players, from Chess.com's public player data.
const CLASSES = ['rapid', 'blitz', 'bullet', 'daily'];

/** Chess.com usernames in a game's headers. Empty unless the game was played there, so names never match strangers. */
export function chesscomPlayers(headers) {
  if (!/(^|\/\/|\.)chess\.com(\/|$)/i.test(headers.Site || '') && !/^https?:\/\/(www\.)?chess\.com\//i.test(headers.Link || '')) return {};
  return Object.fromEntries(['White', 'Black'].filter((side) => /^[\w-]{2,30}$/.test(headers[side] || '')).map((side) => [side, headers[side]]));
}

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

const seen = new Map();

/** Resolves to { ratings } or { error }. Never rejects. */
async function lookUp(name) {
  const key = name.toLowerCase();
  if (seen.has(key)) return seen.get(key);
  try {
    const response = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(key)}/stats`, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return { error: 'missing' };
    if (!response.ok) return { error: 'offline' };
    const found = { ratings: readStats(await response.json()) };
    seen.set(key, found);
    return found;
  } catch {
    return { error: 'offline' };
  }
}

/** Looks up both players, one after the other as Chess.com asks. Null when it isn't a Chess.com game. */
export async function fetchRatings(headers) {
  const players = chesscomPlayers(headers);
  if (!Object.keys(players).length) return null;
  const out = {};
  for (const [side, name] of Object.entries(players)) out[side] = await lookUp(name);
  return out;
}
