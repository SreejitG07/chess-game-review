// Games and ratings from Lichess's public data. A link is enough to find a game there, so no username is needed.
// Finished games only: looking at the engine's moves while a game is on would be cheating.
const SITE = 'https://lichess.org';
const PAGE = 20;
const KINDS = { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', correspondence: 'daily' };
const PAGES = ['analysis', 'practice', 'training', 'streamer', 'variants', 'timeline', 'settings']; // eight letters, like a game's ID

/** { id, side, ply } from a Lichess game link, or null. Links can end in /black, and in #23 for a move. */
export function readLichessLink(text) {
  let url;
  try { url = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || !/^(www\.)?lichess\.org$/i.test(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'game') parts.splice(0, parts[1] === 'export' ? 2 : 1);
  else if (parts[0] === 'embed') parts.splice(0, parts[1] === 'game' ? 2 : 1);
  // A player's own link has four more characters after the game's ID.
  if (!/^[a-z0-9]{8}([a-z0-9]{4})?$/i.test(parts[0] || '') || PAGES.includes(parts[0])) return null;
  return { id: parts[0].slice(0, 8), side: ['white', 'black'].includes(parts[1]) ? parts[1][0] : null, ply: Number(/^#(\d{1,3})$/.exec(url.hash)?.[1]) || 0 };
}

/** Asks Lichess for something. Resolves to null if it doesn't exist, and throws if Lichess can't be reached or is busy. */
async function ask(path, accept, signal) {
  const limit = AbortSignal.timeout(20000);
  const response = await fetch(`${SITE}${path}`, {
    headers: { Accept: accept }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: signal ? AbortSignal.any([signal, limit]) : limit,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw Object.assign(new Error(`Lichess answered ${response.status}`), { busy: response.status === 429 });
  return response.text();
}

/** The PGN of one game, or null if there is no such game. */
export const lichessGame = (id, signal) => ask(`/game/export/${id}?clocks=true&evals=false&literate=false`, 'application/x-chess-pgn', signal);

/** Why a game's PGN can't be reviewed, or null if it can. */
export function lichessProblem(pgn) {
  const tag = (name) => pgn.match(new RegExp(`^\\[${name} "([^"]*)"`, 'm'))?.[1];
  if (tag('Result') === '*') return 'That game is still being played. Open it again when it has finished.';
  if (!['Standard', 'From Position', undefined].includes(tag('Variant')) || !/(^|\s)1\.\s*\S/.test(pgn.replace(/^\[.*$/gm, ''))) {
    return 'That game can\'t be reviewed. It is a chess variant, or has no moves.';
  }
  return null;
}

/** A Lichess game in the form Chess.com uses, so both kinds of list work the same way. */
function toGame(g) {
  const player = (side) => {
    const p = g.players[side] || {};
    return {
      username: p.user?.name || (p.aiLevel ? `Lichess computer ${p.aiLevel}` : 'Anonymous'), rating: p.rating ?? '?',
      result: g.winner === side ? 'win' : g.winner ? 'lost' : 'draw',
    };
  };
  return {
    url: `${SITE}/${g.id}`, rules: ['standard', 'fromPosition'].includes(g.variant) ? 'chess' : g.variant, rated: g.rated, time_class: KINDS[g.speed],
    end_time: g.lastMoveAt / 1000, white: player('white'), black: player('black'), pgn: g.pgn || '',
  };
}

async function list(name, filters, signal) {
  const query = new URLSearchParams({ pgnInJson: 'true', clocks: 'true', ...filters });
  const text = await ask(`/api/games/user/${encodeURIComponent(name)}?${query}`, 'application/x-ndjson', signal);
  if (text === null) {
    // Lichess also answers "not found" when it won't share a list, so check whether the player exists before saying they don't.
    const exists = await lichessName(name, signal);
    throw exists ? Object.assign(new Error('Lichess did not share the games'), { refused: true }) : Object.assign(new Error('No such player'), { missing: true });
  }
  return text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

/** A player's finished games, a page at a time, newest first. Throws an error with `missing` if there is no such player. */
export async function* lichessPages(name, signal) {
  let until = null;
  for (;;) {
    const games = await list(name, { max: PAGE, ...(until && { until }) }, signal);
    yield games.map(toGame);
    if (games.length < PAGE) return;
    until = games.at(-1).createdAt - 1;
  }
}

/** PGNs of up to `count` recent rated games of one kind, leaving out the game being reviewed. */
export async function lichessRecent(name, { kind, skip, count, signal }) {
  const perfType = kind === 'daily' ? 'correspondence' : kind || 'bullet,blitz,rapid,classical';
  const games = await list(name, { max: count * 2, rated: 'true', perfType }, signal);
  const id = readLichessLink(skip || '')?.id;
  return games.filter((g) => g.id !== id && g.variant === 'standard' && (g.pgn?.match(/\d+\.\s/g) || []).length >= 20).slice(0, count).map((g) => g.pgn);
}

/** Lichess usernames in a game's headers. Empty unless the game was played there. */
export function lichessPlayers(headers) {
  if (!readLichessLink(headers.Site || '')) return {};
  return Object.fromEntries(['White', 'Black'].filter((side) => /^[\w-]{2,30}$/.test(headers[side] || '') && headers[side] !== 'Anonymous').map((side) => [side, headers[side]]));
}

/** Which rating a time control counts towards, as Lichess sorts them. */
export function lichessClass(control = '') {
  if (control === '-') return 'daily';
  const [, base, extra = 0] = control.match(/^(\d+)(?:\+(\d+))?$/) || [];
  if (!base) return null;
  const seconds = Number(base) + 40 * Number(extra);
  return seconds < 180 ? 'bullet' : seconds < 480 ? 'blitz' : seconds < 1500 ? 'rapid' : 'classical';
}

/** A player's name as Lichess writes it, or null if there is no such player or the account is closed. */
export async function lichessName(name, signal) {
  const text = await ask(`/api/user/${encodeURIComponent(name)}`, 'application/json', signal);
  const found = text && JSON.parse(text);
  return found && !found.disabled ? found.username : null;
}

/** { rapid: { now, best }, ... } for a player, or null if there is no such player. Lichess has no pictures. */
export async function lichessRatings(name) {
  const text = await ask(`/api/user/${encodeURIComponent(name)}`, 'application/json');
  if (!text) return null;
  const { perfs = {} } = JSON.parse(text);
  return Object.fromEntries(['rapid', 'blitz', 'bullet', 'classical', 'correspondence'].filter((k) => perfs[k]?.games)
    .map((k) => [KINDS[k], { now: perfs[k].rating, best: null }]));
}
