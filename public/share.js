// Share links. The whole game travels inside the link, after the #, so nothing is stored and the server never sees it.

const KEPT = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result', 'WhiteElo', 'BlackElo', 'TimeControl', 'Termination', 'Link', 'SetUp', 'FEN'];
const LONGEST = 100000; // characters a link may unpack to, far above any real game

async function pipe(bytes, through) {
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > LONGEST) { reader.cancel().catch(() => {}); throw new Error('Too long'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** The game as a short PGN: its main details and moves, without comments, clock times or side lines. */
export function shortPgn({ headers, moves }) {
  const tags = KEPT.filter((k) => headers[k] && !/^[?.]+$/.test(headers[k])).map((k) => `[${k} "${headers[k].replace(/["\\\r\n]/g, '')}"]`);
  return `${tags.join('\n')}\n\n${moves.map((m) => m.san).join(' ')} ${headers.Result || '*'}`;
}

/** Packs a parsed game, and the side to see it from, into text that is safe in a link. */
export async function packGame(game, side) {
  const bytes = await pipe(new TextEncoder().encode(side + shortPgn(game)), new CompressionStream('deflate-raw'));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Reads what packGame made: { side, pgn }. Throws if the link was cut short or changed. */
export async function unpackGame(packed) {
  const bytes = Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await pipe(bytes, new DecompressionStream('deflate-raw')));
  if (!/^[wb]/.test(text)) throw new Error('Not a shared game');
  return { side: text[0], pgn: text.slice(1) };
}

/** A tidy file name, such as "Morphy-vs-Isouard.pgn". */
export const fileName = ({ White = 'White', Black = 'Black' }) =>
  `${[White, 'vs', Black].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)}.pgn`;
