const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('../server.js');

let base;
let server;
test.before(async () => {
  server = await start({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.closeAllConnections(); server.close(); });

async function call(path, body) {
  const r = await fetch(`${base}/api/games${path}`, body && { method: 'POST', body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
}
async function newGame(options = {}) {
  const w = await call('', { name: 'Ann', color: 'w', minutes: 5, increment: 2, ...options });
  const b = await call(`/${w.id}/join`, { name: 'Bob' });
  const tokens = [w.token, b.token];
  let ply = 0;
  return {
    id: w.id, w: w.token, b: b.token,
    state: () => call(`/${w.id}`),
    act: (action, token, body) => call(`/${w.id}/${action}`, { token, ...body }),
    async play(...ucis) {
      for (const uci of ucis) {
        const r = await call(`/${w.id}/move`, { token: tokens[ply % 2], uci, ply });
        assert.equal(r.status, 200, `${uci}: ${r.error}`);
        ply++;
      }
    },
  };
}

test('plays to checkmate and never reveals seat tokens', async () => {
  const g = await newGame();
  await g.play('f2f3', 'e7e5', 'g2g4', 'd8h4');
  const s = await g.state();
  assert.equal(s.result, '0-1');
  assert.equal(s.reason, 'Checkmate');
  assert.ok(!JSON.stringify(s).includes(g.w) && !JSON.stringify(s).includes(g.b));
});

test('refuses illegal, out of turn, stale and outsider moves', async () => {
  const g = await newGame();
  const move = (token, uci, ply = 0) => g.act('move', token, { uci, ply });
  assert.equal((await move(g.w, 'e2e5')).status, 400);
  assert.equal((await move(g.w, 'nonsense')).status, 400);
  assert.equal((await move(g.b, 'e7e5')).status, 409);
  assert.equal((await move(g.w, 'e2e4', 3)).status, 409);
  assert.equal((await move('guess', 'e2e4')).status, 403);
  assert.equal((await move(undefined, 'e2e4')).status, 403);
  assert.equal((await call(`/${g.id}/join`, { name: 'Eve' })).status, 409);
  assert.equal((await g.act('constructor', g.w)).status, 404);
  assert.equal((await call('/missing')).status, 404);
  assert.equal((await call('', { minutes: -1, increment: 0 })).status, 400);
  assert.equal((await call('', { name: 'x'.repeat(50000) })).status, 413);
  assert.equal((await g.state()).moves.length, 0);
});

test('clock starts after both first moves, adds the increment and flags', async () => {
  const g = await newGame({ minutes: 0.005, increment: 0 }); // 300 ms
  await new Promise((r) => setTimeout(r, 350));
  await g.play('e2e4', 'e7e5');
  assert.equal((await g.state()).status, 'playing');
  await new Promise((r) => setTimeout(r, 400));
  const s = await g.state();
  assert.equal(s.result, '0-1');
  assert.equal(s.reason, 'White ran out of time');

  const inc = await newGame({ minutes: 1, increment: 5 });
  await inc.play('e2e4', 'e7e5', 'g1f3');
  const { clocks } = await inc.state();
  assert.ok(clocks.w > 64000 && clocks.w <= 65000, String(clocks.w));
});

test('draws by agreement and repetition; moving declines an offer', async () => {
  const g = await newGame();
  await g.play('e2e4');
  await g.act('draw', g.w, {});
  await g.play('e7e5');
  assert.equal((await g.state()).drawOffer, null);
  await g.act('draw', g.b, {});
  await g.act('draw', g.w, {});
  assert.equal((await g.state()).reason, 'Draw agreed');

  const r = await newGame();
  await r.play('g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8');
  assert.match((await r.state()).reason, /three times/);
});

test('resigns, then swaps colors for a rematch', async () => {
  const g = await newGame({ minutes: 0 });
  await g.act('resign', g.w);
  assert.equal((await g.state()).result, '0-1');
  await g.act('rematch', g.w);
  await g.act('rematch', g.b);
  const s = await g.state();
  assert.equal(s.status, 'playing');
  assert.equal(s.players.w.name, 'Bob');
  assert.equal(s.moves.length, 0);
});

test('streams updates to a player only', async () => {
  const g = await newGame();
  assert.equal((await fetch(`${base}/api/games/${g.id}/events?token=nope`)).status, 403);
  const stream = await fetch(`${base}/api/games/${g.id}/events?token=${g.b}`);
  const reader = stream.body.getReader();
  const read = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value).replace(/^data: /, ''));
  const first = await read();
  assert.equal(first.you, 'b');
  assert.equal(first.players.b.online, true);
  await g.play('e2e4');
  assert.equal((await read()).moves[0].san, 'e4');
  await reader.cancel();
});

test('serves only files inside the public folder', async () => {
  assert.equal((await fetch(`${base}/play.html`)).status, 200);
  assert.notEqual((await fetch(`${base}/..%2fserver.js`)).status, 200);
});

test('limits each visitor separately and ignores forged addresses', async () => {
  const limited = await start({
    port: 0, host: '127.0.0.1', ipHeader: 'CF-Connecting-IP', limits: { newGames: 2, requests: 6 },
  });
  const make = (headers) => fetch(`http://127.0.0.1:${limited.address().port}/api/games`, {
    method: 'POST', headers, body: JSON.stringify({ minutes: 5, increment: 0 }),
  }).then((r) => r.status);
  const ann = { 'CF-Connecting-IP': '2001:db8:1:2::1' };
  assert.deepEqual([await make(ann), await make(ann), await make(ann)], [200, 200, 429]);
  // Another address in the same IPv6 network is the same visitor, whatever X-Forwarded-For says.
  assert.equal(await make({ 'CF-Connecting-IP': '2001:db8:1:2:ffff::9', 'X-Forwarded-For': '9.9.9.9' }), 429);
  assert.equal(await make({ 'CF-Connecting-IP': '203.0.113.7' }), 200);
  limited.closeAllConnections();
  limited.close();
});

test('sends security headers, compresses files and answers repeat visits cheaply', async () => {
  const first = await fetch(`${base}/vendor/openings.json`, { headers: { 'Accept-Encoding': 'br' } });
  assert.equal(first.headers.get('content-encoding'), 'br');
  assert.ok(Number(first.headers.get('content-length')) < 200000);
  assert.ok(Object.keys(await first.json()).length > 7000);
  assert.match(first.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(first.headers.get('content-security-policy'), /connect-src 'self' https:\/\/api\.chess\.com https:\/\/lichess\.org;/);
  const again = await fetch(`${base}/vendor/openings.json`, { headers: { 'If-None-Match': first.headers.get('etag') } });
  assert.equal(again.status, 304);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 405);
  assert.deepEqual((await (await fetch(`${base}/api/info`)).json()).addresses, []);
});

test('keeps at most four open pages per seat', async () => {
  const g = await newGame();
  const streams = [];
  for (let i = 0; i < 5; i++) streams.push(await fetch(`${base}/api/games/${g.id}/events?token=${g.w}`));
  const reader = streams[0].body.getReader();
  let done = false;
  while (!done) ({ done } = await reader.read());
  assert.ok(done);
  await g.play('e2e4'); // updates must not reach the page that was closed
  await Promise.all(streams.slice(1).map((s) => s.body.cancel()));
});

test('shows who left the page live, and the fair play signs only once the game is over', async () => {
  const g = await newGame({ minutes: 0 });
  await g.play('e2e4', 'e7e5');
  assert.equal((await g.act('away', 'guess', { away: true })).status, 403);
  assert.equal((await g.act('away', g.w, { away: true })).status, 200);
  let s = await g.state();
  assert.deepEqual([s.players.w.away, s.players.b.away, s.signs], [true, false, null]);
  await g.act('away', g.w, { away: false });
  assert.equal((await g.state()).players.w.away, false);
  await g.play('g1f3');
  await g.act('resign', g.b);
  s = await g.state();
  assert.deepEqual(s.signs, { w: { turns: 1, away: 0, even: false }, b: { turns: 0, away: 0, even: false } });
  assert.equal((await g.act('away', g.w, { away: true })).status, 200);
  assert.equal((await g.state()).players.w.away, false);
});
