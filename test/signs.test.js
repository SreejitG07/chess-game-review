const test = require('node:test');
const assert = require('node:assert/strict');
const { createSigns, recordMove, setAway, summarize } = require('../signs.js');

test('counts turns where the player left for a while', () => {
  const s = createSigns();
  setAway(s, true, 0, 1000); setAway(s, false, 0, 5000); recordMove(s, 0, 6000); // gone 4 s
  setAway(s, true, 10000, 11000); setAway(s, false, 10000, 12000); recordMove(s, 10000, 13000); // gone 1 s
  setAway(s, true, null, 14000); setAway(s, false, null, 19000); recordMove(s, 20000, 21000); // gone on the other player's turn
  setAway(s, true, null, 22000); setAway(s, false, 25000, 29000); recordMove(s, 25000, 30000); // left before the turn, back 4 s in
  setAway(s, true, 40000, 40000); setAway(s, true, 40000, 43000); setAway(s, false, 40000, 43500); recordMove(s, 40000, 44000); // reported twice
  assert.deepEqual(summarize(s), { turns: 5, away: 3, even: false });
});

test('adds up short absences within one turn, but not across turns', () => {
  const s = createSigns();
  for (const at of [0, 3000]) { setAway(s, true, 0, at); setAway(s, false, 0, at + 2000); }
  recordMove(s, 0, 6000);
  setAway(s, true, 10000, 10000); setAway(s, false, 10000, 12000); recordMove(s, 10000, 13000);
  assert.equal(summarize(s).away, 1);
});

test('notices even thinking time only in long enough, slow enough games', () => {
  const even = (times) => { const s = createSigns(); times.forEach((t) => recordMove(s, 0, t)); return summarize(s).even; };
  const steady = Array.from({ length: 20 }, (_, i) => 6000 + (i % 3) * 700);
  assert.equal(even(steady), true);
  assert.equal(even(steady.slice(0, 15)), false);
  assert.equal(even(steady.map((t) => t / 4)), false);
  assert.equal(even(steady.map((t, i) => (i % 4 ? t : t * 5))), false);
});
