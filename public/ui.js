// Small interface pieces shared by the review and the live game.
import { pieceSvg } from './pieces.js';

/** Builds an element. Text always goes in as text, since names and PGN headers are untrusted input. */
export function h(tag, props = {}, ...children) {
  const { class: className, ...rest } = props;
  const el = Object.assign(document.createElement(tag), rest);
  if (className) el.className = className;
  el.append(...children.filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}

/** One of the site's own icons, by its file name in the icons folder. Decoration only: the words beside it say what it means. */
export const icon = (name) => h('img', { class: 'ico', src: `icons/${name}.svg`, alt: '' });

export function figure(color, type) {
  const el = h('span');
  el.innerHTML = pieceSvg(color + type, `fig ${color}`);
  return el.firstChild;
}

/** Notation with a piece picture in place of its letter. */
export function notation(m) {
  return m.piece === 'p' || m.san.startsWith('O') ? [m.san] : [figure(m.color, m.piece), m.san.slice(1)];
}

/** Pieces `color` has taken in `moves`, with its lead in points at `fen`. */
export function capturedPieces(color, moves, fen) {
  const value = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const order = Object.keys(value);
  const taken = moves.filter((m) => m.captured && m.color === color).map((m) => m.captured)
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));
  let lead = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = value[ch.toLowerCase()] || 0;
    lead += (ch === ch.toLowerCase()) === (color === 'b') ? v : -v;
  }
  return h('span', { class: 'taken' }, ...taken.map((t) => figure(color === 'w' ? 'b' : 'w', t)),
    lead > 0 && h('b', {}, `+${lead}`));
}
