const test = require('node:test');
const assert = require('node:assert/strict');

test('the video library is complete and has no repeats', async () => {
  const { SECTIONS, allVideos } = await import('../public/video-list.js');
  const all = allVideos();
  assert.deepEqual(Object.keys(SECTIONS), ['openings', 'middlegames', 'endgames']);
  assert.equal(new Set(all.map(([id]) => id)).size, all.length);
  for (const [id, topic, channel, minutes] of all) {
    assert.match(id, /^[\w-]{11}$/);
    assert.ok(topic && channel && minutes > 0, id);
  }
});
