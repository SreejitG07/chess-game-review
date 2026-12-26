const test = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../public/ratings.js');

test('finds usernames only in Chess.com games', async () => {
  const { chesscomPlayers } = await load();
  const names = { White: 'some_player', Black: 'other-1' };
  assert.deepEqual(chesscomPlayers({ ...names, Site: 'Chess.com' }), names);
  assert.deepEqual(chesscomPlayers({ ...names, Link: 'https://www.chess.com/game/live/1' }), names);
  assert.deepEqual(chesscomPlayers({ ...names, Site: 'https://lichess.org/abc' }), {});
  assert.deepEqual(chesscomPlayers({ ...names, Site: 'https://notchess.com/abc' }), {});
  assert.deepEqual(chesscomPlayers({ White: '../../x', Black: 'Paul Morphy', Site: 'Chess.com' }), {});
});

test('sorts time controls the way Chess.com does', async () => {
  const { timeClass } = await load();
  const cases = { 60: 'bullet', '120+1': 'bullet', 180: 'blitz', '180+2': 'blitz', 300: 'blitz', 600: 'rapid', '900+10': 'rapid', '1/86400': 'daily', '-': null };
  for (const [control, expected] of Object.entries(cases)) assert.equal(timeClass(control), expected, control);
  assert.equal(timeClass(undefined), null);
});

test('reads ratings and copes with missing or failed ones', async (t) => {
  const { readStats, fetchRatings } = await load();
  assert.deepEqual(readStats({ chess_rapid: { last: { rating: 1500 }, best: { rating: 1600 } }, chess_blitz: { last: { rating: 900 } }, fide: 0 }),
    { rapid: { now: 1500, best: 1600 }, blitz: { now: 900, best: null } });
  assert.deepEqual(readStats({}), {});
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    if (url.includes('gone')) return { status: 404, ok: false };
    throw new Error('no network');
  });
  assert.equal(await fetchRatings({ White: 'a1', Black: 'b1', Site: 'elsewhere' }), null);
  assert.equal(urls.length, 0);
  assert.deepEqual(await fetchRatings({ White: 'Gone', Black: 'b1', Site: 'Chess.com' }), { White: { error: 'missing' }, Black: { error: 'offline' } });
  assert.deepEqual(urls, ['https://api.chess.com/pub/player/gone/stats', 'https://api.chess.com/pub/player/b1/stats']);
});
