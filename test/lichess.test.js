const test = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../public/lichess.js');

const raw = (id, extra = {}) => ({
  id, rated: true, variant: 'standard', speed: 'blitz', createdAt: 2000000, lastMoveAt: 3000000, winner: 'black',
  players: { white: { user: { name: 'Ann' }, rating: 1500 }, black: { user: { name: 'Bob' }, rating: 1600 } },
  pgn: `[Site "https://lichess.org/${id}"]\n\n${Array.from({ length: 20 }, (_, i) => `${i + 1}. Nf3 Nf6`).join(' ')} 0-1`, ...extra,
});
function answer(t, reply) {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(new URL(url));
    const r = reply(new URL(url));
    return typeof r === 'number' ? { status: r, ok: false } : { status: 200, ok: true, text: async () => r };
  });
  return urls;
}

test('reads Lichess game links, with their side and move', async () => {
  const { readLichessLink } = await load();
  const plain = { id: 'q7ZvsdUF', side: null, ply: 0 };
  for (const link of ['https://lichess.org/q7ZvsdUF', 'lichess.org/q7ZvsdUF', ' https://www.lichess.org/q7ZvsdUFabcd ', 'https://lichess.org/game/export/q7ZvsdUF', 'https://lichess.org/game/q7ZvsdUF']) {
    assert.deepEqual(readLichessLink(link), plain, link);
  }
  assert.deepEqual(readLichessLink('https://lichess.org/q7ZvsdUF/black#23'), { id: 'q7ZvsdUF', side: 'b', ply: 23 });
  for (const link of ['', 'thibault', 'https://lichess.org', 'https://lichess.org/training', 'https://lichess.org/analysis', 'https://lichess.org/@/thibault', 'https://lichess.org/study/abcdefgh',
    'https://notlichess.org/q7ZvsdUF', 'https://lichess.org.example/q7ZvsdUF', 'https://www.chess.com/game/live/123456789']) assert.equal(readLichessLink(link), null, link);
});

test('refuses games still being played, variants, and games without moves', async () => {
  const { lichessProblem } = await load();
  const pgn = (result, variant, moves = '1. e4 e5') => `[Result "${result}"]\n[Variant "${variant}"]\n\n${moves} ${result}`;
  assert.equal(lichessProblem(pgn('1-0', 'Standard')), null);
  assert.equal(lichessProblem(pgn('1-0', 'From Position')), null);
  assert.match(lichessProblem(pgn('*', 'Standard')), /still being played/);
  assert.match(lichessProblem(pgn('1-0', 'Atomic')), /variant/);
  assert.match(lichessProblem(pgn('1-0', 'Standard', '')), /no moves/);
});

test('lists a player\'s games in pages, in the form the review uses', async (t) => {
  const { lichessPages } = await load();
  const { describeGame, latestGame, reviewable } = await import('../public/finder.js');
  const urls = answer(t, (url) => (url.searchParams.has('until') ? [raw('zzzzzzzz')] : Array.from({ length: 20 }, (_, i) => raw(`aaaaaa${10 + i}`, { createdAt: 9000 - i }))).map((g) => JSON.stringify(g)).join('\n'));
  const pages = [];
  for await (const games of lichessPages('Bob')) pages.push(games);
  assert.deepEqual(pages.map((p) => p.length), [20, 1]);
  assert.equal(urls[1].searchParams.get('until'), '8980');
  assert.ok(pages[0].every(reviewable));
  assert.deepEqual(describeGame(pages[0][0], 'bob'), { pgn: pages[0][0].pgn, side: 'b', opponent: 'Ann', rating: 1500, kind: 'blitz', result: 'Won', ended: new Date(3000000) });
  assert.equal((await latestGame('Bob', undefined, lichessPages)).opponent, 'Ann');
});

test('says when a player is missing or Lichess is busy', async (t) => {
  const { lichessGame, lichessPages } = await load();
  answer(t, (url) => (url.pathname === '/api/user/hidden' ? '{"username":"hidden"}' : url.pathname.includes('busy') ? 429 : 404));
  await assert.rejects(lichessPages('nobody').next(), { missing: true });
  await assert.rejects(lichessPages('hidden').next(), { refused: true });
  await assert.rejects(lichessPages('busy').next(), { busy: true });
  assert.equal(await lichessGame('zzzzzzzz'), null);
});

test('looks up ratings and recent games where the game was played', async (t) => {
  const { fetchRatings, gameKind, playedOn, recentFrom } = await import('../public/ratings.js');
  const headers = { Site: 'https://lichess.org/q7ZvsdUF', White: 'Ann', Black: 'Anonymous', TimeControl: '480+0' };
  assert.deepEqual(playedOn(headers), { site: 'lichess', label: 'Lichess', players: { White: 'Ann' } });
  assert.equal(gameKind(headers), 'rapid');
  assert.equal(gameKind({ TimeControl: '480+0' }), 'blitz'); // Chess.com counts this as blitz
  assert.equal(playedOn({ Site: 'Paris', White: 'Ann' }), null);
  answer(t, (url) => (url.pathname.startsWith('/api/user/') ? JSON.stringify({ perfs: { blitz: { games: 5, rating: 1500 }, rapid: { games: 0, rating: 1500 } } })
    : [raw('q7ZvsdUF'), raw('bbbbbbbb'), raw('cccccccc', { pgn: '1. e4 e5' })].map((g) => JSON.stringify(g)).join('\n')));
  assert.deepEqual(await fetchRatings(headers), { White: { ratings: { blitz: { now: 1500, best: null } }, picture: null } });
  assert.deepEqual(await recentFrom('lichess', 'Ann', { kind: 'blitz', skip: headers.Site, count: 10 }), [raw('bbbbbbbb').pgn]);
});

test('looks for a username on both sites', async (t) => {
  const { lichessName } = await load();
  const { chesscomName, findPlayer } = await import('../public/finder.js');
  const sites = { chesscom: chesscomName, lichess: lichessName };
  t.mock.method(globalThis, 'fetch', async (url) => {
    const lichess = url.startsWith('https://lichess.org');
    const name = url.split('/').pop();
    if (name === 'down' && lichess) throw new TypeError('offline');
    if (name === 'nobody' || name === 'down' || (name === 'onlyc' && lichess)) return { status: 404, ok: false };
    const body = lichess ? { username: name.toUpperCase(), disabled: name === 'closed' } : { username: name, url: `https://www.chess.com/member/${name.toUpperCase()}` };
    return { status: 200, ok: true, text: async () => JSON.stringify(body), json: async () => body };
  });
  const both = [{ site: 'chesscom', name: 'ANN' }, { site: 'lichess', name: 'ANN' }];
  assert.deepEqual(await findPlayer('ann', sites), { found: both, failed: [] });
  assert.deepEqual(await findPlayer('onlyc', sites), { found: [{ site: 'chesscom', name: 'ONLYC' }], failed: [] });
  assert.deepEqual((await findPlayer('closed', sites)).found.map((p) => p.site), ['chesscom']);
  assert.deepEqual(await findPlayer('nobody', sites), { found: [], failed: [] });
  assert.deepEqual(await findPlayer('down', sites), { found: [], failed: ['lichess'] });
});
