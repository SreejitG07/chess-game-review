const test = require('node:test');
const assert = require('node:assert/strict');

test('prefers downloaded voices, then the most natural built-in ones', async (t) => {
  const v = (name, voiceURI = name, localService = true, lang = 'en-US') => ({ name, voiceURI, localService, lang });
  let list = [];
  globalThis.window = { speechSynthesis: { getVoices: () => [...list] } };
  t.after(() => { delete globalThis.window; });
  const { voices } = await import('../public/voice.js');
  const names = () => voices().map((x) => x.name);
  list = [v('Samantha'), v('Nicky'), v('Zarvox'), v('Evan (Enhanced)'), v('Allison (Enhanced)'), v('Online', 'Online', false)];
  assert.deepEqual(names(), ['Allison (Enhanced)', 'Evan (Enhanced)', 'Nicky', 'Samantha']);
  // Some browsers name the quality only in the voice's address.
  list = [v('Nicky'), v('Evan', 'com.apple.voice.premium.en-US.Evan'), v('Allison', 'com.apple.voice.enhanced.en-US.Allison')];
  assert.deepEqual(names(), ['Evan', 'Allison', 'Nicky']);
});
