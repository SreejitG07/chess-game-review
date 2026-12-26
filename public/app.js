import { Board } from './board.js';
import { capturedPieces, h, notation } from './ui.js';
import { EnginePool } from './engine.js';
import { buildLesson, buildMistake, speakable } from './coach.js';
import * as voice from './voice.js';
import { fetchRatings, timeClass } from './ratings.js';
import { Explorer } from './explore.js';
import * as openingGuide from './guide.js';
import { Chess } from './vendor/chess.js';
import {
  CLASSES, bookKey, buildJobs, formatScore, isError, openingName, parseGame, rankMoves, reviewGame, splitGames, terminalScore, winChance,
} from './review.js';

const $ = (id) => document.getElementById(id);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const LIMITS = {
  fast: { depth: 12, movetime: 800 },
  standard: { depth: 16, movetime: 2500 },
  deep: { depth: 20, movetime: 10000 },
};
const SAMPLE = `[Event "Paris Opera"]
[Site "Paris"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

const board = new Board($('board'));
const openings = fetch('vendor/openings.json').then((r) => r.json()).catch(() => ({}));
const openingLines = fetch('opening-lines.json').then((r) => r.json()).catch(() => ({ lines: [], weights: {} }));
let games = [];
let game = null;
let review = null;
let ply = 0;
let preview = null; // { moves, index, score, key } while looking at an engine line
let explorer = null; // the user's own what-if line
let showBest = false; // the best move stays hidden after an error until asked for
let study = false; // the openings screen: a review with no game behind it
let guide = false; // whether the opening guide is showing
let book = {}; // position -> opening name
let lines = { lines: [], weights: {} }; // how to reach each opening
let lesson = null; // { steps, index, base, title, paused } during a spoken walkthrough
let pool = null;

const badge = (cls) => {
  const el = h('span', { class: `badge ${cls}` }, CLASSES[cls].glyph);
  el.setAttribute('aria-hidden', 'true');
  return el;
};

// ---------- Import ----------

function readGames() {
  games = splitGames($('pgn').value);
  $('error').textContent = '';
  $('game-pick').hidden = games.length < 2;
  if (games.length < 2) return;
  const tag = (g, name) => g.match(new RegExp(`\\[${name}\\s+"([^"]*)"`))?.[1] || '?';
  $('game-select').replaceChildren(...games.map((g, i) =>
    h('option', { value: String(i) }, `${tag(g, 'White')} vs ${tag(g, 'Black')}, ${tag(g, 'Result')}`)));
}

async function loadFile(file) {
  if (!file) return;
  $('pgn').value = await file.text();
  readGames();
}

function show(view) {
  for (const id of ['import', 'progress', 'review']) $(id).hidden = id !== view;
  $('new-game').hidden = view !== 'review';
  $('study').hidden = study;
  $('title').textContent = document.title = study ? 'Openings' : 'Game Review';
  $('new-game').textContent = study ? 'Review a game' : 'New game';
}

/** Fills in current Chess.com ratings while the review runs. The review never waits for them. */
async function loadRatings(target) {
  const ratings = await fetchRatings(target.headers);
  if (!ratings || game !== target) return;
  target.ratings = ratings;
  render();
}

const RATING_KINDS = { rapid: 'Rapid', blitz: 'Blitz', bullet: 'Bullet', daily: 'Daily' };

function ratingRows() {
  const { ratings } = game;
  if (!ratings) return [];
  const kind = timeClass(game.headers.TimeControl);
  const row = (label, cell, cls = '') => h('tr', { class: cls }, h('th', {}, label), cell('White'), h('th', {}), cell('Black'));
  const note = (r) => (!r ? 'No account' : r.error === 'missing' ? 'Not found' : r.error ? 'Unavailable' : 'Unrated');
  const rows = Object.entries(RATING_KINDS)
    .filter(([k]) => ratings.White?.ratings?.[k] || ratings.Black?.ratings?.[k])
    .map(([k, label]) => row(label, (side) => {
      const r = ratings[side]?.ratings?.[k];
      return h('td', { class: r ? '' : 'zero', title: r?.best ? `Best ever: ${r.best}` : '' }, r ? String(r.now) : '-');
    }, k === kind ? 'this-kind' : ''));
  const gap = ['White', 'Black'].some((s) => !Object.keys(ratings[s]?.ratings || {}).length);
  return [
    h('tr', { class: 'section' }, h('th', { colSpan: 4 }, 'Chess.com ratings now')), ...rows,
    ...(gap ? [row('', (side) => h('td', { class: 'zero' }, Object.keys(ratings[side]?.ratings || {}).length ? '' : note(ratings[side])))] : []),
  ];
}

async function start(event) {
  event.preventDefault();
  // The browser can refill the box without an input event, so read it again here.
  const picked = $('game-select').value;
  readGames();
  if (picked && games[picked]) $('game-select').value = picked;
  const text = games[games.length > 1 ? Number($('game-select').value) : 0];
  if (!text) { $('error').textContent = 'Paste a PGN first.'; return; }
  try {
    game = parseGame(text);
  } catch (e) {
    $('error').textContent = `This PGN could not be read. ${e.message}`;
    return;
  }
  review = null;
  ply = 0;
  preview = null;
  loadRatings(game);
  show('progress');
  render();

  const jobs = buildJobs(game);
  const results = jobs.map(() => []);
  const pending = jobs.map((j, i) => ({ ...j, i })).filter((j) => !terminalScore(j.fen));
  const update = (n) => {
    $('progress-text').textContent = n ? `Analyzed ${n} of ${pending.length} positions` : 'Starting the engine';
    $('progress-bar').style.transform = `scaleX(${n / pending.length})`;
  };
  let done = 0;
  update(0);
  const current = new EnginePool();
  pool = current;
  try {
    await current.run(pending, LIMITS[document.querySelector('[name=depth]:checked').value], (i, lines) => {
      results[pending[i].i] = lines;
      update(++done);
    });
    if (current.cancelled) return;
    book = await openings;
    review = reviewGame(game, results, book);
    explorer?.destroy();
    explorer = new Explorer(game, review, book, render);
    buildMoves();
    show('review');
  } catch (e) {
    console.error(e);
    show('import');
    $('error').textContent = e.message;
  } finally {
    current.destroy();
  }
  render();
}

function reset() {
  setPlaying(false);
  pool?.destroy();
  endLesson();
  explorer?.destroy();
  game = review = preview = explorer = null;
  study = guide = false;
  ply = 0;
  showBest = false;
  show('import');
  render();
}

// ---------- Openings ----------

// The starting position never changes, so its engine lines are stored rather than worked out.
const FIRST_LINES = [{ cp: 30, pv: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] }, { cp: 28, pv: ['d2d4', 'd7d5', 'c2c4', 'e7e6'] }, { cp: 25, pv: ['g1f3', 'd7d5', 'd2d4', 'g8f6'] }];

/** Opens the openings screen: free play from the start with the guide on. */
async function studyOpenings() {
  reset();
  [book, lines] = await Promise.all([openings, openingLines]);
  game = { headers: {}, startFen: START, moves: [] };
  review = reviewGame(game, [FIRST_LINES], book);
  explorer = new Explorer(game, review, book, render);
  study = guide = true;
  buildMoves();
  show('review');
  explore(0);
}

async function openGuide() {
  lines = await openingLines;
  guide = true;
  if (!explorer.active) explore(ply);
  else render();
}

function chooseSide(color) {
  if (board.flipped !== (color === 'b')) board.flip();
  render();
}

const pickButton = (m, className, ...content) =>
  h('button', { class: `pick ${className}`, onclick: () => explorer.play(m.from, m.to, m.promotion) }, h('b', {}, m.san), ...content);

/** Side choice and opening search, shown at the top of the openings screen. */
function studyControls(mine) {
  const find = h('input', { class: 'find', type: 'text', placeholder: 'Find an opening, such as Caro-Kann', onchange: (e) => {
    const line = lines.lines.find(([name]) => openingName(name) === e.target.value);
    if (!line) return;
    e.target.blur(); // the panel holds still while this box is in use
    explore(0, openingGuide.lineMoves(line[1]));
  } });
  find.setAttribute('list', 'opening-names');
  find.setAttribute('aria-label', 'Find an opening');
  if (!$('opening-names')) {
    document.body.append(h('datalist', { id: 'opening-names' }, ...lines.lines.map(([name]) => h('option', { value: openingName(name) }))));
  }
  return [h('div', { class: 'sides' }, ...[['w', 'I play White'], ['b', 'I play Black']].map(([color, label]) => {
    const button = h('button', { onclick: () => chooseSide(color) }, label);
    button.setAttribute('aria-pressed', String(color === mine));
    return button;
  })), find];
}

/** What to play next, or what to expect, for the player at the bottom of the board. */
function guideCard(mine) {
  const { fen, index } = explorer;
  const engine = explorer.linesAt(index);
  const name = openingGuide.currentOpening(playedMoves(), book);
  const parts = [name && h('p', { class: 'opening-name' }, name)];
  if (terminalScore(fen)) return null;
  if (fen.split(' ')[1] === mine) {
    const picks = openingGuide.choices(fen, engine, book);
    parts.push(h('h3', {}, 'Your best move'), ...picks.map((p, i) => pickButton(p.move, i ? '' : 'top',
      h('span', {}, p.name), h('em', {}, p.score ? formatScore(p.score) : ''), h('p', {}, p.why))));
    if (!picks.length) parts.push(h('p', {}, 'Working out the best move.'));
  } else {
    const list = openingGuide.replies(fen, engine, book, lines.weights);
    parts.push(h('h3', {}, index || playedMoves().length ? 'How your opponent may answer' : 'How your opponent may start'),
      ...list.map((r) => pickButton(r.move, '', h('span', {}, [r.name, r.best && 'strongest'].filter(Boolean).join(', ')),
        h('em', {}, r.answer ? `Play ${r.answer}` : ''))));
    if (!list.length) parts.push(h('p', {}, 'Working out the likely replies.'));
  }
  return h('div', { class: 'guide' }, ...parts);
}

// ---------- Rendering ----------

let lastScore; // held while a new position waits for its first score

function render() {
  const move = game?.moves[ply - 1];
  const reviewed = review?.moves[ply - 1];
  let score = review?.scores[ply];
  const exploring = explorer?.active;

  if (lesson) {
    const step = lesson.steps[lesson.index];
    board.setPosition(currentFen());
    board.decorate({ arrows: step.arrows, marks: step.marks });
    score = step.score;
  } else if (exploring) {
    const { node } = explorer;
    const done = node?.review;
    const best = explorer.showBest && explorer.best();
    // The best move is shown on the position it would be played from.
    board.setPosition(currentFen());
    if (best) board.decorate({ arrows: suggestionArrows() });
    else {
      board.decorate(node ? {
        from: node.move.from, to: node.move.to, cls: done?.cls, glyph: done && CLASSES[done.cls].glyph,
        arrows: isError(done?.cls) ? refutation(done) : suggesting ? suggestionArrows() : [],
      } : { arrows: suggesting ? suggestionArrows() : [] });
    }
    score = best ? best.score : explorer.score || lastScore;
  } else if (preview) {
    const m = preview.moves[preview.index];
    board.setPosition(m.after);
    board.decorate({ from: m.from, to: m.to });
    score = preview.score;
  } else {
    board.setPosition(currentFen());
    // The better moves are shown on the position they would be played from.
    if (showBest) {
      board.decorate({ arrows: suggestionArrows() });
      score = review.scores[ply - 1];
    } else board.decorate(move ? {
      from: move.from, to: move.to, cls: reviewed?.cls, glyph: reviewed && CLASSES[reviewed.cls].glyph,
      arrows: isError(reviewed?.cls) ? refutation(reviewed) : suggesting ? suggestionArrows() : [],
    } : { arrows: suggesting ? suggestionArrows() : [] });
  }
  lastScore = score;
  renderEval(score);
  renderPlayers();
  $('first').disabled = $('prev').disabled = !lesson && !exploring && !preview && ply === 0;
  $('next').disabled = lesson ? lesson.index === lesson.steps.length - 1 : exploring ? explorer.index === explorer.nodes.length : preview ? preview.index === preview.moves.length - 1 : !game || ply === game.moves.length;
  if (study && !lesson && !explorer.index) $('first').disabled = $('prev').disabled = true;
  $('suggest').disabled = !review || Boolean(lesson);
  $('play').disabled = Boolean(lesson) || ($('next').disabled && !timer);
  $('last').disabled = !game || (study && $('next').disabled) || (!exploring && !preview && ply === game.moves.length);
  if (!review) return;
  $('review').classList.toggle('exploring', Boolean(exploring || lesson));
  $('review').classList.toggle('study', study);
  if (lesson) renderLesson();
  else if (exploring) renderExplorer();
  else renderFeedback(reviewed);
  if (!study) renderGraph();
  $('opening').textContent = openingName(reviewed?.opening || review.opening || '');
  $('guide').hidden = guide || Boolean(lesson) || (book[bookKey(currentFen())] === undefined && currentFen() !== START);
  document.querySelectorAll('.moves button').forEach((b) => {
    const on = Number(b.dataset.ply) === ply;
    b.classList.toggle('on', on);
    if (on) {
      b.setAttribute('aria-current', 'true');
      b.scrollIntoView({ block: 'nearest' });
    } else b.removeAttribute('aria-current');
  });
  if (!ply) $('moves').scrollTop = 0;
  $('next-error').textContent = ply ? 'Next mistake' : 'Go to first mistake';
  $('next-error').disabled = !review.moves.some((m, i) => i >= ply && isError(m.cls));
}

// Best move first: dark and bold, then lighter and thinner.
const RANKS = [
  { color: '#1d1470', width: 1.15, opacity: 0.94 },
  { color: '#7c3aed', width: 0.8, opacity: 0.8 },
  { color: '#7c3aed', width: 0.6, opacity: 0.5 },
];

/** The engine's candidate moves for the position on the board. */
function suggestions() {
  if (!review || lesson || preview) return [];
  const back = explorer.active ? explorer.showBest && explorer.index : showBest;
  const lines = explorer.active ? explorer.linesAt(explorer.index - (back ? 1 : 0)) : review.results[ply - (back ? 1 : 0)];
  return lines ? rankMoves(currentFen(), lines, playedMoves().at(-1)) : [];
}

// Drawn weakest first, so the best arrow ends up on top.
const suggestionArrows = () => suggestions()
  .map(({ move }, i) => ({ from: move.from, to: move.to, ...RANKS[i] })).reverse();

/** The same moves as buttons that play them on the board. */
function suggestionRow(label) {
  const moves = suggestions();
  if (!moves.length) return null;
  return h('div', { class: 'suggested' }, h('small', {}, label), ...moves.map(({ move, score, why }, i) => {
    const dot = h('i');
    dot.style.background = RANKS[i].color;
    dot.style.opacity = i === 2 ? 0.6 : 1;
    return h('button', { title: why, onclick: () => playMove(move.from, move.to, move.promotion) },
      dot, move.san, h('em', {}, formatScore(score)));
  }));
}

/** The reply that punishes a bad move, as an arrow. */
function refutation(reviewed) {
  const reply = reviewed && isError(reviewed.cls) && reviewed.reply.moves[0];
  return reply ? [{ from: reply.from, to: reply.to, color: '#ff5a4a' }] : [];
}

function renderEval(score = { cp: 0 }) {
  const white = winChance(score, 'w');
  const el = $('eval');
  el.classList.toggle('flipped', board.flipped);
  el.querySelector('.eval-white').style.height = `${score.mate === undefined ? Math.max(4, Math.min(96, white)) : white}%`;
  const label = el.querySelector('span');
  const text = formatScore(score);
  label.textContent = text === '#' ? '#' : text.replace(/^[-+]/, '').replace(/(\.\d)\d$/, '$1');
  const whiteAhead = white >= 50;
  label.className = whiteAhead ? 'white' : '';
  label.style.cssText = whiteAhead !== board.flipped ? 'bottom:4px' : 'top:4px';
  el.setAttribute('aria-label', `Evaluation ${text}`);
}

function renderPlayers() {
  const headers = game?.headers || {};
  for (const [id, color] of [['player-top', board.flipped ? 'w' : 'b'], ['player-bottom', board.flipped ? 'b' : 'w']]) {
    const side = color === 'w' ? 'White' : 'Black';
    const known = (v) => v && v !== '?' && v;
    const kind = timeClass(headers.TimeControl);
    const now = game?.ratings?.[side]?.ratings?.[kind]?.now;
    const clock = game?.moves.slice(0, ply).findLast((m) => m.color === color)?.clock;
    $(id).replaceChildren(
      h('span', { class: `swatch ${color}` }),
      h('span', { class: 'name' }, known(headers[side]) || side),
      ...(known(headers[`${side}Elo`]) ? [h('span', { class: 'rating', title: 'Rating in this game' }, `(${headers[`${side}Elo`]})`)] : []),
      ...(now ? [h('span', { class: 'rating-now', title: `Current Chess.com ${kind} rating` }, `${now} ${kind} now`)] : []),
      capturedPieces(color, playedMoves(), currentFen()),
      ...(clock ? [h('span', { class: 'clock' }, clock.replace(/^0:/, ''))] : []),
    );
  }
}

/** Engine alternatives start before the current move, replies after it. */
const previewBase = () => (preview.key === 'best' ? ply - 1 : ply);

function playedMoves() {
  if (!game) return [];
  if (lesson) return [...lesson.base, ...lesson.steps[lesson.index].line];
  if (explorer?.active) {
    return [...game.moves.slice(0, explorer.base), ...explorer.nodes.slice(0, explorer.index - (explorer.showBest && explorer.index ? 1 : 0)).map((n) => n.move)];
  }
  if (preview) return [...game.moves.slice(0, previewBase()), ...preview.moves.slice(0, preview.index + 1)];
  return game.moves.slice(0, showBest ? ply - 1 : ply);
}

const currentFen = () => playedMoves().at(-1)?.after || game?.startFen || START;

function renderFeedback(m) {
  const box = $('feedback');
  if (!m) {
    box.dataset.ply = '0';
    box.replaceChildren(summary(), h('p', { class: 'tip' }, 'Move any piece on the board to try your own idea.'));
    return;
  }
  const info = CLASSES[m.cls];
  const scoreText = formatScore(m.score);
  const parts = [
    h('div', { class: `verdict ${m.cls}` }, badge(m.cls), h('h2', {}, `${m.san} ${info.phrase}`),
      h('span', { class: `score${winChance(m.score, 'w') < 50 ? ' black' : ''}` }, scoreText)),
  ];
  const bad = isError(m.cls) && m.instead;
  if (bad) {
    parts.push(
      h('h3', {}, 'Why it\'s bad'), h('p', {}, m.why.join(' ')),
      m.reply.moves.length ? h('p', { class: 'tip' }, 'The red arrow shows the reply that punishes it:') : null,
      m.reply.moves.length ? engineLine('reply', m.reply.moves, m.score) : null,
    );
    if (showBest) parts.push(
      h('h3', {}, `What to play instead: ${m.best.san[0]}`), h('p', {}, m.instead),
      engineLine('best', m.best.moves, review.scores[ply - 1]),
      suggestionRow('Best move first, then other good choices:'),
    );
  } else {
    parts.push(h('p', {}, m.why.join(' ')), suggesting ? suggestionRow(`Best moves for ${m.color === 'w' ? 'Black' : 'White'} now:`) : null);
  }
  const best = m.best.san[0];
  parts.push(h('div', { class: 'actions' },
    bad && !preview && whyBadButton(m, review.scores[ply - 1], game.moves.slice(0, ply - 1)),
    bad && !preview && h('button', { class: 'secondary', onclick: () => { showBest = !showBest; render(); } },
      showBest ? 'Hide best move' : 'Show best move'),
    best && m.cls !== 'forced' && !preview && (!bad || showBest) && whyButton(best, gameContext),
    preview
      ? h('button', { class: 'secondary back', onclick: closePreview }, 'Back to the game')
      : h('button', { class: 'secondary', onclick: () => explore(ply - 1) }, 'Try a different move')));
  const sameMove = box.dataset.ply === String(ply);
  const scroll = box.scrollTop;
  box.replaceChildren(...parts.filter(Boolean));
  box.scrollTop = sameMove ? scroll : 0;
  box.dataset.ply = String(ply);
}

// ---------- Spoken walkthrough ----------

const saved = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };
let muted = saved('muted') === 'yes';
let voiceName = saved('voice');
let suggesting = saved('suggest') !== 'no';
const chosenVoice = () => {
  const all = voice.voices();
  return all.find((v) => v.name === voiceName) || all[0];
};

/** Context for explaining the best move at the current game move. */
function gameContext() {
  const m = review.moves[ply - 1];
  return {
    fen: m.before, lines: review.results[ply - 1], score: review.scores[ply - 1], prev: game.moves[ply - 2],
    instead: m.uci === m.best.ucis[0] ? null : { move: m, reply: m.reply, score: m.score, loss: m.loss },
    base: game.moves.slice(0, ply - 1),
  };
}

function whyButton(san, context) {
  return lessonButton(`Why is ${san} best?`, () => {
    const c = context();
    startLesson(`Why ${san} is best`, buildLesson(c), c.base);
  });
}

/** Explains a bad move. `base` is the moves that led up to it. */
function whyBadButton(m, before, base) {
  const label = CLASSES[m.cls].phrase.replace('is ', '');
  return lessonButton(`Why is ${m.san} ${label}?`,
    () => startLesson(`Why ${m.san} is ${label}`, buildMistake(m, before), base));
}

function lessonButton(text, onclick) {
  const button = h('button', { class: 'secondary accent why', onclick });
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.500L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/></svg>';
  button.append(text);
  return button;
}

function startLesson(title, steps, base) {
  setPlaying(false);
  lesson = { title, steps, index: 0, base, paused: false };
  speakStep();
}

function speakStep() {
  const active = lesson;
  render();
  if (lesson.paused) { voice.stop(); return; }
  voice.say(speakable(lesson.steps[lesson.index].text), { voice: chosenVoice(), muted }, () => {
    if (lesson !== active) return;
    if (lesson.index < lesson.steps.length - 1) {
      lesson.index++;
      speakStep();
    } else {
      lesson.paused = true;
      render();
    }
  });
}

function stepLesson(delta) {
  const index = lesson.index + delta;
  if (index < 0) { closeLesson(); return; }
  if (index >= lesson.steps.length) return;
  if (lesson.paused && lesson.index === lesson.steps.length - 1) lesson.paused = false; // it had finished
  lesson.index = index;
  speakStep();
}

function toggleLesson() {
  const { steps, index, paused } = lesson;
  if (paused && index === steps.length - 1) lesson.index = 0; // finished, so start over
  lesson.paused = !paused;
  speakStep();
}

/** Stops the walkthrough without redrawing, for callers that redraw anyway. */
function endLesson() {
  if (!lesson) return;
  voice.stop();
  lesson = null;
}

function closeLesson() {
  endLesson();
  render();
}

function renderLesson() {
  const box = $('feedback');
  const { steps, index, title, paused } = lesson;
  const ended = paused && index === steps.length - 1;
  const all = voice.voices();
  const dots = h('div', { class: 'dots' }, ...steps.map((s, i) => {
    const dot = h('button', { class: i === index ? 'on' : i < index ? 'done' : '', onclick: () => stepLesson(i - lesson.index) });
    dot.setAttribute('aria-label', `Step ${i + 1} of ${steps.length}`);
    return dot;
  }));
  const sound = h('div', { class: 'sound' },
    all.length > 1 && !muted && h('label', {}, 'Voice', h('select', {
      onchange: (e) => { voiceName = e.target.value; save('voice', voiceName); lesson.paused = false; speakStep(); },
    }, ...all.map((v) => h('option', { value: v.name, selected: v.name === chosenVoice()?.name }, `${v.name} (${v.lang})`)))),
    h('button', { class: 'link', onclick: () => { muted = !muted; save('muted', muted ? 'yes' : 'no'); speakStep(); } },
      muted ? 'Turn sound on' : 'Mute'));
  box.dataset.ply = '';
  box.replaceChildren(...[
    h('div', { class: 'verdict' }, h('h2', {}, title)),
    h('p', { class: 'caption' }, steps[index].text),
    dots,
    all.length ? sound : null,
    !muted && (!all.length || voice.silent)
      && h('p', { class: 'tip' }, 'No sound is coming from this browser window. Open the page in Chrome or Safari to hear it.'),
    h('div', { class: 'actions' },
      h('button', { class: 'secondary accent', onclick: toggleLesson }, ended ? 'Play again' : paused ? 'Resume' : 'Pause'),
      h('button', { class: 'secondary', onclick: closeLesson }, 'Close')),
  ].filter(Boolean));
}

function explore(base, moves) {
  setPlaying(false);
  preview = null;
  showBest = false;
  explorer.open(base, moves);
}

const scoreChip = (score) => h('span', { class: `score${score && winChance(score, 'w') < 50 ? ' black' : ''}` },
  score ? formatScore(score) : '...');

/** How the user's line compares with the game, in plain words. */
function comparison(mine, actual, color) {
  const gap = winChance(mine, color) - winChance(actual, color);
  const side = color === 'w' ? 'White' : 'Black';
  if (Math.abs(gap) < 2) return `About the same for ${side} as the game move.`;
  const size = Math.abs(gap) < 7 ? 'A little' : Math.abs(gap) < 20 ? 'Clearly' : 'Much';
  return `${size} ${gap > 0 ? 'better' : 'worse'} for ${side} than the game move.`;
}

function renderExplorer() {
  const box = $('feedback');
  const { node, nodes, index, base } = explorer;
  const played = game.moves[base];
  const side = explorer.fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  const reply = node?.lines && !explorer.showBest && explorer.bestReply();
  // Nothing to reveal when the move played was already the engine's choice.
  const best = (!node || node.review) && explorer.best();
  const reveal = best && best.uci !== node?.move.uci;
  const bestCard = reveal && explorer.showBest && h('div', { class: 'best-move' },
    h('small', {}, node ? `Best move instead of ${node.move.san}` : 'Best move here'),
    h('b', {}, best.san), scoreChip(best.score), h('p', {}, best.why));
  const mine = board.flipped ? 'b' : 'w';
  const parts = study ? studyControls(mine) : [];

  if (!node && !study) {
    parts.push(h('div', { class: 'verdict' }, h('h2', {}, 'Your move')),
      h('p', {}, played
        ? `In the game, ${side} played ${played.san}. Move a ${side.toLowerCase()} piece on the board to see what happens instead.`
        : `Move a ${side.toLowerCase()} piece on the board to carry on from here.`));
    if (bestCard) parts.push(bestCard);
    if (suggesting && !guide) parts.push(suggestionRow(`Best moves for ${side}:`));
  } else if (node) {
    const done = node.review;
    parts.push(h('div', { class: `verdict ${done?.cls || ''}` }, done ? badge(done.cls) : null,
      h('h2', {}, done ? `${node.move.san} ${CLASSES[done.cls].phrase}` : `Checking ${node.move.san}`)));
    if (done) {
      const bad = isError(done.cls);
      parts.push(bad && h('h3', {}, 'Why it\'s bad'), h('p', { class: 'reason' }, done.why.join(' ')),
        bad && done.reply.moves.length > 0 && h('p', { class: 'tip' }, 'The red arrow shows the reply that punishes it.'));
    }
    if (played) {
      const first = nodes[0].move;
      parts.push(h('div', { class: 'compare' },
        h('div', {}, h('small', {}, 'In the game'), h('b', {}, played.san), scoreChip(review.scores[base + 1])),
        h('div', { class: 'mine' }, h('small', {}, 'Your line'),
          h('b', {}, index > 1 ? `${first.san} ... ${node.move.san}` : first.san), scoreChip(node.score))));
      if (done) parts.push(h('p', { class: 'gap' }, comparison(node.score, review.scores[base + 1], played.color)));
    }
    if (bestCard) parts.push(bestCard);
    if (explorer.showBest) parts.push(suggestionRow('Best move first, then other good choices:'));
    else if (done && suggesting && !guide && !isError(done.cls)) parts.push(suggestionRow(`Best moves for ${side} now:`));
    if (explorer.error) parts.push(h('p', { class: 'error' }, explorer.error));
    if (guide) parts.push(guideCard(mine));
    const line = h('div', { class: 'line' });
    nodes.forEach(({ move: m }, i) => {
      const label = m.color === 'w' || i === 0 ? h('span', { class: 'num' }, `${m.number}${m.color === 'w' ? '.' : '...'}`) : null;
      line.append(h('span', { class: 'pair' }, label,
        h('button', { class: i === index - 1 ? 'on' : '', onclick: () => explorer.go(i + 1) }, m.san)));
    });
    parts.push(h('h3', {}, 'Your line'), line);
  }
  if (guide && !node) parts.push(guideCard(mine));
  const bad = node?.review && isError(node.review.cls);
  parts.push(h('div', { class: 'actions' },
    bad && !explorer.showBest && whyBadButton(node.review, explorer.lessonContext().score, explorer.lessonContext().base),
    reveal && !(guide && !node) && h('button', { class: `secondary${bad ? '' : ' accent'}`, onclick: () => explorer.toggleBest() },
      explorer.showBest ? 'Hide best move' : 'Show best move'),
    reveal && explorer.showBest && h('button', { class: 'secondary', onclick: () => explorer.playBest() }, `Play ${best.san}`),
    best && (explorer.showBest || (node && !reveal)) && whyButton(best.san, () => explorer.lessonContext()),
    reply && !guide && h('button', { class: 'secondary', onclick: () => explorer.play(reply.from, reply.to, reply.promotion) },
      `Play best reply: ${reply.san}`),
    node && h('button', { class: 'secondary', onclick: () => explorer.go(index - 1) }, 'Undo'),
    (!study || node) && h('button', { class: 'secondary', onclick: leaveExplorer }, study ? 'Start over' : 'Back to the game')));
  const scroll = box.dataset.at === explorer.fen ? box.scrollTop : 0;
  box.dataset.at = explorer.fen;
  if (box.contains(document.activeElement) && document.activeElement.matches('.find')) return; // still typing
  box.dataset.ply = '';
  box.replaceChildren(...parts.filter(Boolean));
  box.scrollTop = scroll;
}

function leaveExplorer() {
  if (study) { explore(0); return; }
  guide = false;
  explorer.close();
  render();
}

/** A row of clickable engine moves that play out on the board. */
function engineLine(key, moves, score) {
  const row = h('div', { class: 'line' });
  moves.slice(0, 8).forEach((m, index) => {
    const number = m.before.split(' ')[5];
    const label = m.color === 'w' || index === 0
      ? h('span', { class: 'num' }, `${number}${m.color === 'w' ? '.' : '...'}`) : null;
    const on = preview?.key === key && preview.index === index;
    row.append(h('span', { class: 'pair' }, label, h('button', {
      class: on ? 'on' : '', title: 'Show on the board',
      onclick: () => { preview = { key, moves: moves.slice(0, 8), index, score }; render(); },
    }, m.san)));
  });
  return row;
}

function summary() {
  const name = (side) => {
    const v = game.headers[side];
    return v && v !== '?' ? v : side;
  };
  const { w, b } = review.stats;
  const cell = (n, cls) => h('td', { class: n ? cls : 'zero' }, String(n));
  const accuracy = (s) => h('td', {}, h('span', {}, s.accuracy === null ? '-' : s.accuracy.toFixed(1)));
  const who = (side) => h('th', { class: 'num-col who', title: name(side) }, name(side));
  return h('div', { class: 'summary' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}), who('White'), h('th', { class: 'icon-col' }), who('Black'))),
    h('tbody', {},
      h('tr', { class: 'accuracy' }, h('th', {}, 'Accuracy'), accuracy(w), h('th', {}), accuracy(b)),
      ...Object.entries(CLASSES)
        .filter(([k]) => k !== 'forced' || w.counts.forced + b.counts.forced)
        .map(([k, c]) => h('tr', {}, h('th', {}, c.label), cell(w.counts[k], k),
          h('th', { class: 'icon-col' }, badge(k)), cell(b.counts[k], k))),
      ...ratingRows())));
}

function renderGraph() {
  const { scores, moves } = review;
  const x = (i) => (i / (scores.length - 1)) * 100;
  const y = (s) => 100 - winChance(s, 'w');
  const dots = moves.map((m, i) => (['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.cls)
    ? `<path class="dot ${m.cls}" d="M${x(i + 1)} ${Math.max(7, Math.min(93, y(m.score)))}h.001"/>` : '')).join('');
  $('graph').innerHTML = `<path class="area" d="M0 100${scores.map((s, i) => `L${x(i)} ${y(s)}`).join('')}L100 100z"/>
    <path class="mid" d="M0 50H100"/><path class="now" d="M${x(ply)} 0V100"/>${dots}`;
}

function buildMoves() {
  const rows = [];
  review.moves.forEach((m, i) => {
    if (m.color === 'w' || !rows.length) {
      rows.push(h('li', {}, h('span', { class: 'n' }, `${m.number}.`)));
      if (m.color === 'b') rows[0].append(h('span', {}, '...'));
    }
    const flag = isError(m.cls) || m.cls === 'brilliant' || m.cls === 'great';
    const button = h('button', { class: flag ? `flag ${m.cls}` : '', title: CLASSES[m.cls].label, onclick: () => goTo(i + 1) },
      badge(m.cls), ...notation(m));
    button.setAttribute('aria-label', `${m.san}, ${CLASSES[m.cls].label}`);
    button.dataset.ply = String(i + 1);
    rows.at(-1).append(button);
  });
  $('moves').replaceChildren(...rows);
}

// ---------- Navigation ----------

let timer = null;

function setPlaying(on) {
  clearInterval(timer);
  timer = on ? setInterval(() => {
    if ($('next').disabled) setPlaying(false);
    else step(1);
  }, 1100) : null;
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play through the game');
  $('play').querySelector('path').setAttribute('d', on ? 'M8 5v14M16 5v14' : 'M7 5l12 7-12 7z');
}

function goTo(n) {
  if (!game) return;
  endLesson();
  if (study) { explorer.go(n); return; }
  guide = false;
  explorer?.close();
  preview = null;
  showBest = false;
  ply = Math.max(0, Math.min(game.moves.length, n));
  render();
}

function step(delta) {
  if (lesson) { stepLesson(delta); return; }
  if (explorer?.active) {
    if (explorer.index + delta < 0) leaveExplorer();
    else if (explorer.index + delta <= explorer.nodes.length) explorer.go(explorer.index + delta);
    return;
  }
  if (!preview) { goTo(ply + delta); return; }
  const index = preview.index + delta;
  if (index < 0) { closePreview(); return; }
  if (index < preview.moves.length) { preview.index = index; render(); }
}

function closePreview() {
  preview = null;
  render();
}

function toggleSuggestions() {
  suggesting = !suggesting;
  save('suggest', suggesting ? 'yes' : 'no');
  $('suggest').setAttribute('aria-pressed', String(suggesting));
  render();
}

function flip() {
  board.flip();
  render();
}

// ---------- Playing on the board ----------

function legalMoves(square) {
  if (!review || lesson) return [];
  return new Chess(currentFen()).moves({ square, verbose: true });
}

function playMove(from, to, promotion) {
  setPlaying(false);
  if (!explorer.active) {
    const at = showBest ? ply - 1 : ply;
    const next = game.moves[at];
    if (!preview && next && next.from === from && next.to === to && next.promotion === promotion) {
      goTo(at + 1); // the move from the game itself
      return;
    }
    const base = preview ? previewBase() : at;
    explore(base, preview ? preview.moves.slice(0, preview.index + 1) : []);
  }
  // With the best move on show, the board is one step back, so play from there.
  if (explorer.active && explorer.showBest && explorer.index) explorer.index--;
  explorer.play(from, to, promotion);
}

board.enableMoves(legalMoves, playMove);
voice.onVoicesChanged(() => { if (lesson) render(); });
window.addEventListener('pagehide', voice.stop);

// ---------- Events ----------

$('import').addEventListener('submit', start);
$('pgn').addEventListener('input', readGames);
$('file').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
$('sample').addEventListener('click', () => { $('pgn').value = SAMPLE; readGames(); });
$('import').addEventListener('dragover', (e) => { e.preventDefault(); $('import').classList.add('dragging'); });
$('import').addEventListener('dragleave', () => $('import').classList.remove('dragging'));
$('import').addEventListener('drop', (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  $('import').classList.remove('dragging');
  loadFile(e.dataTransfer.files[0]);
});
$('cancel').addEventListener('click', reset);
$('new-game').addEventListener('click', reset);
$('study').addEventListener('click', studyOpenings);
$('guide').addEventListener('click', openGuide);
$('first').addEventListener('click', () => goTo(0));
$('prev').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
$('last').addEventListener('click', () => goTo(Infinity));
$('flip').addEventListener('click', flip);
$('suggest').addEventListener('click', toggleSuggestions);
$('suggest').setAttribute('aria-pressed', String(suggesting));
$('play').addEventListener('click', () => setPlaying(!timer));
// Any other interaction takes over from autoplay.
document.addEventListener('pointerdown', (e) => { if (timer && !e.target.closest('#play, #flip, #suggest')) setPlaying(false); });
document.querySelectorAll('[name=depth]').forEach((el) => el.addEventListener('change', () => {
  $('depth-note').textContent = `Stockfish 19 Lite, ${el.value} depth`;
}));
$('next-error').addEventListener('click', () => {
  const i = review.moves.findIndex((m, j) => j >= ply && isError(m.cls));
  if (i >= 0) goTo(i + 1);
});
$('graph').addEventListener('click', (e) => {
  const r = $('graph').getBoundingClientRect();
  goTo(Math.round(((e.clientX - r.left) / r.width) * game.moves.length));
});
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('textarea, input, select')) return;
  const action = {
    ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => goTo(0), End: () => goTo(Infinity),
    f: flip, a: toggleSuggestions, Escape: () => (lesson ? closeLesson() : explorer?.active ? leaveExplorer() : preview && closePreview()),
  }[e.key];
  if (action) { e.preventDefault(); if (!'fa'.includes(e.key)) setPlaying(false); action(); }
  else if (e.key === ' ' && !e.target.matches('button')) { e.preventDefault(); if (lesson) toggleLesson(); else if (!$('next').disabled || timer) setPlaying(!timer); }
});

render();

// A finished live game hands its PGN over to be reviewed right away.
if (location.hash === '#openings') studyOpenings();
const handedOver = sessionStorage.getItem('review-pgn');
if (handedOver) {
  sessionStorage.removeItem('review-pgn');
  if (sessionStorage.getItem('review-side') === 'b') board.flip();
  $('pgn').value = handedOver;
  $('import').requestSubmit();
}
