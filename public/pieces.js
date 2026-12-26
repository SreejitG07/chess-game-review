// The classic flat piece set by Cburnett, the open original of the look chess.com and others use.

/** Markup for a piece such as "wn". The viewBox trims the sprite's margin so pieces fill the square. */
export const pieceSvg = (id, className = '') =>
  `<svg class="${className}" viewBox="1.5 1.5 37 37" aria-hidden="true"><use href="vendor/pieces.svg#${id}"/></svg>`;
