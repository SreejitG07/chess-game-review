const test = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../public/finder.js');

const UUID = '254dc436-fc7a-11f1-b6c9-58159601000b';
const api = 'https://api.chess.com/pub/player';
const game = (n, extra = {}) => ({
  url: `https://www.chess.com/game/live/${n}`, uuid: `uuid-${n}`, end_time: n, rules: 'chess', time_class: 'blitz',
  white: { username: 'Ann', rating: 900, result: 'win' }, black: { username: 'Bob', rating: 950, result: 'resigned' },
  pgn: `[Event "x"]\n[Link "https://www.chess.com/game/live/${n}"]\n\n1. e4 e5 1-0`, ...extra,
});

/** Stands in for Chess.com: { player: [[oldest month's games], ..., [newest]] }. */
function chesscom(t, players) {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    const [, name, month] = url.match(/player\/([^/]+)\/games\/(.+)$/);
    if (name === 'down') return { status: 500, ok: false };
    if (!players[name]) return { status: 404, ok: false };
    const body = month === 'archives' ? { archives: players[name].map((_, i) => `${api}/${name}/games/2026/${i}`) } : { games: players[name][month.split('/')[1]] };
    return { status: 200, ok: true, json: async () => body };
  });
  return urls;
}

test('reads the kinds of game link Chess.com uses', async () => {
  const { readLink } = await load();
  const live = { id: '123456789', kind: 'live', name: null };
  for (const link of ['https://www.chess.com/game/live/123456789', 'chess.com/game/live/123456789?move=4', ' https://www.chess.com/live/game/123456789 ',
    'https://www.chess.com/analysis/game/live/123456789/review', 'https://www.chess.com/analysis/game/live/123456789?tab=review']) assert.deepEqual(readLink(link), live, link);
  assert.deepEqual(readLink('https://www.chess.com/game/123456789'), { ...live, kind: null });
  assert.deepEqual(readLink('https://www.chess.com/game/daily/55555?username=ann'), { id: '55555', kind: 'daily', name: 'ann' });
  assert.deepEqual(readLink(`https://www.chess.com/game/daily/${UUID.toUpperCase()}`), { id: UUID, kind: 'daily', name: null });
  for (const link of ['', 'ann', 'https://lichess.org/game/live/123456789', 'https://notchess.com/game/live/123456789', 'https://chess.com.example/game/live/123456789',
    'https://www.chess.com/member/ann', 'https://www.chess.com/news/123456789', 'javascript:alert(1)', 'https://']) assert.equal(readLink(link), null, link);
});

test('finds a linked game, newest months first, and stops there', async (t) => {
  const { findGame, readLink } = await load();
  const urls = chesscom(t, { ann: [[game(10001)], [game(10002)], [game(10003)]], bob: [[game(10009)], [game(10004)]] });
  const seen = [];
  const { game: found, name } = await findGame(readLink('chess.com/game/live/10002'), ['Ann', 'bob'], { onProgress: (n) => seen.push(n) });
  assert.equal(found.end_time, 10002);
  assert.equal(name, 'Ann');
  assert.deepEqual(seen, [1, 2]);
  assert.deepEqual(urls.map((u) => u.slice(api.length)), ['/ann/games/archives', '/ann/games/2026/2', '/bob/games/archives', '/bob/games/2026/1', '/ann/games/2026/1']);
});

test('tells live and daily games with the same number apart, and knows both IDs of a daily game', async (t) => {
  const { findGame, readLink } = await load();
  const daily = game(10001, { time_class: 'daily', url: 'https://www.chess.com/game/daily/10001', uuid: UUID, end_time: 1 });
  chesscom(t, { ann: [[game(10001), daily]] });
  const find = async (link) => (await findGame(readLink(link), ['ann'])).game?.time_class;
  assert.equal(await find('chess.com/game/daily/10001'), 'daily');
  assert.equal(await find('chess.com/game/live/10001'), 'blitz');
  assert.equal(await find(`chess.com/game/daily/${UUID}`), 'daily');
});

test('reports games and players that are not there, and connection problems', async (t) => {
  const { findGame, latestGame } = await load();
  chesscom(t, { ann: [[game(10001)]], empty: [] });
  assert.deepEqual(await findGame({ id: '99999' }, ['ann', 'nobody', 'empty']), { game: null, missing: ['nobody'] });
  assert.equal((await findGame({ id: '10001' }, ['nobody', 'ann'])).name, 'ann');
  await assert.rejects(findGame({ id: '1' }, ['down']), (e) => !e.missing);
  await assert.rejects(latestGame('nobody'), (e) => e.missing);
  assert.equal(await latestGame('empty'), null);
});

test('picks the latest game that can be reviewed, seen from the player\'s side', async (t) => {
  const { latestGame } = await load();
  const unplayed = game(10009, { pgn: '[Event "1. x"]\n\n1-0' });
  chesscom(t, { bob: [[game(10001), game(10003)], [game(10008, { rules: 'chess960' }), unplayed, game(10010, { pgn: undefined })]] });
  const g = await latestGame('BOB');
  assert.deepEqual([g.ended.getTime(), g.side, g.opponent, g.rating, g.result], [10003000, 'b', 'Ann', 900, 'Lost']);
});

test('describes wins, losses and draws', async () => {
  const { describeGame } = await load();
  assert.equal(describeGame(game(1), 'ann').result, 'Won');
  const drawn = game(1, { white: { username: 'Ann', result: 'agreed' }, black: { username: 'Bob', result: 'agreed' } });
  assert.equal(describeGame(drawn, 'Ann').result, 'Draw');
});
