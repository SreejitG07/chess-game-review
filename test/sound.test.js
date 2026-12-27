const test = require('node:test');
const assert = require('node:assert/strict');

test('picks the sound from the move between two positions', async () => {
  globalThis.document ??= {};
  const { kindOf } = await import('../public/sound.js');
  const { Chess } = await import('../public/vendor/chess.js');
  const after = (fen, san) => { const c = new Chess(fen); c.move(san); return [fen, c.fen()]; };
  const start = new Chess().fen();
  assert.equal(kindOf(...after(start, 'e4')), 'move');
  assert.equal(kindOf(...after('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'exd5')), 'capture');
  assert.equal(kindOf(...after('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'O-O')), 'castle');
  assert.equal(kindOf(...after('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'Ra8+')), 'check');
  assert.equal(kindOf(...after('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a8=Q')), 'promote');
  assert.equal(kindOf(...after('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'Ra8#')), 'end');
  assert.equal(kindOf(...after(start, 'e4').reverse()), null); // going back is silent
  assert.equal(kindOf(start, '4k3/8/8/8/8/8/8/R3K3 w - - 0 1'), null);
});
