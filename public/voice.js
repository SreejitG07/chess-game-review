// Reads text aloud with a voice installed on this computer.
const synth = window.speechSynthesis;
// Most natural first. Downloaded Premium and Enhanced voices beat all of these.
const FAVORITES = ['Ava', 'Zoe', 'Allison', 'Evan', 'Nicky', 'Aaron', 'Martha', 'Arthur', 'Catherine', 'Gordon', 'Samantha', 'Daniel', 'Tessa', 'Karen', 'Moira', 'Rishi', 'Microsoft Aria', 'Microsoft Jenny'];

/** English voices that run on the device, best first. Online voices would send text to a server. */
export function voices() {
  const rank = (v) => {
    const i = FAVORITES.findIndex((n) => v.name.startsWith(n));
    return (i < 0 ? 50 : i) - (/premium/i.test(v.name + v.voiceURI) ? 60 : /enhanced/i.test(v.name + v.voiceURI) ? 30 : 0);
  };
  const local = (synth?.getVoices() || []).filter((v) => v.lang.startsWith('en') && v.localService);
  const known = local.filter((v) => rank(v) < 50); // skips the Mac's novelty voices
  return (known.length ? known : local).sort((a, b) => rank(a) - rank(b));
}

export const onVoicesChanged = (fn) => synth?.addEventListener?.('voiceschanged', fn);

/** True once a browser has accepted text but made no sound, as embedded previews do. */
export let silent = false;

let current = 0;
let pending;
let utterance; // kept, or Chrome may discard it before it finishes

export function stop() {
  current++;
  clearTimeout(pending);
  synth?.cancel();
}

/** Says `text`, then calls onDone. Without sound, it waits about as long as reading takes. */
export function say(text, { voice, muted }, onDone) {
  stop();
  const id = current;
  const finish = () => {
    clearTimeout(pending);
    if (id !== current) return;
    current++;
    onDone();
  };
  const readingTime = 1200 + text.length * 60;
  if (muted || !synth || !voice) {
    pending = setTimeout(finish, readingTime);
    return;
  }
  utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  utterance.rate = 0.9; // unhurried, so it sounds calmer
  let started = false;
  const begun = performance.now();
  utterance.onstart = () => { started = true; silent = false; };
  utterance.onend = () => {
    if (id !== current) return;
    // Ending without ever starting means nothing was heard: leave time to read instead.
    silent = !started;
    clearTimeout(pending);
    if (started) finish();
    else pending = setTimeout(finish, Math.max(0, readingTime - (performance.now() - begun)));
  };
  utterance.onerror = () => {
    if (id !== current) return;
    clearTimeout(pending);
    silent = true;
    pending = setTimeout(finish, readingTime);
  };
  synth.speak(utterance);
  // Some browsers never report the end, so don't get stuck on a step.
  pending = setTimeout(finish, readingTime * 2 + 4000);
}
