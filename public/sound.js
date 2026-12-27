// Soft wooden move sounds, made in the browser, so there are no audio files.
import { h } from './ui.js';
import { Chess } from './vendor/chess.js';

const VOLUME = 0.5;
let context = null;
let muted = false;
try { muted = localStorage.getItem('sound') === 'off'; } catch { /* private mode */ }

/** A piece touching the board: a short click with a low, quickly fading body. */
function knock(ctx, out, at, { pitch = 190, bright = 1700, gain = 0.6 } = {}) {
  const length = Math.round(ctx.sampleRate * 0.05);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length / 7));
  const click = new AudioBufferSourceNode(ctx, { buffer });
  const level = new GainNode(ctx, { gain });
  click.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: bright })).connect(level).connect(out);
  click.start(at);
  tone(ctx, out, at, { pitch, gain: gain * 0.7, length: 0.09, fall: 0.6 });
}

function tone(ctx, out, at, { pitch, gain, length, fall = 1 }) {
  const osc = new OscillatorNode(ctx, { type: 'sine', frequency: pitch });
  if (fall !== 1) osc.frequency.exponentialRampToValueAtTime(pitch * fall, at + length);
  const level = new GainNode(ctx, { gain: 0 });
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(gain, at + 0.006);
  level.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(level).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

const SOUNDS = {
  move: (c, o, t) => knock(c, o, t),
  capture: (c, o, t) => { knock(c, o, t, { pitch: 260, bright: 3200, gain: 0.7 }); knock(c, o, t + 0.045, { pitch: 170, gain: 0.5 }); },
  castle: (c, o, t) => { knock(c, o, t); knock(c, o, t + 0.12, { pitch: 165 }); },
  check: (c, o, t) => { knock(c, o, t); tone(c, o, t + 0.03, { pitch: 740, gain: 0.16, length: 0.22 }); },
  promote: (c, o, t) => { knock(c, o, t); tone(c, o, t + 0.05, { pitch: 523, gain: 0.14, length: 0.18 }); tone(c, o, t + 0.14, { pitch: 784, gain: 0.14, length: 0.26 }); },
  end: (c, o, t) => { knock(c, o, t); tone(c, o, t + 0.08, { pitch: 523, gain: 0.16, length: 0.5 }); tone(c, o, t + 0.22, { pitch: 392, gain: 0.16, length: 0.7 }); },
};

/** Adds a sound to `ctx`, which may also be an offline context. */
export function render(ctx, kind, at = ctx.currentTime) {
  const out = new GainNode(ctx, { gain: VOLUME });
  out.connect(ctx.destination);
  SOUNDS[kind](ctx, out, at);
}

export function play(kind) {
  if (muted) return;
  context ??= new AudioContext();
  // Browsers keep pages silent until the first click or key press.
  if (context.state === 'running') render(context, kind);
  else if (navigator.userActivation?.hasBeenActive ?? true) context.resume().then(() => render(context, kind), () => {});
}

/** The sound for going from one position to the next, or null unless exactly one legal move leads there. */
export function kindOf(before, after) {
  const same = (fen) => fen.split(' ').slice(0, 2).join(' ');
  let moves;
  try { moves = new Chess(before).moves({ verbose: true }); } catch { return null; }
  const move = moves.find((m) => same(m.after) === same(after));
  if (!move) return null;
  if (move.san.endsWith('#') || new Chess(move.after).isGameOver()) return 'end';
  if (move.san.endsWith('+')) return 'check';
  if (move.promotion) return 'promote';
  if (move.captured) return 'capture';
  return move.san.startsWith('O') ? 'castle' : 'move';
}

/** Gives a board its sounds, and puts the on and off button in `header`. */
export function addSounds(board, header) {
  board.onPosition = (before, after) => {
    const kind = muted ? null : kindOf(before, after);
    if (kind) play(kind);
  };
  const button = h('button', { class: 'sound', onclick() {
    muted = !muted;
    try { localStorage.setItem('sound', muted ? 'off' : 'on'); } catch { /* private mode */ }
    show();
    play('move');
  } });
  const show = () => {
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.500v5h3.500L12 19V5L7.500 9.500z${muted ? 'M16 9.500l5 5M21 9.500l-5 5' : 'M15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11'}"/></svg>`;
    button.title = muted ? 'Turn sounds on' : 'Turn sounds off';
    button.setAttribute('aria-label', button.title);
  };
  show();
  header.append(button);
}
