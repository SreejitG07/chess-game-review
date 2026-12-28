// Finished games, kept in this browser: one list for games against the computer and one for games with friends.

export const KEEP = 100; // games per list, newest first
const LISTS = { computer: 'history-computer', friend: 'history-friend' };

export function pastGames(kind, area = localStorage) {
  try {
    const games = JSON.parse(area.getItem(LISTS[kind]) || '[]');
    return Array.isArray(games) ? games.filter((g) => g && typeof g.id === 'string' && typeof g.pgn === 'string') : [];
  } catch { return []; }
}

/** Adds a finished game unless it is there already, as after a reload. Drops the oldest games when space runs out. */
export function keepGame(kind, game, area = localStorage) {
  const games = pastGames(kind, area);
  if (games.some((g) => g.id === game.id)) return;
  games.unshift(game);
  games.length = Math.min(games.length, KEEP);
  while (games.length) {
    try { area.setItem(LISTS[kind], JSON.stringify(games)); return; } catch { games.pop(); }
  }
}

export function clearGames(kind, area = localStorage) {
  try { area.removeItem(LISTS[kind]); } catch { /* private mode */ }
}

/** What a list says about a finished game, as `state` describes it to one player. */
export function describePast({ id, state, pgn, ended }) {
  const { you, result, reason, players, moves, opening } = state;
  const outcome = result === '1/2-1/2' ? 'Draw' : (result === '1-0') === (you === 'w') ? 'Won' : 'Lost';
  return { id, side: you, opponent: players[you === 'w' ? 'b' : 'w'].name, outcome, reason, moves: Math.ceil(moves.length / 2), opening: opening || null, ended, pgn };
}

/** "12 games: 7 won, 1 drawn, 4 lost" */
export function tally(games) {
  const count = (o) => games.filter((g) => g.outcome === o).length;
  return `${games.length} ${games.length === 1 ? 'game' : 'games'}: ${count('Won')} won, ${count('Draw')} drawn, ${count('Lost')} lost`;
}
