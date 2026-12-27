// The puzzle screen. Puzzles come from public/puzzles.json, and progress stays in this browser.
import { Board } from './board.js';
import { Attempt, GROUPS, LEVELS, levelOf, nextPuzzle } from './puzzle-rules.js';
import { addSounds } from './sound.js';
import { h, icon } from './ui.js';
import { Chess } from './vendor/chess.js';

const $ = (id) => document.getElementById(id);
const board = new Board($('board'));
addSounds(board, document.querySelector('.panel-head'));
const progress = { solved: [], streak: 0, group: 'mate', level: 'easy' };
try { Object.assign(progress, JSON.parse(localStorage.getItem('puzzles') || '{}')); } catch { /* start afresh */ }
if (!GROUPS[progress.group]) progress.group = 'mate';
if (!LEVELS[progress.level]) progress.level = 'easy';
const solved = new Set(Array.isArray(progress.solved) ? progress.solved : []);
const save = () => { try { localStorage.setItem('puzzles', JSON.stringify({ ...progress, solved: [...solved] })); } catch { /* private mode */ } };

let all = [];
let attempt = null;
let last = null; // squares of the move just played
let hint = 0; // 1 marks the piece, 2 shows the move
let wrong = false;
let revealed = false;
let run = 0; // goes up with each new puzzle, so timers from an old one do nothing

const list = () => all.filter(([, group, rating]) => group === progress.group && levelOf(rating) === progress.level);
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function open(puzzle) {
  const mine = ++run;
  attempt = new Attempt(puzzle);
  last = null;
  hint = 0;
  wrong = revealed = false;
  if (board.flipped !== (attempt.color === 'b')) board.flip();
  render();
  await wait(700);
  if (mine !== run) return;
  last = attempt.advance();
  render();
}

const openNext = () => open(nextPuzzle(list(), solved, attempt?.id));

function choose(change) {
  Object.assign(progress, change);
  save();
  attempt = null;
  openNext();
}

board.enableMoves(
  (square) => (attempt?.yourTurn && !revealed && !wrong ? new Chess(attempt.chess.fen()).moves({ square, verbose: true }) : []),
  async (from, to, promotion) => {
    const mine = run;
    const before = attempt.chess.fen();
    if (!attempt.try(from, to, promotion)) {
      progress.streak = 0;
      save();
      wrong = true;
      const shown = new Chess(before);
      shown.move({ from, to, promotion });
      render();
      board.setPosition(shown.fen());
      board.decorate({ from, to, cls: 'blunder', glyph: '✕' });
      await wait(900);
      if (mine !== run) return;
      wrong = false;
      render('Not that one. Try again.');
      return;
    }
    last = { from, to };
    hint = 0;
    if (attempt.solved) {
      if (attempt.clean) progress.streak++;
      solved.add(attempt.id);
      save();
    }
    render(attempt.solved ? '' : 'Good move. Keep going.');
    if (attempt.solved) return;
    await wait(500);
    if (mine !== run) return;
    last = attempt.advance();
    render('Good move. Keep going.');
  },
);

function showHint() {
  hint = Math.min(2, hint + 1);
  attempt.clean = false;
  progress.streak = 0;
  save();
  render();
}

async function showSolution() {
  const mine = run;
  revealed = true;
  attempt.clean = false;
  progress.streak = 0;
  save();
  while (!attempt.solved) {
    last = attempt.advance();
    render();
    await wait(1000);
    if (mine !== run) return;
  }
  render();
}

const ICONS = {
  mate: 'crown', fork: 'fork', pin: 'pin', hanging: 'loose', discovered: 'reveal', backrank: 'rank', sacrifice: 'gift', endgame: 'king',
  easy: 'easy', medium: 'medium', hard: 'hard',
};

const buttons = (label, options, chosen, onpick) => {
  const el = h('div', { class: 'chips' }, ...Object.entries(options).map(([key, { label: text }]) => {
    const b = h('button', { onclick: () => onpick(key) }, icon(ICONS[key]), text);
    b.setAttribute('aria-pressed', String(key === chosen));
    return b;
  }));
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', label);
  return el;
};

function render(note = '') {
  const { chess, color } = attempt;
  const over = attempt.solved;
  const next = attempt.expected;
  board.setPosition(chess.fen());
  board.decorate({
    ...(last && { from: last.from, to: last.to }),
    ...(over && !revealed && { cls: 'best', glyph: '★' }),
    marks: hint && !over ? [next.slice(0, 2)] : [],
    arrows: hint === 2 && !over ? [{ from: next.slice(0, 2), to: next.slice(2, 4), color: '#7a5ef0' }] : [],
  });
  const top = color === 'w' ? 'Black' : 'White';
  for (const [id, side] of [['player-top', top], ['player-bottom', color === 'w' ? 'White' : 'Black']]) {
    $(id).replaceChildren(h('span', { class: `swatch ${side === 'White' ? 'w' : 'b'}` }), h('span', { class: 'name' }, side === top ? side : `${side} (you)`));
  }

  const here = list();
  const count = here.filter(([id]) => solved.has(id)).length;
  const title = over ? (revealed ? 'Solution' : 'Solved') : `${color === 'w' ? 'White' : 'Black'} to move`;
  const text = over ? GROUPS[attempt.group].lesson
    : revealed ? 'Watch the winning moves on the board.'
      : wrong ? 'Not that one.' : note || (hint === 2 ? 'Play the move shown by the arrow.' : hint ? 'Move the marked piece.' : 'Find the best move.');
  $('puzzle').replaceChildren(
    buttons('Theme', GROUPS, progress.group, (group) => choose({ group })),
    buttons('Level', LEVELS, progress.level, (level) => choose({ level })),
    h('div', { class: 'task' }, h('h2', {}, title), h('p', { role: 'status' }, text), h('p', { class: 'small' }, `Rated ${attempt.rating}`)),
    over || revealed ? h('button', { class: 'primary', disabled: !over, onclick: openNext }, 'Next puzzle')
      : h('div', { class: 'actions' },
        h('button', { class: 'secondary accent', disabled: !attempt.yourTurn || hint === 2, onclick: showHint }, icon('hint'), hint ? 'Show the move' : 'Hint'),
        h('button', { class: 'secondary', disabled: !attempt.yourTurn, onclick: showSolution }, icon('reveal'), 'Show solution'),
        h('button', { class: 'secondary', onclick: openNext }, icon('skip'), 'Skip')),
    h('dl', { class: 'tally' },
      h('div', {}, h('dt', { class: 'with-ico' }, icon('target'), 'Solved here'), h('dd', {}, `${count} of ${here.length}`)),
      h('div', {}, h('dt', { class: 'with-ico' }, icon('medal'), 'Solved in all'), h('dd', {}, String(all.filter(([id]) => solved.has(id)).length))),
      h('div', {}, h('dt', { class: 'with-ico' }, icon('flame'), 'Streak'), h('dd', { title: 'Solved in a row without a mistake or hint' }, String(progress.streak)))));
}

fetch('puzzles.json').then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
  .then((data) => { all = data; openNext(); })
  .catch((e) => { console.error(e); $('puzzle').replaceChildren(h('p', { class: 'error' }, 'The puzzles could not be loaded. Check your connection and reload the page.')); });
