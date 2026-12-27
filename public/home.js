// The home page: ways into each section, beside a famous game replaying on the board.
import { Board } from './board.js';
import { Chess } from './vendor/chess.js';

const GAME = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#'.split(' ');
const board = new Board(document.getElementById('board'));
const chess = new Chess();
let next = 0;

function step() {
  if (next > GAME.length + 3) { chess.reset(); next = 0; board.decorate({}); } // rests on the checkmate before starting again
  else if (next < GAME.length) {
    const { from, to } = chess.move(GAME[next]);
    board.decorate({ from, to });
    next++;
  } else next++;
  board.setPosition(chess.fen());
}

board.setPosition(chess.fen());
if (matchMedia('(prefers-reduced-motion: reduce)').matches) while (next < GAME.length) step();
else setInterval(() => { if (!document.hidden) step(); }, 1600);

document.getElementById('find-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = document.getElementById('find').value.trim();
  if (!text) { document.getElementById('find').focus(); return; }
  try { sessionStorage.setItem('review-find', text); } catch { /* private mode: the review page opens empty */ }
  location.href = 'review.html';
});
