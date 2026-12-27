// How a game ends, for games between friends (on the server) and against the computer (in the browser).
export const SIDE = { w: 'White', b: 'Black' };
export const other = (color) => (color === 'w' ? 'b' : 'w');
export const wins = (color) => (color === 'w' ? '1-0' : '0-1');

/** The result and reason if the last move ended the game, or null. */
export function boardResult(chess) {
  if (chess.isCheckmate()) return [wins(other(chess.turn())), 'Checkmate'];
  if (chess.isStalemate()) return ['1/2-1/2', 'Stalemate'];
  if (chess.isInsufficientMaterial()) return ['1/2-1/2', 'Not enough pieces left to checkmate'];
  if (chess.isThreefoldRepetition()) return ['1/2-1/2', 'The same position came up three times'];
  if (chess.isDrawByFiftyMoves()) return ['1/2-1/2', 'Fifty moves without a capture or pawn move'];
  return null;
}

/** The result when the player to move runs out of time. A lone king, or a king with one minor piece, cannot win. */
export function timeResult(chess) {
  const late = chess.turn();
  const men = chess.board().flat().filter((p) => p && p.color !== late && p.type !== 'k').map((p) => p.type);
  if (men.length > 1 || (men.length === 1 && !'bn'.includes(men[0]))) return [wins(other(late)), `${SIDE[late]} ran out of time`];
  return ['1/2-1/2', `${SIDE[late]} ran out of time, but ${SIDE[other(late)]} cannot checkmate`];
}
