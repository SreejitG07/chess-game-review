const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../public/history.js');
/** Browser storage with room for `room` characters. */
function storage(room = Infinity) {
  const data = {};
  return {
    data, getItem: (k) => data[k] ?? null, removeItem: (k) => { delete data[k]; },
    setItem: (k, v) => { if (v.length > room) throw new Error('full'); data[k] = v; },
  };
}
const game = (id, outcome = 'Won') => ({ id, outcome, pgn: '1. e4 *' });

test('computer and friend games are kept apart, newest first, each once', async () => {
  const { clearGames, keepGame, pastGames, tally } = await load();
  const area = storage();
  keepGame('computer', game('a'), area);
  keepGame('computer', game('b', 'Lost'), area);
  keepGame('computer', game('b', 'Lost'), area);
  keepGame('friend', game('c', 'Draw'), area);
  assert.deepEqual(pastGames('computer', area).map((g) => g.id), ['b', 'a']);
  assert.deepEqual(pastGames('friend', area).map((g) => g.id), ['c']);
  assert.equal(tally(pastGames('computer', area)), '2 games: 1 won, 0 drawn, 1 lost');
  clearGames('computer', area);
  assert.equal(pastGames('computer', area).length, 0);
  assert.equal(pastGames('friend', area).length, 1);
});

test('drops the oldest games past the limit or when storage is full, and survives damaged data', async () => {
  const { KEEP, keepGame, pastGames } = await load();
  const area = storage();
  for (let i = 0; i < KEEP + 5; i++) keepGame('friend', game(String(i)), area);
  assert.equal(pastGames('friend', area).length, KEEP);
  assert.equal(pastGames('friend', area)[0].id, String(KEEP + 4));
  const small = storage(100);
  for (const id of ['a', 'b', 'c', 'd']) keepGame('friend', game(id), small);
  assert.equal(pastGames('friend', small)[0].id, 'd');
  assert.ok(pastGames('friend', small).length < 4);
  area.data['history-friend'] = '{broken';
  assert.deepEqual(pastGames('friend', area), []);
});

test('describes a game from the side you played', async () => {
  const { describePast } = await load();
  const state = { you: 'b', result: '0-1', reason: 'Checkmate', players: { w: { name: 'Ann' }, b: { name: 'Me' } }, moves: [1, 2, 3], opening: null };
  const past = describePast({ id: 'x', state, pgn: '', ended: 5 });
  assert.equal(past.outcome, 'Won');
  assert.equal(past.opponent, 'Ann');
  assert.equal(past.moves, 2);
  assert.equal(describePast({ id: 'x', state: { ...state, result: '1-0' }, pgn: '' }).outcome, 'Lost');
  assert.equal(describePast({ id: 'x', state: { ...state, result: '1/2-1/2' }, pgn: '' }).outcome, 'Draw');
});
