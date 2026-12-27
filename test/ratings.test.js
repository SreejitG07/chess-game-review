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

test('finds recent rated games of the same kind, without the one under review', async (t) => {
  const { recentGames } = await load();
  const pgn = Array.from({ length: 25 }, (_, i) => `${i + 1}. a3 a6`).join(' ');
  const g = (n, extra = {}) => ({ url: `u${n}`, end_time: n, rated: true, rules: 'chess', time_class: 'blitz', pgn: `${n}|${pgn}`, ...extra });
  const base = 'https://api.chess.com/pub/player/abc/games';
  const months = {
    [`${base}/2026/11`]: [g(1), g(2)],
    [`${base}/2026/12`]: [g(3), g(4), g(5, { rated: false }), g(6, { rules: 'chess960' }), g(7, { time_class: 'rapid' }), g(8, { pgn: '1. e4' })],
  };
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    if (url.includes('/nobody/')) return { status: 404, ok: false };
    if (url.includes('/down/')) return { status: 500, ok: false };
    return { status: 200, ok: true, json: async () => (url.endsWith('archives') ? { archives: ['https://elsewhere.example/x', ...Object.keys(months)] } : { games: months[url] }) };
  });
  const ids = (list) => list.map((p) => p.split('|')[0]);
  assert.deepEqual(ids(await recentGames('ABC', { kind: 'blitz', skip: 'u3', count: 10 })), ['4', '2', '1']);
  assert.ok(urls.every((u) => u.startsWith('https://api.chess.com/')));
  assert.deepEqual(ids(await recentGames('abc', { kind: 'blitz', count: 1 })), ['4']);
  assert.deepEqual(await recentGames('nobody', { kind: 'blitz', count: 5 }), []);
  await assert.rejects(recentGames('down', { kind: 'blitz', count: 5 }));
});

test('only takes profile pictures from Chess.com\'s image server', async () => {
  const { pictureUrl } = await load();
  const good = 'https://images.chesscomfiles.com/uploads/v1/user/1.png';
  assert.equal(pictureUrl({ avatar: good }), good);
  for (const avatar of [undefined, 'http://images.chesscomfiles.com/a.png', 'https://images.chesscomfiles.com.example/a.png', 'javascript:alert(1)']) assert.equal(pictureUrl({ avatar }), null);
  assert.equal(pictureUrl(null), null);
});

test('leaves out the reviewed daily game even though its PGN uses another ID', async () => {
  const { pickGames } = await load();
  const link = 'https://www.chess.com/game/daily/254dc436-fc7a-11f1-b6c9-58159601000b';
  const moves = Array.from({ length: 25 }, (_, i) => `${i + 1}. a3 a6`).join(' ');
  const g = { url: 'https://www.chess.com/game/daily/1096486884', uuid: '254dc436-fc7a-11f1-b6c9-58159601000b', end_time: 1, rated: true, rules: 'chess', time_class: 'daily', pgn: moves };
  assert.equal(pickGames([g], 'daily', link).length, 0);
  assert.equal(pickGames([g], 'daily', undefined).length, 1);
});
