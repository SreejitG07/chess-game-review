// Soft wooden move sounds, made in the browser, so there are no audio files.
import { h } from './ui.js';
import { Chess } from './vendor/chess.js';

const VOLUME = 0.4;
let context = null;
let muted = false;
try { muted = localStorage.getItem('sound') === 'off'; } catch { /* private mode */ }

/** How a small wooden board rings: [times the lowest note, loudness, seconds to fade]. Higher notes die away sooner. */
const WOOD = [[1, 1, 0.085], [1.83, 0.42, 0.05], [2.92, 0.16, 0.028], [4.3, 0.06, 0.016]];

/** A felt-bottomed wooden piece set down on the board: a muffled touch, then the wood's own low, short ring. */
function knock(ctx, out, at, { pitch = 175, gain = 0.5, soft = 750 } = {}) {
  const note = pitch * (0.96 + Math.random() * 0.08); // no two moves sound quite the same
  const length = Math.round(ctx.sampleRate * 0.04);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rise = ctx.sampleRate * 0.002;
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.min(1, i / rise) * Math.exp(-i / (length / 6));
  const touch = new AudioBufferSourceNode(ctx, { buffer });
  touch.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: soft, Q: 0.5 })).connect(new GainNode(ctx, { gain: gain * 0.6 })).connect(out);
  touch.start(at);
  for (const [times, loud, fade] of WOOD) {
    const osc = new OscillatorNode(ctx, { type: 'sine', frequency: note * times });
    const level = new GainNode(ctx, { gain: 0 });
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(gain * loud, at + 0.004);
    level.gain.exponentialRampToValueAtTime(0.0001, at + 0.004 + fade * 1.6);
    osc.connect(level).connect(out);
    osc.start(at);
    osc.stop(at + 0.02 + fade * 1.6);
  }
}

// Everything is wood on wood. What tells the moves apart is how many knocks there are, and how heavy.
const SOUNDS = {
  move: (c, o, t) => knock(c, o, t),
  capture: (c, o, t) => { knock(c, o, t, { pitch: 235, gain: 0.36, soft: 1100 }); knock(c, o, t + 0.055, { pitch: 160, gain: 0.55 }); },
  castle: (c, o, t) => { knock(c, o, t); knock(c, o, t + 0.13, { pitch: 155 }); },
  check: (c, o, t) => { knock(c, o, t, { gain: 0.55 }); knock(c, o, t + 0.1, { pitch: 270, gain: 0.3 }); },
  promote: (c, o, t) => [175, 220, 275].forEach((pitch, i) => knock(c, o, t + i * 0.09, { pitch, gain: 0.45 })),
  end: (c, o, t) => [210, 175, 130].forEach((pitch, i) => knock(c, o, t + i * 0.15, { pitch, gain: 0.5 })),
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
