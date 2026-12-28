// The game screen: play a friend by link, or the computer. The engine loads only for games against the computer.
import { Board } from './board.js';
import { shapeMove } from './review.js';
import { addSounds, play as playSound } from './sound.js';
import { ComputerGame, RATINGS } from './computer.js';
import { clearGames, describePast, keepGame, pastGames, tally } from './history.js';
import { CoachPanel } from './coach-panel.js';
import { MoveRater } from './engine.js';
import { PRACTICE, practiceFor } from './practice.js';
import { capturedPieces, copyButton, h, hasShareMenu, icon, notation } from './ui.js';
import { Chess } from './vendor/chess.js';

const $ = (id) => document.getElementById(id);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FAIR_NOTE = 'For fair play, both players see when someone leaves the page during the game.';
const TIMES = [
  [1, 0, '1 min'], [1, 1, '1 + 1'], [2, 1, '2 + 1'], [3, 0, '3 min'],
  [3, 2, '3 + 2'], [5, 0, '5 min'], [5, 1, '5 + 1'], [5, 5, '5 + 5'],
  [10, 0, '10 min'], [10, 5, '10 + 5'], [15, 10, '15 + 10'], [20, 0, '20 min'],
  [30, 0, '30 min'], [30, 20, '30 + 20'], [60, 0, '60 min'], [0, 0, 'No clock'],
];

const board = new Board($('board'));
addSounds(board, document.querySelector('.panel-head'));
const query = new URLSearchParams(location.search);
const gameId = query.get('g');
let computer = null; // the game against the computer, if that is what this is
let coach = null; // helps on your turn, in games against the computer only
let token = null;
let state = null; // latest update from the server
let receivedAt = 0;
let moves = []; // the server's moves with board details
let viewing = null; // ply being looked at, or null for the live position
let pending = null; // our own move, shown before the server confirms it
let confirmResign = false;
let error = '';

const storage = {
  get(area, key) { try { return area.getItem(key); } catch { return null; } },
  set(area, key, value) { try { area.setItem(key, value); } catch { /* private mode */ } },
};
const myName = () => storage.get(localStorage, 'name') || '';

async function api(path, body) {
  let response;
  try {
    response = await fetch(`/api/${path}`, body && {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

const timeLabel = (time) => {
  if (!time) return 'no clock';
  const minutes = time.initial / 60000;
  return time.increment ? `${minutes} + ${time.increment / 1000}` : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} each`;
};

// ---------- Before the game ----------

function choices(legend, name, options, chosen) {
  return h('fieldset', { class: `depth ${options.length > 3 ? 'grid' : ''}` }, h('legend', {}, legend),
    ...options.map(([value, label, picture]) => h('label', {},
      h('input', { type: 'radio', name, value, checked: value === chosen }), h('span', {}, picture && icon(picture), label))));
}

function nameField() {
  return h('label', { class: 'field' }, 'Your name',
    h('input', { type: 'text', name: 'name', maxLength: 24, value: myName(), placeholder: 'Guest', autocomplete: 'nickname' }));
}

/** Runs a form's action once at a time and shows anything that goes wrong under it. */
function form(action, ...children) {
  const problem = h('p', { class: 'error' });
  problem.setAttribute('role', 'alert');
  const el = h('form', { class: 'lobby' }, ...children.slice(0, -1), problem, children.at(-1));
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = el.querySelector('[type=submit]');
    button.disabled = true;
    problem.textContent = '';
    const data = new FormData(el);
    if (data.has('name')) storage.set(localStorage, 'name', data.get('name').trim());
    try {
      await action(data);
    } catch (err) {
      problem.textContent = err.message;
    }
    button.disabled = false;
  });
  return el;
}

/** Friend or computer, at the top of the lobby. */
function opponents(current) {
  const link = (key, href, label) => {
    const a = h('a', { href }, icon(key), label);
    if (key === current) a.setAttribute('aria-current', 'page');
    return a;
  };
  const nav = h('nav', { class: 'tabs' }, link('friend', 'play.html', 'A friend'), link('computer', 'play.html?computer', 'The computer'));
  nav.setAttribute('aria-label', 'Opponent');
  return nav;
}

const KINDS = {
  friend: { address: 'play.html', heading: 'Your games with friends', none: 'No games with friends yet. Finished games are listed here.' },
  computer: { address: 'play.html?computer', heading: 'Your games against the computer', none: 'No games against the computer yet. Finished games are listed here.' },
};
const historyAddress = (kind) => `${KINDS[kind].address}${kind === 'friend' ? '?' : '&'}history`;

/** Start a game, or look at the finished ones. Each kind of opponent has its own history. */
function pages(kind, current) {
  const link = (key, href, label) => {
    const a = h('a', { href }, label);
    if (key === current) a.setAttribute('aria-current', 'page');
    return a;
  };
  const nav = h('nav', { class: 'switch' }, link('new', KINDS[kind].address, 'New game'), link('history', historyAddress(kind), 'Game history'));
  nav.setAttribute('aria-label', 'New game or history');
  return nav;
}

function showHistory(kind, clearing = false) {
  const games = pastGames(kind);
  const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const row = (g) => h('li', {}, h('button', { class: 'pick', onclick: () => openReview(g.pgn, g.side) },
    h('span', { class: `swatch ${g.side}`, title: g.side === 'w' ? 'Played White' : 'Played Black' }),
    h('b', {}, g.opponent),
    h('em', { class: g.outcome }, g.outcome),
    h('span', {}, [g.reason, `${g.moves} ${g.moves === 1 ? 'move' : 'moves'}`, day(g.ended), g.opening].filter(Boolean).join(', '))));
  document.title = `${KINDS[kind].heading} - Rookwise`;
  $('view').replaceChildren(h('div', { class: 'lobby history' },
    opponents(kind),
    pages(kind, 'history'),
    h('h2', {}, KINDS[kind].heading),
    h('p', {}, games.length ? `${tally(games)}. Pick one to review it.` : KINDS[kind].none),
    games.length > 0 && h('ul', { class: 'games' }, ...games.map(row)),
    games.length > 0 && h('p', { class: 'small' }, 'Kept only in this browser, up to 100 games.'),
    games.length > 0 && h('div', { class: 'actions' }, ...(clearing ? [
      h('button', { class: 'secondary danger', type: 'button', onclick: () => { clearGames(kind); showHistory(kind); } }, `Delete ${games.length === 1 ? 'this game' : `all ${games.length} games`}`),
      h('button', { class: 'secondary', type: 'button', onclick: () => showHistory(kind) }, 'Keep them'),
    ] : [h('button', { class: 'secondary', type: 'button', onclick: () => showHistory(kind, true) }, 'Clear history')]))));
}

/** The usual name for a game this long, which is also its icon. */
const pace = (minutes) => (!minutes ? 'noclock' : minutes < 3 ? 'bullet' : minutes < 10 ? 'blitz' : minutes < 30 ? 'rapid' : 'classical');

function timeChoices(usual) {
  const wanted = query.get('time');
  const options = TIMES.map(([m, i, label]) => [`${m}+${i}`, label, pace(m)]);
  return choices('Time for each player', 'time', options, options.some(([value]) => value === wanted) ? wanted : usual);
}
const colorChoices = (side = 'random') => choices('You play', 'color', [['w', 'White', 'white'], ['random', 'Random', 'random'], ['b', 'Black', 'black']], side);

// ---------- Against the computer ----------

const LEVEL_NAMES = [[700, 'New to chess'], [1000, 'Beginner'], [1300, 'Casual player'], [1600, 'Improving player'], [1900, 'Club player'], [Infinity, 'Strong club player']];

function levelPicker() {
  const { from, to, step: by } = RATINGS;
  const slider = h('input', { type: 'range', name: 'rating', id: 'rating', min: from, max: to, step: by, value: storage.get(localStorage, 'computer-rating') || 800 });
  const number = h('b', {});
  const name = h('span', {});
  const less = h('button', { type: 'button', class: 'secondary', onclick: () => move(-by) }, '\u2212');
  const more = h('button', { type: 'button', class: 'secondary', onclick: () => move(by) }, '+');
  less.setAttribute('aria-label', 'Lower level');
  more.setAttribute('aria-label', 'Higher level');
  const show = () => {
    const value = Number(slider.value);
    number.textContent = value;
    name.textContent = LEVEL_NAMES.find(([below]) => value < below)[1];
    slider.setAttribute('aria-valuetext', `${value}, ${name.textContent}`);
    less.disabled = value <= from;
    more.disabled = value >= to;
  };
  const move = (by_) => { slider.value = Number(slider.value) + by_; show(); };
  slider.addEventListener('input', show);
  show();
  const label = h('label', { class: 'with-ico', htmlFor: 'rating' }, icon('computer'), 'Computer level (rating)');
  return h('div', { class: 'strength' }, label, h('div', { class: 'strength-now' }, number, name), h('div', { class: 'strength-row' }, less, slider, more));
}

/** The opening to start from. Choosing one also picks the side that plays it. */
function openingPicker() {
  const options = (side) => PRACTICE.filter((o) => o.side === side).map((o) => h('option', { value: o.key }, o.name));
  const select = h('select', { name: 'opening', id: 'opening' },
    h('option', { value: '' }, 'None, start from the first move'), h('option', { value: 'surprise' }, 'Surprise me'),
    h('optgroup', { label: 'For White' }, ...options('w')), h('optgroup', { label: 'For Black' }, ...options('b')));
  const note = h('p', { class: 'small' });
  const show = () => {
    const opening = practiceFor(select.value);
    note.textContent = opening ? numbered(opening.moves) : select.value ? 'One of these openings, picked at random.' : '';
    note.hidden = !note.textContent;
    return opening;
  };
  select.addEventListener('change', () => {
    const opening = show();
    if (opening) select.form.querySelector(`[name=color][value=${opening.side}]`).checked = true;
  });
  const wanted = query.get('opening');
  if (practiceFor(wanted) || wanted === 'surprise') select.value = wanted;
  show();
  return h('div', { class: 'opening-choice' }, h('label', { class: 'with-ico', htmlFor: 'opening' }, icon('openings'), 'Opening to practise'), select, note);
}

const numbered = (sans) => sans.map((san, i) => (i % 2 ? san : `${i / 2 + 1}. ${san}`)).join(' ');

function showComputerLobby() {
  $('view').replaceChildren(form(async (data) => {
    const [minutes, increment] = data.get('time').split('+').map(Number);
    const rating = Number(data.get('rating'));
    storage.set(localStorage, 'computer-rating', rating);
    const color = data.get('color') === 'random' ? 'wb'[Math.floor(Math.random() * 2)] : data.get('color');
    const chosen = data.get('opening');
    const opening = chosen === 'surprise' ? PRACTICE[Math.floor(Math.random() * PRACTICE.length)] : practiceFor(chosen);
    history.replaceState(null, '', 'play.html?computer'); // so that a reload carries on with this game
    startComputer({ name: myName(), color, rating, minutes, increment, opening });
  },
  opponents('computer'),
  pages('computer', 'new'),
  levelPicker(),
  openingPicker(),
  timeChoices('0+0'),
  colorChoices(practiceFor(query.get('opening'))?.side),
  h('button', { class: 'primary', type: 'submit' }, 'Play')));
}

function startComputer(setup) {
  const engine = new MoveRater(START);
  coach = new CoachPanel({
    think: () => engine.rate(state.moves.map((m) => m.uci), { depth: 14, movetime: 2000 }),
    onChange: () => { computer.hold(Boolean(coach.open)); render(); },
  });
  computer = new ComputerGame(setup, (ucis) => engine.rate(ucis), {
    onUpdate: update,
    onSave: (data) => storage.set(sessionStorage, 'computer-game', JSON.stringify(data)),
    onError: (e) => { console.error(e); error = 'The computer could not move. Reload the page to carry on.'; render(); },
  });
  render(); // the first update came before `computer` was set
}

function openComputer() {
  let saved = null;
  try { saved = JSON.parse(storage.get(sessionStorage, 'computer-game')); } catch { /* start afresh */ }
  if (saved?.moves?.length && !query.has('opening')) startComputer(saved);
  else showComputerLobby();
}

function newGame() {
  if (computer) storage.set(sessionStorage, 'computer-game', '');
  const opening = computer?.data.opening?.key;
  location.href = computer ? `play.html?computer${opening ? `&opening=${opening}` : ''}` : 'play.html';
}

// ---------- Against a friend ----------

function showLobby() {
  $('view').replaceChildren(form(async (data) => {
    const [minutes, increment] = data.get('time').split('+').map(Number);
    const made = await api('games', { name: data.get('name'), color: data.get('color'), minutes, increment });
    remember(made);
    location.search = `?g=${made.id}`;
  },
  opponents('friend'),
  pages('friend', 'new'),
  nameField(),
  timeChoices('10+0'),
  colorChoices(),
  h('button', { class: 'primary split', type: 'submit' }, h('b', {}, 'Create game link'), h('small', {}, 'Your friend opens it and you play'))));
  $('view').firstChild.append(h('a', { class: 'link credits', href: 'credits.html' }, 'Credits and privacy'));
}

function remember({ id, token: seat }) {
  storage.set(sessionStorage, `seat:${id}`, seat);
  storage.set(localStorage, `seat:${id}`, seat);
}

async function showInvite() {
  let url = location.href;
  let note = 'The game starts as soon as they open it.';
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    const info = await api('info').catch(() => ({}));
    if (info.addresses?.length) {
      url = info.addresses[0] + location.pathname + location.search;
      note = 'Your friend needs to be on the same Wi-Fi. The game starts as soon as they open it.';
    } else note = 'This link works only on this computer. To play someone elsewhere, create the game on your online site.';
  }
  if (state?.status !== 'waiting') return;
  const field = h('input', { type: 'text', readOnly: true, value: url, onfocus: (e) => e.target.select() });
  field.setAttribute('aria-label', 'Game link');
  const canShare = hasShareMenu();
  const share = () => navigator.share({ title: 'Chess game', text: `Play me at chess on Rookwise, ${timeLabel(state.time)}.`, url }).catch(() => {}); // closing the menu is fine
  $('view').replaceChildren(h('div', { class: 'lobby invite' },
    h('h2', {}, 'Send this link to your friend'),
    canShare ? h('button', { class: 'primary', type: 'button', onclick: share }, 'Share link')
      : copyButton('Copy link', field, 'primary'),
    h('div', { class: 'link-row' }, field, canShare && copyButton('Copy', field)),
    h('p', { class: 'waiting', role: 'status' }, 'Waiting for your friend'),
    h('p', {}, note),
    h('p', {}, `You play ${state.you === 'w' ? 'White' : 'Black'}, ${timeLabel(state.time)}. Keep this page open while you wait.`), h('p', {}, FAIR_NOTE)));
}

function showMessage(title, text) {
  document.title = title;
  $('view').replaceChildren(h('div', { class: 'lobby' }, h('h2', {}, title), h('p', {}, text),
    h('a', { class: 'link', href: 'play.html' }, 'Start a new game')));
}

async function openGame() {
  const here = storage.get(sessionStorage, `seat:${gameId}`);
  if (here) { connect(here); return; }
  let info;
  try {
    info = await api(`games/${encodeURIComponent(gameId)}`);
  } catch (e) {
    showMessage('Game not available', e.message);
    return;
  }
  // This browser may already hold a seat, for example after closing the tab.
  const mine = storage.get(localStorage, `seat:${gameId}`);
  const rejoin = () => { storage.set(sessionStorage, `seat:${gameId}`, mine); connect(mine); };
  if (info.status !== 'waiting') {
    if (mine) rejoin();
    else showMessage('This game is full', 'Two people are already playing it.');
    return;
  }
  const host = info.players.w ? 'w' : 'b';
  board.flipped !== (host === 'w') && board.flip();
  $('view').replaceChildren(form(async (data) => {
    const seat = await api(`games/${encodeURIComponent(gameId)}/join`, { name: data.get('name') });
    remember(seat);
    connect(seat.token);
  },
  h('h2', {}, `${info.players[host].name} invited you to play`),
  h('p', {}, `You play ${host === 'w' ? 'Black' : 'White'}, ${timeLabel(info.time)}.`),
  h('p', {}, FAIR_NOTE),
  nameField(),
  mine && h('button', { class: 'link', type: 'button', onclick: rejoin }, 'This is my own game. Go back to waiting.'),
  h('button', { class: 'primary', type: 'submit' }, 'Join game')));
}

// ---------- Connection ----------

function connect(seat) {
  token = seat;
  const events = new EventSource(`/api/games/${encodeURIComponent(gameId)}/events?token=${encodeURIComponent(seat)}`);
  events.onmessage = (e) => update(JSON.parse(e.data));
  events.onerror = async () => {
    error = 'Connection lost. Reconnecting.';
    if (state && state.status !== 'waiting') render();
    // The browser retries dropped connections itself, but gives up if the server answers with an error.
    if (events.readyState !== EventSource.CLOSED) return;
    const check = await fetch(`/api/games/${encodeURIComponent(gameId)}`).catch(() => null);
    if (check?.status === 404) {
      state = null;
      $('controls').hidden = true;
      showMessage('Game not available', 'It was closed, or the server restarted. Games in progress are lost when that happens.');
    } else setTimeout(() => connect(seat), 3000);
  };
}

function update(next) {
  const first = !state;
  const newRound = state && next.round !== state.round;
  if (first || newRound) {
    moves = [];
    viewing = null;
    if (board.flipped !== (next.you === 'b')) board.flip();
  }
  if (newRound) reportedAway = null;
  if (next.moves.length < moves.length) { // a move was taken back
    moves.length = next.moves.length;
    pending = null;
    viewing = null;
  }
  const grew = next.moves.length > moves.length;
  const ended = state?.status === 'playing' && next.status === 'over' && !grew; // resigned, agreed or out of time
  state = next;
  receivedAt = performance.now();
  error = '';
  const chess = new Chess(moves.at(-1)?.after || START);
  for (const m of next.moves.slice(moves.length)) {
    moves.push(shapeMove(chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] })));
  }
  if (grew || newRound) { pending = null; viewing = null; }
  if (next.status !== 'playing') confirmResign = false;
  if (next.status === 'playing') reportAway();
  if (next.status === 'over' && next.moves.length) {
    const kind = gameId ? 'friend' : 'computer';
    const id = `${gameId || next.id}:${next.round}`;
    keepGame(kind, describePast({ id, state: next, pgn: gamePgn(), ended: Date.now() }));
  }
  if (next.status === 'waiting') { board.setPosition(START); renderPlayers(); showInvite(); } else render();
  if (ended) playSound('end');
}

// Tells the server when this page is left or returned to during a game, for the fair play signs.
let reportedAway = null;
function reportAway() {
  if (!gameId || state?.status !== 'playing') return;
  const away = document.hidden || !document.hasFocus();
  if (away === reportedAway) return;
  reportedAway = away;
  fetch(`/api/games/${encodeURIComponent(gameId)}/away`, {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, away }),
  }).catch(() => { reportedAway = null; });
}
document.addEventListener('visibilitychange', reportAway);
window.addEventListener('focus', reportAway);
window.addEventListener('blur', reportAway);

async function act(action, body = {}) {
  error = '';
  if (computer) { coach.close(); computer.act(action, body); return; }
  try {
    await api(`games/${encodeURIComponent(gameId)}/${action}`, { token, ...body });
  } catch (e) {
    pending = null;
    error = e.message;
    render();
  }
}

// Hosts put quiet sites to sleep, which would end a game while someone is thinking.
setInterval(() => {
  if (gameId && state && state.status !== 'over') fetch(`/api/games/${encodeURIComponent(gameId)}`).catch(() => {});
}, 4 * 60 * 1000);

// ---------- Playing ----------

const shown = () => (viewing === null ? [...moves, ...(pending ? [pending] : [])] : moves.slice(0, viewing));
const fen = () => shown().at(-1)?.after || START;
const myTurn = () => state?.status === 'playing' && !pending && (moves.length % 2 ? 'b' : 'w') === state.you;

board.enableMoves(
  (square) => (myTurn() && viewing === null ? new Chess(fen()).moves({ square, verbose: true }) : []),
  (from, to, promotion) => {
    const ply = moves.length;
    pending = shapeMove(new Chess(fen()).move({ from, to, promotion }));
    render();
    act('move', { uci: pending.uci, ply });
  },
);

function clockText(ms) {
  if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1);
  const s = Math.floor(ms / 1000);
  const two = (n) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

function clockNow(color) {
  const running = state.running === color;
  return Math.max(0, state.clocks[color] - (running && !pending ? performance.now() - receivedAt : 0));
}

function tick() {
  if (!state?.clocks) return;
  document.querySelectorAll('.clock.live').forEach((el) => {
    const ms = clockNow(el.dataset.color);
    el.textContent = clockText(ms);
    el.classList.toggle('low', state.running === el.dataset.color && ms < 20000);
  });
}
setInterval(tick, 100);

function renderPlayers() {
  for (const [id, color] of [['player-top', board.flipped ? 'w' : 'b'], ['player-bottom', board.flipped ? 'b' : 'w']]) {
    const player = state?.players[color];
    const clock = state?.clocks && h('span', { class: `clock live${state.running === color ? ' running' : ''}` });
    if (clock) clock.dataset.color = color;
    $(id).replaceChildren(...[
      h('span', { class: `swatch ${color}` }),
      h('span', { class: 'name' }, player?.name || (state ? 'Waiting for your friend' : color === 'w' ? 'White' : 'Black')),
      player && !player.online && state.status !== 'waiting' && h('span', { class: 'offline' }, 'disconnected'),
      player?.online && player.away && color !== state.you && h('span', { class: 'offline', title: 'They are in another tab, window or app' }, 'left the page'),
      capturedPieces(color, shown(), fen()), clock,
    ].filter(Boolean));
  }
  tick();
}

function render() {
  const line = shown();
  const last = line.at(-1);
  board.setPosition(fen());
  const coaching = coach?.open && viewing === null && !pending;
  board.decorate({ ...(last && { from: last.from, to: last.to }), ...(coaching && coach.drawing()) });
  renderPlayers();

  const old = document.querySelector('#view .moves');
  const over = state.status === 'over';
  const opponent = state.players[state.you === 'w' ? 'b' : 'w'];
  const parts = [over ? resultCard(opponent) : h('div', { class: 'status' },
    h('div', {}, myTurn() ? 'Your turn' : computer ? `${opponent.name} is thinking` : `Waiting for ${opponent.name}`),
    state.opening && h('p', { class: 'small' }, state.opening),
    error && h('p', { class: 'error' }, error))];
  parts[0].setAttribute('role', 'status');
  if (state.drawOffer && state.drawOffer !== state.you) {
    parts.push(h('div', { class: 'offer' }, h('span', {}, `${opponent.name} offers a draw`),
      h('button', { class: 'secondary', onclick: () => act('draw', { accept: true }) }, 'Accept'),
      h('button', { class: 'secondary', onclick: () => act('draw', { accept: false }) }, 'Decline')));
  }
  parts.push(coaching ? coach.view() : moveList(viewing ?? moves.length));
  if (!over && !coaching) {
    const offered = state.drawOffer === state.you;
    parts.push(h('div', { class: 'game-actions' }, ...(confirmResign ? [
      h('button', { class: 'secondary danger', onclick: () => act('resign') }, 'Resign the game'),
      h('button', { class: 'secondary', onclick: () => { confirmResign = false; render(); } }, 'Keep playing'),
    ] : [
      computer && h('button', { class: 'secondary accent', disabled: !myTurn() || viewing !== null, onclick: () => coach.start(fen(), last) }, icon('hint'), 'Coach'),
      computer ? h('button', { class: 'secondary', disabled: !computer.canUndo(), onclick: () => act('undo') }, icon('undo'), 'Take back')
        : h('button', { class: 'secondary', disabled: offered || Boolean(state.drawOffer), onclick: () => act('draw', { accept: true }) }, icon('draw'),
        offered ? 'Draw offered' : 'Offer draw'),
      h('button', { class: 'secondary', onclick: () => { confirmResign = true; render(); } }, icon('resign'), 'Resign'),
    ])));
  }
  const scroll = old?.scrollTop ?? 0;
  const coachScroll = coaching ? document.querySelector('#view .coach-text')?.scrollTop ?? 0 : 0;
  $('view').replaceChildren(...parts);
  if (coaching) coach.settle($('view').querySelector('.coach-text'), coachScroll);
  else $('view').querySelector('.moves').scrollTop = scroll;
  $('view').querySelector('.moves .on')?.scrollIntoView({ block: 'nearest' });

  $('controls').hidden = false;
  $('first').disabled = $('prev').disabled = !line.length;
  $('next').disabled = $('last').disabled = viewing === null;
  document.title = over ? 'Game over' : myTurn() ? 'Your turn' : `Playing ${opponent.name}`;
}

function resultCard(opponent) {
  const draw = state.result === '1/2-1/2';
  const won = state.result === (state.you === 'w' ? '1-0' : '0-1');
  const waiting = state.rematch === state.you;
  return h('div', { class: 'result' },
    h('h2', { class: 'with-ico' }, icon(draw ? 'draw' : won ? 'games' : 'resign'), draw ? 'Draw' : won ? 'You won' : `${opponent.name} won`),
    h('p', {}, `${state.reason}.`),
    moves.length > 0 && h('button', { class: 'primary', onclick: () => reviewGame() }, 'Review game'),
    h('div', { class: 'actions' },
      h('button', { class: 'secondary', disabled: waiting, onclick: () => act('rematch') }, !waiting && icon('rematch'),
        waiting ? `Waiting for ${opponent.name}` : state.rematch ? `Accept rematch from ${opponent.name}` : 'Rematch'),
      h('button', { class: 'secondary', onclick: newGame }, icon('play'), 'New game')),
    h('a', { class: 'link', href: historyAddress(computer ? 'computer' : 'friend') }, 'Game history'),
    error && h('p', { class: 'error' }, error),
    state.signs && moves.length > 0 && fairPlay());
}

/** What was noticed about each player during the game. Signs, not proof. */
function fairPlay() {
  const describe = ({ turns, away, even }) => {
    const signs = [
      away && `left the page on ${away} of ${turns} turns`,
      even && 'spent almost the same time on every move',
    ].filter(Boolean);
    if (signs.length) return signs.join(', and ');
    return turns < 8 ? 'too few moves to tell' : 'nothing unusual noticed';
  };
  return h('div', { class: 'fair-signs' },
    h('h3', { class: 'with-ico' }, icon('shield'), 'Fair play'),
    ...['w', 'b'].map((c) => h('p', {}, h('b', {}, state.players[c].name), `: ${describe(state.signs[c])}.`)),
    h('p', { class: 'small' }, 'These are signs, not proof. There can be innocent reasons, such as answering a message.'),
    h('button', { class: 'secondary accent', onclick: () => reviewGame(true) }, 'Check the moves with the engine'));
}

function moveList(current) {
  const rows = [];
  moves.forEach((m, i) => {
    if (m.color === 'w') rows.push(h('li', {}, h('span', { class: 'n' }, `${m.number}.`)));
    const button = h('button', { class: i + 1 === current ? 'on' : '', onclick: () => goTo(i + 1) }, ...notation(m));
    button.setAttribute('aria-label', m.san);
    rows.at(-1).append(button);
  });
  const el = h('ol', { class: 'moves' }, ...rows);
  el.setAttribute('aria-label', 'Moves');
  return el;
}

function goTo(ply) {
  if (!state || state.status === 'waiting') return;
  viewing = ply >= moves.length ? null : Math.max(0, ply);
  if (viewing !== null && coach?.open) { coach.close(); computer.hold(false); }
  render();
}
const step = (delta) => goTo((viewing ?? moves.length) + delta);

/** The finished game as a PGN. */
function gamePgn() {
  const clock = (ms) => {
    const s = Math.floor(ms / 1000);
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':');
  };
  const date = new Date();
  const headers = {
    Event: !gameId ? 'Game against the computer' : 'Game with a friend', Date: [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('.'),
    White: state.players.w.name, Black: state.players.b.name, Result: state.result,
    ...(state.time && { TimeControl: `${state.time.initial / 1000}+${state.time.increment / 1000}` }), Termination: state.reason,
  };
  const text = state.moves.map((m, i) =>
    `${i % 2 ? `${(i + 1) / 2}...` : `${i / 2 + 1}.`} ${m.san}${m.clock === null ? '' : ` {[%clk ${clock(m.clock)}]}`}`).join(' ');
  return `${Object.entries(headers).map(([k, v]) => `[${k} "${String(v).replace(/["\\]/g, '')}"]`).join('\n')}\n\n${text} ${state.result}`;
}

/** Hands a game over to the review page. */
function openReview(pgn, side) {
  storage.set(sessionStorage, 'review-pgn', pgn);
  storage.set(sessionStorage, 'review-side', side);
  location.href = 'review.html';
}

function reviewGame(fair = false) {
  if (fair) storage.set(sessionStorage, 'review-fair', 'yes');
  openReview(gamePgn(), state.you);
}

// ---------- Events ----------

$('first').addEventListener('click', () => goTo(0));
$('prev').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
$('last').addEventListener('click', () => goTo(Infinity));
const flip = () => { board.flip(); renderPlayers(); };
$('flip').addEventListener('click', flip);
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input, select')) return;
  const action = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => goTo(0), End: () => goTo(Infinity), f: flip }[e.key];
  if (action) { e.preventDefault(); action(); }
});

board.setPosition(START);
renderPlayers();
if (gameId) openGame();
else if (query.has('history')) showHistory(query.has('computer') ? 'computer' : 'friend');
else if (query.has('computer')) openComputer();
else showLobby();
