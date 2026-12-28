import { Board } from './board.js';
import { addSounds } from './sound.js';
import { capturedPieces, copyButton, h, hasShareMenu, icon, notation } from './ui.js';
import { fileName, packGame, unpackGame } from './share.js';
import { EnginePool } from './engine.js';
import { buildLesson, buildMistake, buildSequence, speakable } from './coach.js';
import * as voice from './voice.js';
import { chesscomPlayers, fetchRatings, gameKind, playedOn, recentFrom } from './ratings.js';
import { lichessGame, lichessName, lichessPages, lichessPlayers, lichessProblem, readLichessLink } from './lichess.js';
import { chesscomName, describeGame, findGame, findPlayer, isUsername, latestGame, playerMonths, readLink, reviewable } from './finder.js';
import { LEVELS, assess, compareGames, evidence } from './fairplay.js';
import { Explorer } from './explore.js';
import * as openingGuide from './guide.js';
import { Chess } from './vendor/chess.js';
import {
  CLASSES, PHASES, bookKey, buildJobs, formatScore, isError, openingName, parseGame, rankMoves, readLine, reviewGame, splitGames, terminalScore, winChance,
} from './review.js';

const $ = (id) => document.getElementById(id);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const SHARED = '#game=';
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
addSounds(board, document.querySelector('.panel-head'));
const openings = fetch('vendor/openings.json').then((r) => r.json()).catch(() => ({}));
const openingLines = fetch('opening-lines.json').then((r) => r.json()).catch(() => ({ lines: [], weights: {} }));
let games = [];
let game = null;
let review = null;
let ply = 0;
let explorer = null; // the user's own what-if line
let showBest = false; // the best move stays hidden after an error until asked for
let study = false; // the openings screen: a review with no game behind it
let guide = false; // whether the opening guide is showing
let book = {}; // position -> opening name
let lines = { lines: [], weights: {} }; // how to reach each opening
let lesson = null; // { steps, index, base, title, paused } during a spoken walkthrough
let pool = null;
let cameFrom = null; // the player whose list the reviewed game was picked from
let finding = null; // stops the search for a game in progress
let fair = null; // { compare: { White, Black } } while the fair play check is open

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
  stopFinding();
  for (const id of ['import', 'player-games', 'progress', 'review']) $(id).hidden = id !== view;
  $('new-game').hidden = study;
  $('new-game').textContent = cameFrom ? 'Back to games' : 'New game';
  for (const [id, on] of [['nav-openings', study], ['nav-review', !study]]) {
    if (on) $(id).setAttribute('aria-current', 'page'); else $(id).removeAttribute('aria-current');
  }
  $('title').textContent = study ? 'Openings' : 'Game Review';
  document.title = `${$('title').textContent} - Rookwise`;
}

/** Fills in the players' current ratings while the review runs. The review never waits for them. */
async function loadRatings(target) {
  const ratings = await fetchRatings(target.headers);
  if (!ratings || game !== target) return;
  target.ratings = ratings;
  render();
}

const RATING_KINDS = { rapid: 'Rapid', blitz: 'Blitz', bullet: 'Bullet', daily: 'Daily', classical: 'Classical' };

function ratingRows() {
  const { ratings } = game;
  if (!ratings) return [];
  const kind = gameKind(game.headers);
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
    h('tr', { class: 'section' }, h('th', { colSpan: 4 }, `${playedOn(game.headers).label} ratings now`)), ...rows,
    ...(gap ? [row('', (side) => h('td', { class: 'zero' }, Object.keys(ratings[side]?.ratings || {}).length ? '' : note(ratings[side])))] : []),
  ];
}

function start(event) {
  event.preventDefault();
  // The browser can refill the box without an input event, so read it again here.
  const picked = $('game-select').value;
  readGames();
  if (picked && games[picked]) $('game-select').value = picked;
  const text = games[games.length > 1 ? Number($('game-select').value) : 0];
  if (!text) { $('error').textContent = 'Paste a PGN first.'; return; }
  startReview(text);
}

/** Reviews one game, seen from `side` if given. */
async function startReview(text, side, from = null) {
  cameFrom = from;
  $('error').textContent = '';
  try {
    game = parseGame(text);
    game.pgn = text.trim();
  } catch (e) {
    show('import');
    $('error').textContent = `This PGN could not be read. ${e.message}`;
    return;
  }
  closeFairPlay();
  if (side && board.flipped !== (side === 'b')) board.flip();
  review = null;
  ply = 0;
  loadRatings(game);
  show('progress');
  render();

  const jobs = buildJobs(game);
  const results = jobs.map(() => []);
  const pending = jobs.map((j, i) => ({ ...j, i })).filter((j) => !terminalScore(j.fen));
  const update = (n) => {
    $('progress-text').textContent = n ? `Analyzed ${n} of ${pending.length} positions` : 'Starting the engine';
    $('progress-percent').textContent = `${Math.round((100 * n) / pending.length)}%`;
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
  if (new URLSearchParams(location.search).has('game') || location.hash.startsWith(SHARED)) history.replaceState(null, '', location.pathname);
  setPlaying(false);
  cameFrom = null;
  closeFairPlay();
  pool?.destroy();
  endLesson();
  explorer?.destroy();
  game = review = explorer = null;
  study = guide = false;
  ply = 0;
  showBest = false;
  show('import');
  render();
}

// ---------- Sharing ----------

/** Where this game can be opened again. Library games already have an address of their own. */
async function shareLink() {
  const side = board.flipped ? 'b' : 'w';
  const id = new URLSearchParams(location.search).get('game');
  return new URL(id ? `review.html?game=${encodeURIComponent(id)}&side=${side}` : `review.html${SHARED}${await packGame(game, side)}`, location.href).href;
}

async function openShare() {
  setPlaying(false);
  const { headers, pgn } = game;
  const url = await shareLink();
  const box = $('share-box');
  const link = h('input', { type: 'text', readOnly: true, value: url, onfocus: (e) => e.target.select() });
  link.setAttribute('aria-label', 'Link to this game');
  const text = h('textarea', { readOnly: true, value: pgn, spellcheck: false });
  text.setAttribute('aria-label', 'PGN of this game');
  const title = `${headers.White || 'White'} vs ${headers.Black || 'Black'}`;
  const share = () => navigator.share({ title, text: `${title}, on Rookwise`, url }).catch(() => {}); // closing the menu is fine
  const download = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([`${pgn}\n`], { type: 'application/x-chess-pgn' })), download: fileName(headers) });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  box.replaceChildren(
    h('div', { class: 'share-head' }, h('h2', { id: 'share-title' }, 'Share this game'), h('button', { class: 'secondary', type: 'button', onclick: () => box.close() }, 'Close')),
    h('section', {}, h('h3', { class: 'with-ico' }, icon('link'), 'Link'),
      h('p', {}, local ? 'This link works only on this computer. Share from your online site to send it to someone.' : 'Opens the game on Rookwise and reviews it.'),
      link,
      h('div', { class: 'actions' }, hasShareMenu() && h('button', { class: 'primary', type: 'button', onclick: share }, 'Share link'), copyButton('Copy link', link, hasShareMenu() ? 'secondary' : 'primary'))),
    h('section', {}, h('h3', { class: 'with-ico' }, icon('paste'), 'PGN'),
      h('p', {}, 'The moves as text, for any chess site or app.'),
      text,
      h('div', { class: 'actions' }, copyButton('Copy PGN', text, 'primary'), h('button', { class: 'secondary', type: 'button', onclick: download }, 'Download file'))),
  );
  box.showModal();
}

async function openShared() {
  let shared;
  try {
    shared = await unpackGame(location.hash.slice(SHARED.length));
  } catch {
    if (game || study) reset();
    $('error').textContent = 'This share link is incomplete. Ask for it again, or for the PGN.';
    return;
  }
  const { hash } = location;
  if (game || study) { reset(); history.replaceState(null, '', hash); }
  $('pgn').value = shared.pgn;
  readGames();
  startReview(shared.pgn, shared.side);
}

// ---------- Games from Chess.com and Lichess ----------

const SAVED_PLAYERS = 6;
const PAGE = 20;
const SOURCES = { chesscom: { label: 'Chess.com', pages: playerMonths, find: chesscomName }, lichess: { label: 'Lichess', pages: lichessPages, find: lichessName } };
/** Remembered players as { site, name }. They are stored as "name" for Chess.com and "lichess:name" for Lichess. */
const savedPlayers = () => {
  try {
    return JSON.parse(saved('players') || '[]').filter((n) => typeof n === 'string')
      .map((n) => (n.startsWith('lichess:') ? { site: 'lichess', name: n.slice(8) } : { site: 'chesscom', name: n })).filter((p) => isUsername(p.name));
  } catch { return []; }
};
const samePlayer = (a, b) => a.site === b.site && sameName(a.name, b.name);
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
let wanted = null; // a game link still waiting for the name of someone who played in it

function savePlayer(player, keep = true) {
  const others = savedPlayers().filter((p) => !samePlayer(p, player));
  save('players', JSON.stringify((keep ? [player, ...others].slice(0, SAVED_PLAYERS) : others).map((p) => (p.site === 'lichess' ? `lichess:${p.name}` : p.name))));
  renderSaved();
}

function renderSaved() {
  const players = savedPlayers();
  $('saved').hidden = !players.length;
  $('saved').replaceChildren(...players.map((p) => h('button', { type: 'button', title: `${p.name}'s recent games on ${SOURCES[p.site].label}`, onclick: () => openPlayer(p) },
    p.name, p.site === 'lichess' && h('small', {}, 'Lichess'))));
}

function stopFinding() {
  finding?.abort();
  finding = null;
  $('find-status').textContent = '';
}

/** Starts a search that replaces any other. Returns its signal. */
function beginFinding() {
  stopFinding();
  finding = new AbortController();
  return finding.signal;
}

const findProblem = (e, { site, name }) => {
  const { label } = SOURCES[site];
  if (e.missing) return `${label} has no player called ${name}.`;
  if (e.refused) return `${label} didn't share ${name}'s games just now. Try again in a minute, or paste a link to one game.`;
  return e.busy ? `${label} is asking for a short break. Try again in a minute.` : `${label} could not be reached. Try again in a moment.`;
};

function findOnline(event) {
  event.preventDefault();
  const text = $('find').value.trim();
  const link = readLink(text);
  const lichess = readLichessLink(text);
  const say = (message) => { $('find-status').textContent = message; };
  stopFinding();
  if (link) { wanted = { ...link, text }; openLink(wanted, [link.name, ...savedPlayers().filter((p) => p.site === 'chesscom').map((p) => p.name)]); }
  else if (lichess) openLichess(lichess);
  else if (!text) say('Enter a game link or username first.');
  else if (/(^|[./])(chess\.com|lichess\.org)(\/|$)/i.test(text)) say('We can\'t find a game at that link. Open the game first, then copy its link.');
  else if (!isUsername(text)) say(/[./]/.test(text) ? 'We can\'t find that game. Links from Chess.com and Lichess work. For another site, copy the game\'s PGN and paste it below.' : 'We can\'t find that game. Enter a game link or a username.');
  else if (wanted) openLink(wanted, [text], true);
  else openName(text);
}

/** Looks for a username on both sites. Opens it if only one has it, and asks which one if both do. */
async function openName(text) {
  const signal = beginFinding();
  const status = $('find-status');
  status.textContent = `Looking for ${text}`;
  const { found, failed } = await findPlayer(text, Object.fromEntries(Object.entries(SOURCES).map(([site, { find }]) => [site, find])), signal);
  if (signal.aborted) return;
  if (found.length > 1) {
    status.replaceChildren(h('span', {}, `${text} is on both sites. Which one?`),
      h('span', { class: 'which' }, ...found.map((p) => h('button', { type: 'button', class: 'secondary', onclick: () => openPlayer(p) }, SOURCES[p.site].label))));
  } else if (found.length) openPlayer(found[0]);
  else if (failed.length) status.textContent = `${failed.map((site) => SOURCES[site].label).join(' and ')} could not be reached. Try again in a moment.`;
  else status.textContent = `We can't find a game or player called ${text}.`;
}

/** Opens a Lichess game from its link alone. */
async function openLichess({ id, side, ply: at }) {
  clearWanted();
  const signal = beginFinding();
  const say = (text) => { if (!signal.aborted) $('find-status').textContent = text; };
  say('Getting the game from Lichess');
  try {
    const pgn = await lichessGame(id, signal);
    if (signal.aborted) return;
    const problem = pgn ? lichessProblem(pgn) : 'We can\'t find a game at that link.';
    if (problem) { say(problem); return; }
    // Without a side in the link, look from the side of someone you have looked up before.
    const { headers } = parseGame(pgn);
    const names = lichessPlayers(headers);
    const mine = ['White', 'Black'].find((s) => names[s] && savedPlayers().some((p) => samePlayer(p, { site: 'lichess', name: names[s] })));
    await startReview(pgn, side || (mine === 'Black' ? 'b' : 'w'));
    if (at && review) goTo(at);
  } catch (e) {
    say(findProblem(e, { site: 'lichess' }));
  }
}

/** Looks for a linked game among these players' games, and asks for another name if it isn't there. */
async function openLink(link, candidates, typed = false) {
  const names = candidates.filter((n, i, all) => n && all.findIndex((x) => x && sameName(x, n)) === i);
  const ask = (reason) => {
    $('find-status').textContent = `${reason}Enter the username of either player to find it.`;
    $('find').value = '';
    $('find').placeholder = "Either player's username";
    $('find').focus();
  };
  if (!names.length) { ask(''); return; }
  const signal = beginFinding();
  const status = (n) => $('find-status').replaceChildren(
    n ? `Searching ${names.join(', ')}: ${n} ${n === 1 ? 'month' : 'months'} checked` : `Searching the games of ${names.join(', ')}`,
    h('button', { type: 'button', class: 'link', onclick: () => { stopFinding(); clearWanted(); } }, 'Stop'));
  status(0);
  try {
    const { game: found, name, missing } = await findGame(link, names, { signal, onProgress: (n) => { if (!signal.aborted) status(n); } });
    if (signal.aborted) return;
    if (!found) {
      if (missing.length === names.length) ask(`Chess.com has no player called ${missing.join(' or ')}. `);
      else ask(`That game isn't in the finished games of ${names.join(' or ')}. If it has just ended, try again in a few minutes. `);
      return;
    }
    if (typed) savePlayer({ site: 'chesscom', name });
    clearWanted();
    if (!reviewable(found)) { $('find-status').textContent = 'That game can\'t be reviewed. It is a chess variant, or has no moves.'; return; }
    const { pgn, side } = describeGame(found, name);
    startReview(pgn, side);
  } catch (e) {
    if (!signal.aborted) $('find-status').textContent = findProblem(e, { site: 'chesscom', name: names[0] });
  }
}

function clearWanted() {
  wanted = null;
  $('find').value = '';
  $('find').placeholder = 'Game link or username';
}

const dayOf = (date) => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });

/** A player's recent games, with a button that reviews the newest one. */
async function openPlayer(player) {
  const { site, name } = player;
  const { label, pages } = SOURCES[site];
  clearWanted();
  show('player-games');
  const signal = beginFinding();
  const months = pages(name, signal);
  const list = h('ol', { class: 'games' });
  const note = h('p', { role: 'status' }, 'Loading games');
  const more = h('button', { class: 'secondary', hidden: true, onclick: () => fill() }, 'Show older games');
  const latest = h('button', { class: 'primary', disabled: true, onclick: () => reviewLatest() }, 'Review latest game');
  const say = (text, error = false) => { note.textContent = text; note.className = error ? 'error' : ''; note.hidden = !text; };
  $('player-games').replaceChildren(
    h('h2', {}, name, ' ', h('small', {}, `on ${label}`)), latest, note, list, more,
    h('div', { class: 'actions' },
      h('button', { class: 'secondary', onclick: () => openPlayer(player) }, 'Check for new games'),
      h('button', { class: 'secondary', onclick: () => { savePlayer(player, false); show('import'); } }, 'Remove player')));

  let waiting = []; // loaded but not listed yet
  let ended = false;
  async function fill() {
    more.disabled = true;
    say('Loading games');
    try {
      while (waiting.length < PAGE && !ended) {
        const { value, done } = await months.next();
        if (done) ended = true;
        else waiting.push(...value.filter(reviewable));
      }
      if (signal.aborted) return;
      list.append(...waiting.splice(0, PAGE).map((g) => gameRow(describeGame(g, name), player)));
      say(list.children.length ? '' : 'No finished games to review yet.');
      latest.disabled = !list.children.length;
      more.hidden = ended && !waiting.length;
      savePlayer(player);
    } catch (e) {
      if (signal.aborted) return;
      ended = true; // a search that failed can't be continued
      more.hidden = true;
      say(findProblem(e, player), true);
      if (e.missing) savePlayer(player, false);
    }
    more.disabled = false;
  }

  // Asks again, since a game may have ended while the list was open.
  async function reviewLatest() {
    latest.disabled = true;
    say('Getting the latest game');
    try {
      const found = await latestGame(name, signal, pages);
      if (signal.aborted) return;
      if (found) { startReview(found.pgn, found.side, player); return; }
      say('No finished games to review yet.');
    } catch (e) {
      if (!signal.aborted) say(findProblem(e, player), true);
    }
    latest.disabled = false;
  }
  fill();
}

const gameRow = (g, player) => h('li', {}, h('button', { class: 'pick', onclick: () => startReview(g.pgn, g.side, player) },
  h('span', { class: `swatch ${g.side}`, title: g.side === 'w' ? 'Played White' : 'Played Black' }),
  h('b', {}, g.opponent, ' ', h('small', {}, `(${g.rating})`)),
  h('em', { class: g.result }, g.result),
  h('span', {}, `${RATING_KINDS[g.kind] || 'Chess'}, ${dayOf(g.ended)}, played ${g.side === 'w' ? 'White' : 'Black'}`)));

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
  if (speakFor && !lesson) {
    if (!explorer?.active || explorer.node !== speakFor) speakFor = null; // the user has moved on
    else if (speakFor.review) { speakFor = null; judgeOwnMove(); return; }
  }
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
  $('first').disabled = $('prev').disabled = !lesson && !exploring && ply === 0;
  $('next').disabled = lesson ? lesson.index === lesson.steps.length - 1 : exploring ? explorer.index === explorer.nodes.length : !game || ply === game.moves.length;
  if (study && !lesson && !explorer.index) $('first').disabled = $('prev').disabled = true;
  $('suggest').disabled = !review || Boolean(lesson);
  $('play').disabled = Boolean(lesson) || ($('next').disabled && !timer);
  $('last').disabled = !game || (study && $('next').disabled) || (!exploring && ply === game.moves.length);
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
  $('next-error').textContent = ply ? 'Next mistake' : 'First mistake';
  $('next-error').disabled = !review.moves.some((m, i) => i >= ply && isError(m.cls));
}

// Best move first: dark and bold, then lighter and thinner.
const RANKS = [
  { color: '#4a3db0', width: 1.15, opacity: 0.94 },
  { color: '#9a78f2', width: 0.8, opacity: 0.8 },
  { color: '#9a78f2', width: 0.6, opacity: 0.5 },
];

/** The engine's candidate moves for the position on the board. */
function suggestions() {
  if (!review || lesson) return [];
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
  return reply ? [{ from: reply.from, to: reply.to, color: '#ff7d74' }] : [];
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

/** A player's picture, or their initial. Built once per game, so stepping through moves doesn't reload it. */
function portrait(side) {
  const info = game?.ratings?.[side];
  if (!info) return null;
  const kept = game.portraits ??= {};
  const initial = () => h('span', { class: 'portrait' }, playerName(side)[0].toUpperCase());
  return kept[side] ??= info.picture ? h('img', {
    class: 'portrait', alt: '', referrerPolicy: 'no-referrer', src: info.picture,
    onerror: (e) => { kept[side] = initial(); e.target.replaceWith(kept[side]); },
  }) : initial();
}

function renderPlayers() {
  const headers = game?.headers || {};
  for (const [id, color] of [['player-top', board.flipped ? 'w' : 'b'], ['player-bottom', board.flipped ? 'b' : 'w']]) {
    const side = color === 'w' ? 'White' : 'Black';
    const known = (v) => v && v !== '?' && v;
    const kind = gameKind(headers);
    const now = game?.ratings?.[side]?.ratings?.[kind]?.now;
    const clock = game?.moves.slice(0, ply).findLast((m) => m.color === color)?.clock;
    $(id).replaceChildren(
      h('span', { class: `swatch ${color}` }),
      ...[portrait(side)].filter(Boolean),
      h('span', { class: 'name' }, known(headers[side]) || side),
      ...(known(headers[`${side}Elo`]) ? [h('span', { class: 'rating', title: 'Rating in this game' }, `(${headers[`${side}Elo`]})`)] : []),
      ...(now ? [h('span', { class: 'rating-now', title: `Current ${playedOn(headers).label} ${kind} rating` }, `${now} ${kind} now`)] : []),
      capturedPieces(color, playedMoves(), currentFen()),
      ...(clock ? [h('span', { class: 'clock' }, clock.replace(/^0:/, ''))] : []),
    );
  }
}

function playedMoves() {
  if (!game) return [];
  if (lesson) return [...lesson.base, ...lesson.steps[lesson.index].line];
  if (explorer?.active) {
    return [...game.moves.slice(0, explorer.base), ...explorer.nodes.slice(0, explorer.index - (explorer.showBest && explorer.index ? 1 : 0)).map((n) => n.move)];
  }
  return game.moves.slice(0, showBest ? ply - 1 : ply);
}

const currentFen = () => playedMoves().at(-1)?.after || game?.startFen || START;

function renderFeedback(m) {
  const box = $('feedback');
  if (!m) {
    const held = box.dataset.ply === '0' ? box.scrollTop : 0; // progress updates shouldn't move the page
    box.dataset.ply = '0';
    if (fair) box.replaceChildren(...fairPlayCard());
    else box.replaceChildren(summary(), h('p', { class: 'tip' }, 'Move any piece on the board to try your own idea.'));
    box.scrollTop = held;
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
      m.reply.moves.length ? engineLine(ply, m.reply.moves, m.score) : null,
    );
    if (showBest) parts.push(
      h('h3', {}, `What to play instead: ${m.best.san[0]}`), h('p', {}, m.instead),
      engineLine(ply - 1, m.best.moves, review.scores[ply - 1]),
      suggestionRow('Best move first, then other good choices:'),
    );
  } else {
    const ahead = readLine(m.after, review.results[ply]?.[0]?.pv).moves;
    parts.push(h('p', {}, m.why.join(' ')), suggesting ? suggestionRow(`Best moves for ${m.color === 'w' ? 'Black' : 'White'} now:`) : null,
      ...(suggesting && ahead.length ? [h('p', { class: 'tip' }, 'The engine\'s line from here. Press a move to follow it or try your own:'), engineLine(ply, ahead, m.score)] : []));
  }
  const best = m.best.san[0];
  parts.push(h('div', { class: 'actions' },
    bad && whyBadButton(m, review.scores[ply - 1], game.moves.slice(0, ply - 1)),
    bad && h('button', { class: 'secondary', onclick: () => { showBest = !showBest; render(); } },
      showBest ? 'Hide best move' : 'Show best move'),
    best && m.cls !== 'forced' && (!bad || showBest) && whyButton(best, gameContext),
    h('button', { class: 'secondary', onclick: () => explore(ply - 1) }, 'Try a different move'),
    fair && h('button', { class: 'secondary', onclick: () => goTo(0) }, 'Back to fair play check')));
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
    () => startLesson(`Why ${m.san} is ${label}`, buildMistake(m, before), base, 1));
}

/** Explains the user's own move when it is sound but not the engine's first choice. */
const whyGoodButton = (m, best) => lessonButton(`Why ${m.san} ${CLASSES[m.cls].phrase}`, () => explainOwn(m, best));

function explainOwn(m, rival) {
  const { prev, base } = explorer.lessonContext();
  const { phrase } = CLASSES[m.cls];
  startLesson(`Why ${m.san} ${phrase}`, buildLesson({
    fen: m.before, lines: [{ pv: [m.uci, ...m.reply.ucis] }], score: m.score, prev, verdict: phrase, rival,
  }), base);
}

let speakFor = null; // the user's own move that the voice should judge once the engine is done

/** Says why the move the user just tried instead of the engine's is good or bad. */
function judgeOwnMove() {
  const { node, plan, departure, index } = explorer;
  const m = node.review;
  const best = explorer.best();
  const planned = plan && departure === index - 1 && plan[departure];
  const score = planned && explorer.scoreOf(departure, planned.uci);
  const rival = score ? { ...planned, score } : null;
  if (isError(m.cls)) {
    const { score: before, base } = explorer.lessonContext();
    startLesson(`Why ${m.san} ${CLASSES[m.cls].phrase}`, buildMistake(m, before, rival), base, 1);
  } else explainOwn(m, best && best.uci !== m.uci ? rival || best : null);
}

function lessonButton(text, onclick) {
  const button = h('button', { class: 'secondary accent why', onclick });
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.500L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/></svg>';
  button.append(text);
  return button;
}

/** `own` is how many moves at the start of the walkthrough are the player's rather than the engine's. */
function startLesson(title, steps, base, own = 0) {
  setPlaying(false);
  lesson = { title, steps, index: 0, base, own, paused: false };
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
    h('p', { class: 'tip' }, 'Think another move is better? Play it on the board at any step.'),
    all.length ? sound : null,
    !muted && (!all.length || voice.silent)
      && h('p', { class: 'tip' }, 'No sound is coming from this browser window. Open the page in Chrome or Safari to hear it.'),
    h('div', { class: 'actions' },
      h('button', { class: 'secondary accent', onclick: toggleLesson }, ended ? 'Play again' : paused ? 'Resume' : 'Pause'),
      h('button', { class: 'secondary', onclick: closeLesson }, 'Close')),
  ].filter(Boolean));
}

function explore(base, moves, options) {
  setPlaying(false);
  showBest = false;
  explorer.open(base, moves, options);
}

const scoreChip = (score) => h('span', { class: `score${score && winChance(score, 'w') < 50 ? ' black' : ''}` },
  score ? formatScore(score) : '...');

/** How the user's line compares with the game, in plain words. */
function comparison(mine, actual, color, other = 'the game move') {
  const gap = winChance(mine, color) - winChance(actual, color);
  const side = color === 'w' ? 'White' : 'Black';
  if (Math.abs(gap) < 2) return `About the same for ${side} as ${other}.`;
  const size = Math.abs(gap) < 7 ? 'A little' : Math.abs(gap) < 20 ? 'Clearly' : 'Much';
  return `${size} ${gap > 0 ? 'better' : 'worse'} for ${side} than ${other}.`;
}

function renderExplorer() {
  const box = $('feedback');
  const { node, nodes, index, base, plan, departure } = explorer;
  const following = plan && departure < 0; // still on the line the engine suggested
  const planned = plan && node && departure === index - 1 ? plan[departure] : null; // what the engine had here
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
      h('p', {}, following
        ? `The engine plays ${plan[0].san} here. Press next to follow its line, or move a ${side.toLowerCase()} piece to test your own idea.`
        : played
        ? `In the game, ${side} played ${played.san}. Move a ${side.toLowerCase()} piece on the board to see what happens instead.`
        : `Move a ${side.toLowerCase()} piece on the board to carry on from here.`));
    if (bestCard) parts.push(bestCard);
    if (suggesting && !guide) parts.push(suggestionRow(`Best moves for ${side}:`));
  } else if (node) {
    const done = node.review;
    parts.push(h('div', { class: `verdict ${done?.cls || ''}` }, done ? badge(done.cls) : null,
      h('h2', {}, done ? `${node.move.san} ${CLASSES[done.cls].phrase}` : `Checking ${node.move.san}`)));
    const wholeLine = [h('h3', {}, following ? 'The engine\'s line' : 'Your line'),
      moveLine(nodes.map((n) => n.move), index - 1, (i) => explorer.go(i + 1))];
    if (following) parts.push(...wholeLine, speakLine(base, plan.slice(explorer.planFrom), explorer.scoreAt(explorer.planFrom), plan.slice(0, explorer.planFrom)));
    if (done) {
      const bad = isError(done.cls);
      parts.push(bad && h('h3', {}, 'Why it\'s bad'), h('p', { class: 'reason' }, done.why.join(' ')),
        bad && done.reply.moves.length > 0 && h('p', { class: 'tip' }, 'The red arrow shows the reply that punishes it.'));
    }
    if (planned) {
      const score = explorer.scoreOf(departure, planned.uci);
      parts.push(h('div', { class: 'compare' },
        h('div', {}, h('small', {}, 'Engine\'s move'), h('b', {}, planned.san), score && scoreChip(score)),
        h('div', { class: 'mine' }, h('small', {}, 'Your move'), h('b', {}, node.move.san), scoreChip(node.score))));
      if (done) {
        const text = best?.uci === node.move.uci ? 'On a closer look, the engine likes your move best.'
          : score && comparison(node.score, score, node.move.color, `the engine's ${planned.san}`);
        if (text) parts.push(h('p', { class: 'gap' }, text));
      }
    } else if (following && plan[index]) {
      parts.push(h('p', { class: 'gap' }, `Next, the engine plays ${plan[index].san}. Or move a ${side.toLowerCase()} piece to test your own idea.`));
    } else if (played && !plan) {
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
    // Once the user goes their own way, show where the engine thinks that leads.
    const ahead = done && !following && suggesting && !guide ? readLine(explorer.fen, node.lines?.[0]?.pv).moves : [];
    if (ahead.length) {
      parts.push(h('p', { class: 'tip' }, isError(done.cls) ? 'How the engine would punish it:' : 'How the engine would carry on:'),
        engineLine(base, ahead, node.score, nodes.slice(0, index).map((n) => n.move)));
    }
    if (!following) parts.push(...wholeLine);
  }
  if (guide && !node) parts.push(guideCard(mine));
  const bad = node?.review && isError(node.review.cls);
  parts.push(h('div', { class: 'actions' },
    bad && !explorer.showBest && whyBadButton(node.review, explorer.lessonContext().score, explorer.lessonContext().base),
    reveal && !following && !(guide && !node) && h('button', { class: `secondary${bad ? '' : ' accent'}`, onclick: () => explorer.toggleBest() },
      explorer.showBest ? 'Hide best move' : 'Show best move'),
    reveal && explorer.showBest && h('button', { class: 'secondary', onclick: () => explorer.playBest() }, `Play ${best.san}`),
    node?.review && !bad && reveal && !explorer.showBest && node.review.cls !== 'forced'
      && whyGoodButton(node.review, best),
    best && (explorer.showBest || (node && !reveal)) && whyButton(best.san, () => explorer.lessonContext()),
    plan && !following && h('button', { class: 'secondary', onclick: () => explorer.resumePlan() }, 'Back to the engine\'s line'),
    reply && !guide && !following && !suggesting && h('button', { class: 'secondary', onclick: () => explorer.play(reply.from, reply.to, reply.promotion) },
      `Play best reply: ${reply.san}`),
    node && !planned && h('button', { class: 'secondary', onclick: () => explorer.go(index - 1) }, following ? `Replace ${node.move.san}` : 'Undo'),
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

/** Moves in a row, numbered. Pressing one calls onPick with its place in the row. */
function moveLine(moves, on, onPick) {
  return h('div', { class: 'line' }, ...moves.map((m, i) => {
    const label = m.color === 'w' || i === 0
      ? h('span', { class: 'num' }, `${m.before.split(' ')[5]}${m.color === 'w' ? '.' : '...'}`) : null;
    return h('span', { class: 'pair' }, label, h('button', {
      class: i === on ? 'on' : '', title: 'Show on the board', onclick: () => onPick(i),
    }, m.san));
  }));
}

/** A line the engine suggests after `base` game moves and any `played` ones. Following it leaves room to try other moves. */
function engineLine(base, moves, score, played = []) {
  const shown = moves.slice(0, 8);
  return h('div', {},
    moveLine(shown, -1, (i) => explore(base, [...played, ...shown], { index: played.length + i + 1, planned: true, from: played.length })),
    speakLine(base, shown, score, played));
}

/** Button that has the voice talk through a line, move by move. */
function speakLine(base, moves, score, played = []) {
  if (!moves.length) return null;
  const before = [...game.moves.slice(0, base), ...played];
  const button = lessonButton('Explain this line', () => startLesson('The engine\'s line',
    buildSequence({ fen: moves[0].before, moves, score: score || lastScore, prev: before.at(-1) }), before));
  button.classList.add('speak-line');
  return button;
}

const playerName = (side) => {
  const v = game.headers[side];
  return v && v !== '?' ? v : side;
};
const accuracyCell = (s) => h('td', {}, h('span', {}, s.accuracy === null ? '-' : s.accuracy.toFixed(1)));

const PHASE_ICONS = { opening: 'openings', middle: 'middle', end: 'king' };

/** How well each player did in the opening, middlegame and endgame. Pressing a name goes to where that part begins. */
function phaseRows() {
  const cell = (value) => {
    if (value === null) return h('td', { class: 'zero' }, '-');
    const bar = h('i', {});
    bar.style.width = `${Math.round(value)}%`;
    return h('td', {}, `${Math.round(value)}%`, h('span', { class: `meter ${value < 60 ? 'low' : ''}` }, bar));
  };
  return Object.entries(PHASES).filter(([p]) => review.phases.includes(p)).map(([p, label]) => h('tr', { class: 'phase' },
    h('th', {}, h('button', { title: `Go to the ${label.toLowerCase()}`, onclick: () => goTo(review.phases.indexOf(p) + 1) }, label)),
    cell(review.stats.w.phases[p]), h('th', { class: 'icon-col' }, icon(PHASE_ICONS[p])), cell(review.stats.b.phases[p])));
}

function summary() {
  const name = playerName;
  const { w, b } = review.stats;
  const cell = (n, cls) => h('td', { class: n ? cls : 'zero' }, String(n));
  const who = (side) => h('th', { class: 'num-col who', title: name(side) }, name(side));
  return h('div', { class: 'summary' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}), who('White'), h('th', { class: 'icon-col' }), who('Black'))),
    h('tbody', {},
      h('tr', { class: 'accuracy' }, h('th', {}, 'Accuracy'), accuracyCell(w), h('th', {}), accuracyCell(b)),
      ...phaseRows(),
      h('tr', { class: 'check' }, h('td', { colSpan: 4 }, h('button', { class: 'secondary accent', onclick: openFairPlay }, 'Fair play check'))),
      ...Object.entries(CLASSES)
        .filter(([k]) => k !== 'forced' || w.counts.forced + b.counts.forced)
        .map(([k, c]) => h('tr', {}, h('th', {}, c.label), cell(w.counts[k], k),
          h('th', { class: 'icon-col' }, badge(k)), cell(b.counts[k], k))),
      ...ratingRows())));
}

// ---------- Fair play check ----------

const SIDES = { White: 'w', Black: 'b' };
const RECENT = 10;

function openFairPlay() {
  fair = { compare: {} };
  $('feedback').scrollTop = 0;
  render();
}

function closeFairPlay() {
  for (const run of Object.values(fair?.compare || {})) run.stop?.();
  fair = null;
}

const playerInfo = (side) => ({ rating: game.headers[`${side}Elo`], chesscom: Boolean(chesscomPlayers(game.headers)[side]) });
const share = (x) => `${Math.round(100 * x)}%`;
const levelChip = (level) => h('span', { class: `level ${level}` }, LEVELS[level]);

function fairPlayCard() {
  const found = Object.fromEntries(Object.entries(SIDES).map(([side, color]) =>
    [side, assess(evidence(review, color, game.headers.TimeControl), playerInfo(side))]));
  const row = (label, value, title = '') => h('tr', { title }, h('th', {}, label), ...Object.keys(SIDES).map((side) => {
    const text = value(found[side]);
    return h('td', { class: text ? '' : 'zero' }, text || '-');
  }));
  const known = playedOn(game.headers)?.players || {};
  const busy = Object.values(fair.compare).some((c) => c.stop);

  return [
    h('div', { class: 'summary fair' }, h('h2', {}, 'Fair play check'), h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}), ...Object.keys(SIDES).map((side) => h('th', { class: 'num-col who', title: playerName(side) }, playerName(side))))),
      h('tbody', {},
        h('tr', { class: 'accuracy' }, h('th', {}, 'Accuracy'), accuracyCell(review.stats.w), accuracyCell(review.stats.b)),
        h('tr', {}, h('th', {}, 'Result'), ...Object.keys(SIDES).map((side) => h('td', {}, levelChip(found[side].level)))),
        row('Matched the engine', (f) => f.rate !== undefined && share(f.rate), 'How often they chose the engine\'s top move, when there was a real choice'),
        row('Typical at their rating', (f) => f.usual && share(f.usual.rate)),
        row('Chances lost per move', (f) => f.loss !== undefined && `${f.loss.toFixed(1)}%`),
        row('Hard moves found', (f) => (f.hard ? `${f.found.length} of ${f.hard}` : ''), 'Positions where only one move was good'),
        row('Thinking time', (f) => (f.even === null || f.even === undefined ? '' : f.even ? 'Very even' : 'Varied')),
        row('Moves that counted', (f) => String(f.moves), 'Leaves out opening theory, forced moves, simple captures and positions already won or lost')))),
    ...Object.keys(SIDES).flatMap((side) => {
      const f = found[side];
      const hard = f.found.length > 0 && h('div', { class: 'line' }, 'Hard moves found: ',
        ...f.found.map((m) => h('button', { title: 'Show on the board', onclick: () => goTo(m.ply) }, m.san)));
      const few = f.level === 'few' && `Only ${f.moves} of their moves counted, which is too few to judge.`;
      const unrated = !f.known && f.level !== 'few' && 'No rating in this PGN, so they were compared with a strong club player.';
      if (!few && !unrated && !f.reasons.length && !hard) return [];
      return [h('h3', {}, playerName(side)), ...[...f.reasons, few, unrated].filter(Boolean).map((text) => h('p', {}, text)), hard].filter(Boolean);
    }),
    h('p', { class: 'tip note' }, 'This can\'t prove cheating. Honest players sometimes have a brilliant game, and careful cheating can look normal. If you\'re worried, report the game on the site where it was played rather than accusing anyone.'),
    h('h3', {}, 'Compare with their recent games'),
    ...(Object.keys(known).length ? [
      h('p', {}, `One game says little. This analyzes up to ${RECENT} recent rated games and shows whether this one is unusual for them. It usually takes under a minute on a computer, longer on a phone.`),
      ...Object.keys(known).map((side) => comparisonCard(side, known[side], busy)),
    ] : [h('p', {}, 'This needs a game from Chess.com or Lichess, so their other games can be looked up.')]),
    h('div', { class: 'actions' }, h('button', { class: 'secondary', onclick: () => { closeFairPlay(); render(); } }, 'Back to summary')),
  ];
}

function comparisonCard(side, name, busy) {
  const run = fair.compare[side];
  const start = (label) => h('button', { class: 'secondary', disabled: busy, onclick: () => compareRecent(side, name) }, label);
  if (!run) return h('div', { class: 'recent' }, start(`Check ${name}'s recent games`));
  if (run.stop) return h('div', { class: 'recent' }, h('p', { role: 'status' }, `${name}: ${run.status}`),
    h('button', { class: 'secondary', onclick: () => { run.stop(); delete fair.compare[side]; render(); } }, 'Stop'));
  if (run.error) return h('div', { class: 'recent' }, h('p', {}, `${name}: ${run.error}`), start('Try again'));
  const { compared: c, overall, accuracy, count, high } = run;
  const line = (label, now, usual) => h('tr', {}, h('th', {}, label), h('td', {}, now), h('td', {}, usual));
  const verdict = {
    normal: `This game is in line with how ${name} usually plays.`,
    look: `This game is clearly stronger than ${name}'s recent games.`,
    unusual: `This game is far stronger than ${name}'s recent games.`,
  }[c.level];
  return h('div', { class: 'recent' }, h('div', { class: 'summary' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, name), h('th', { class: 'num-col' }, 'This game'), h('th', { class: 'num-col' }, `Last ${count}`))),
    h('tbody', {}, line('Accuracy', accuracy.here.toFixed(1), accuracy.usual.toFixed(1)),
      line('Matched the engine', share(c.here), share(c.usual)),
      line('Chances lost per move', `${c.lossHere.toFixed(1)}%`, `${c.lossUsual.toFixed(1)}%`)))),
  h('p', {}, verdict),
  h('p', {}, 'Recent games together: ', levelChip(overall.level), high ? ` ${high} of ${count} stood out on ${high === 1 ? 'its' : 'their'} own.` : ''),
  h('p', { class: 'tip' }, 'Every game here, including this one, was measured at Fast depth, so numbers can differ slightly from the table above.'));
}

/** Analyses a player's recent games the same way as this one, then compares them. */
async function compareRecent(side, name) {
  const mine = fair;
  const target = game;
  const control = new AbortController();
  let engines = null;
  const run = { status: 'finding recent games', stop: () => { control.abort(); engines?.destroy(); } };
  mine.compare[side] = run;
  const current = () => fair === mine && mine.compare[side] === run;
  const show = () => { if (!ply && !explorer.active && !lesson) render(); }; // the check is only on screen at the start
  const finish = (result) => { if (current()) { mine.compare[side] = result; show(); } };
  render();
  try {
    const kind = gameKind(target.headers);
    const { site } = playedOn(target.headers);
    const pgns = await recentFrom(site, name, { kind, skip: target.headers.Link || target.headers.Site, count: RECENT, signal: control.signal });
    const others = pgns.flatMap((pgn) => { try { return [parseGame(pgn)]; } catch { return []; } });
    if (!others.length) { finish({ error: `no other recent rated ${kind || ''} games to compare with.`.replace('  ', ' ') }); return; }
    const all = [target, ...others].map((g) => {
      const jobs = buildJobs(g);
      return { g, jobs, results: jobs.map(() => []) };
    });
    const pending = all.flatMap((a) => a.jobs.map((job, i) => ({ ...job, save: (lines) => { a.results[i] = lines; } })))
      .filter((job) => !terminalScore(job.fen));
    if (!current()) return;
    engines = new EnginePool();
    let done = 0;
    await engines.run(pending, LIMITS.fast, (i, lines) => {
      pending[i].save(lines);
      const percent = Math.floor((100 * ++done) / pending.length);
      const status = `analyzing ${others.length} games, ${percent}% done`;
      if (current() && status !== run.status) { run.status = status; show(); }
    });
    if (!current()) return;
    const [here, ...rest] = all.map(({ g, results }) => {
      const reviewed = reviewGame(g, results, book);
      const color = g === target ? SIDES[side] : g.headers.White.toLowerCase() === name.toLowerCase() ? 'w' : 'b';
      return { accuracy: reviewed.stats[color].accuracy, moves: evidence(reviewed, color, g.headers.TimeControl), rating: Number(g.headers[color === 'w' ? 'WhiteElo' : 'BlackElo']) };
    });
    const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;
    const compared = compareGames(here.moves, rest.map((r) => r.moves));
    if (!compared) { finish({ error: 'too few moves counted to make a fair comparison.' }); return; }
    const judge = (r) => assess(r.moves, { rating: r.rating, chesscom: site === 'chesscom' });
    finish({
      compared, count: rest.length,
      accuracy: { here: here.accuracy, usual: average(rest.map((r) => r.accuracy)) },
      overall: assess(rest.flatMap((r) => r.moves), { rating: average(rest.map((r) => r.rating)), chesscom: site === 'chesscom' }),
      high: rest.filter((r) => ['look', 'unusual'].includes(judge(r).level)).length,
    });
  } catch (e) {
    if (!control.signal.aborted) { console.error(e); finish({ error: 'their recent games could not be checked just now.' }); }
  } finally {
    engines?.destroy();
  }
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
  let phase = null;
  review.moves.forEach((m, i) => {
    if (m.color === 'w' || !rows.length) {
      if (review.phases[i] !== phase && !study) rows.push(h('li', { class: 'part' }, PHASES[phase = review.phases[i]]));
      rows.push(h('li', {}, h('span', { class: 'n' }, `${m.number}.`)));
      if (m.color === 'b') rows.at(-1).append(h('span', {}, '...'));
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
  showBest = false;
  ply = Math.max(0, Math.min(game.moves.length, n));
  render();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $('feedback').animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
}

function step(delta) {
  if (lesson) { stepLesson(delta); return; }
  if (explorer?.active) {
    if (explorer.index + delta < 0) leaveExplorer();
    else if (explorer.index + delta <= explorer.nodes.length) explorer.go(explorer.index + delta);
    return;
  }
  goTo(ply + delta);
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
  if (!review) return [];
  return new Chess(currentFen()).moves({ square, verbose: true });
}

/** Ends a walkthrough but keeps its position, so the user can carry on from there with their own move. */
function leaveLessonAt() {
  const { base: before, steps, index, own } = lesson;
  const { line } = steps[index];
  const longest = steps.map((s) => s.line).reduce((a, b) => (b.length > a.length ? b : a));
  const planned = line.length >= own && line.every((m, i) => m.uci === longest[i].uci);
  const all = [...before, ...(planned ? longest : line)];
  const now = before.length + line.length;
  let base = 0;
  while (base < now && game.moves[base]?.uci === all[base].uci) base++;
  endLesson();
  explore(base, all.slice(base), { index: now - base, planned, from: Math.max(0, before.length + own - base) });
}

function playMove(from, to, promotion) {
  setPlaying(false);
  const suggested = Boolean(lesson || (explorer.active && explorer.plan));
  if (lesson) leaveLessonAt();
  if (!explorer.active) {
    const at = showBest ? ply - 1 : ply;
    const next = game.moves[at];
    if (next && next.from === from && next.to === to && next.promotion === promotion) {
      goTo(at + 1); // the move from the game itself
      return;
    }
    explore(at);
  }
  // With the best move on show, the board is one step back, so play from there.
  if (explorer.active && explorer.showBest && explorer.index) explorer.index--;
  explorer.play(from, to, promotion);
  // Their own idea against the engine's: the voice answers. Following the engine's line stays quiet.
  if (suggested && !muted && !(explorer.plan && explorer.departure < 0)) speakFor = explorer.node;
}

board.enableMoves(legalMoves, playMove);
voice.onVoicesChanged(() => { if (lesson) render(); });
window.addEventListener('pagehide', voice.stop);

// ---------- Events ----------

$('import').addEventListener('submit', start);
$('finder').addEventListener('submit', findOnline);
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
$('new-game').addEventListener('click', () => { const player = cameFrom; reset(); if (player) openPlayer(player); });
// Following this link would reload the page and lose the review.
$('nav-review').addEventListener('click', (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  if (study) history.pushState(null, '', 'review.html');
  if (study || !$('player-games').hidden) reset();
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#openings') studyOpenings();
  else if (location.hash.startsWith(SHARED)) openShared();
  else if (study) reset();
});
$('share').addEventListener('click', openShare);
$('share-box').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }); // the area around it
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
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('textarea, input, select') || $('share-box').open) return;
  const action = {
    ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => goTo(0), End: () => goTo(Infinity),
    f: flip, a: toggleSuggestions, Escape: () => (lesson ? closeLesson() : explorer?.active && leaveExplorer()),
  }[e.key];
  if (action) { e.preventDefault(); if (!'fa'.includes(e.key)) setPlaying(false); action(); }
  else if (e.key === ' ' && !e.target.matches('button')) { e.preventDefault(); if (lesson) toggleLesson(); else if (!$('next').disabled || timer) setPlaying(!timer); }
});

renderSaved();
render();

// A finished live game hands its PGN over to be reviewed right away.
if (location.hash === '#openings') studyOpenings();
if (location.hash.startsWith(SHARED)) openShared();
const handedOver = sessionStorage.getItem('review-pgn');
if (handedOver) {
  const fairFirst = sessionStorage.getItem('review-fair');
  sessionStorage.removeItem('review-pgn');
  sessionStorage.removeItem('review-fair');
  $('pgn').value = handedOver;
  startReview(handedOver, sessionStorage.getItem('review-side') || 'w').then(() => { if (fairFirst && review && !ply) openFairPlay(); });
}

// The Games page links to a game by name, and for endings to the move where the ending begins.
const link = new URLSearchParams(location.search);
if (link.has('game')) openLibraryGame(link.get('game'), link.get('side') === 'b' ? 'b' : 'w', Number(link.get('ply')) || 0);

async function openLibraryGame(id, side, at) {
  try {
    const shelf = /^[a-z0-9-]*-([0-9a-f])[0-9a-f]{4}$/.exec(id)?.[1];
    const response = shelf && await fetch(`games/${shelf}.json`);
    const found = response?.ok && (await response.json())[id];
    if (!found) throw new Error('This game is not in the library.');
    const [White, Black, year, Result, Event, Round, WhiteElo, BlackElo, moves] = found;
    const headers = { Event, Date: `${year}.??.??`, Round: Round || '?', White, Black, Result, ...(WhiteElo && { WhiteElo }), ...(BlackElo && { BlackElo }) };
    const pgn = `${Object.entries(headers).map(([k, v]) => `[${k} "${v}"]`).join('\n')}\n\n${moves} ${Result}`;
    $('pgn').value = pgn;
    await startReview(pgn, side);
    if (at && review) goTo(at);
  } catch (e) {
    $('error').textContent = e.message;
  }
}

// So does the search box on the home page.
const toFind = sessionStorage.getItem('review-find');
if (toFind) {
  sessionStorage.removeItem('review-find');
  $('find').value = toFind;
  $('finder').requestSubmit();
}
