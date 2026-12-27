// Live games between two people. The server owns the rules and the clocks; browsers only send moves
// and listen for updates (server-sent events). Games live in memory, so a restart ends them.
const crypto = require('node:crypto');
const { createLimiter, visitor } = require('./limits.js');
const { createSigns, recordMove, setAway, summarize } = require('./signs.js');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const MAX_GAMES = 1000;
const MAX_STREAMS = { seat: 4, visitor: 30 }; // open pages listening for moves
const other = (c) => (c === 'w' ? 'b' : 'w');
const SIDE = { w: 'White', b: 'Black' };

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

exports.createGames = async function createGames({ ipHeader, limits = {} } = {}) {
  const { Chess } = await import('./public/vendor/chess.js');
  const games = new Map();
  const allowNew = createLimiter(limits.newGames ?? 20, 10 * MINUTE);
  const allowRequest = createLimiter(limits.requests ?? 300, MINUTE);
  const listening = new Map(); // visitor -> open streams

  const sweep = setInterval(() => {
    for (const g of games.values()) {
      const limit = g.status === 'playing' ? 24 * HOUR : g.streams.size ? 2 * HOUR : 30 * MINUTE;
      if (Date.now() - g.active > limit) remove(g);
    }
  }, 5 * 60 * 1000);
  sweep.unref();

  function remove(g) {
    clearTimeout(g.flag);
    games.delete(g.id);
    for (const s of [...g.streams]) hangUp(g, s);
  }

  /** Ends a stream and forgets it at once, since writing to an ended response is a fatal error. */
  function hangUp(g, stream) {
    g.streams.delete(stream);
    clearInterval(stream.beat);
    stream.res.end();
  }

  // ---------- Game state ----------

  const seat = (name) => ({
    token: crypto.randomBytes(18).toString('base64url'),
    name: String(name || '').replace(/[\u0000-\u001f"\\[\]]/g, '').trim().slice(0, 24) || 'Guest',
  });

  function create({ name, color, minutes, increment }) {
    if (games.size >= MAX_GAMES) throw new ApiError(503, 'Too many games are open right now. Try again later.');
    const valid = (n, max) => typeof n === 'number' && n >= 0 && n <= max;
    if (!valid(minutes, 180) || !valid(increment, 60)) throw new ApiError(400, 'That time control is not valid.');
    const side = color === 'w' || color === 'b' ? color : 'wb'[crypto.randomInt(2)];
    const g = {
      id: crypto.randomBytes(6).toString('base64url'),
      time: minutes ? { initial: Math.round(minutes * 60000), increment: increment * 1000 } : null,
      players: { w: null, b: null }, streams: new Set(), round: 1, status: 'waiting',
    };
    g.players[side] = seat(name);
    reset(g);
    games.set(g.id, g);
    return { id: g.id, token: g.players[side].token };
  }

  function reset(g) {
    clearTimeout(g.flag);
    Object.assign(g, {
      chess: new Chess(), moves: [], clocks: g.time ? { w: g.time.initial, b: g.time.initial } : null,
      turnSince: null, drawOffer: null, rematch: null, result: null, reason: null, active: Date.now(),
      signs: { w: createSigns(), b: createSigns() }, turnAt: null,
    });
  }

  function join(g, { name }) {
    const free = ['w', 'b'].find((c) => !g.players[c]);
    if (!free) throw new ApiError(409, 'This game already has two players.');
    g.players[free] = seat(name);
    g.status = 'playing';
    broadcast(g);
    return { id: g.id, token: g.players[free].token };
  }

  /** Clock time left, counting the move in progress. */
  function remaining(g, color) {
    const spent = g.turnSince && g.chess.turn() === color ? Date.now() - g.turnSince : 0;
    return Math.max(0, g.clocks[color] - spent);
  }

  function end(g, result, reason) {
    if (g.clocks) g.clocks[g.chess.turn()] = remaining(g, g.chess.turn());
    clearTimeout(g.flag);
    Object.assign(g, { status: 'over', result, reason, turnSince: null, drawOffer: null });
  }

  const wins = (color) => (color === 'w' ? '1-0' : '0-1');

  /** A lone king, or a king with one minor piece, cannot win on time. */
  function canWin(g, color) {
    const men = g.chess.board().flat().filter((p) => p && p.color === color && p.type !== 'k').map((p) => p.type);
    return men.length > 1 || (men.length === 1 && !'bn'.includes(men[0]));
  }

  function checkFlag(g) {
    if (g.status !== 'playing' || !g.turnSince) return false;
    const turn = g.chess.turn();
    if (remaining(g, turn) > 0) return false;
    if (canWin(g, other(turn))) end(g, wins(other(turn)), `${SIDE[turn]} ran out of time`);
    else end(g, '1/2-1/2', `${SIDE[turn]} ran out of time, but ${SIDE[other(turn)]} cannot checkmate`);
    return true;
  }

  function startTurn(g) {
    clearTimeout(g.flag);
    g.turnAt = g.moves.length < 2 ? null : Date.now(); // for fair play signs, so games without a clock count too
    // Clocks start once both sides have made their first move.
    if (!g.clocks || g.moves.length < 2) return;
    g.turnSince = Date.now();
    g.flag = setTimeout(() => { if (checkFlag(g)) broadcast(g); }, g.clocks[g.chess.turn()] + 5);
    g.flag.unref();
  }

  // ---------- Actions ----------

  const actions = {
    move(g, color, { uci, ply }) {
      playing(g);
      if (g.chess.turn() !== color) throw new ApiError(409, 'It is not your turn.');
      if (ply !== g.moves.length) throw new ApiError(409, 'The board was out of date.');
      if (checkFlag(g)) return;
      let move;
      try {
        if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) throw new Error('bad move');
        move = g.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      } catch {
        throw new ApiError(400, 'That move is not legal.');
      }
      if (g.clocks) {
        const spent = g.turnSince ? Date.now() - g.turnSince : 0;
        g.clocks[color] = Math.max(0, g.clocks[color] - spent) + (g.turnSince ? g.time.increment : 0);
      }
      g.turnSince = null;
      if (g.turnAt) recordMove(g.signs[color], g.turnAt);
      g.moves.push({ uci: move.lan, san: move.san, clock: g.clocks?.[color] ?? null });
      if (g.drawOffer !== color) g.drawOffer = null; // moving on declines the offer

      const { chess } = g;
      if (chess.isCheckmate()) end(g, wins(color), 'Checkmate');
      else if (chess.isStalemate()) end(g, '1/2-1/2', 'Stalemate');
      else if (chess.isInsufficientMaterial()) end(g, '1/2-1/2', 'Not enough pieces left to checkmate');
      else if (chess.isThreefoldRepetition()) end(g, '1/2-1/2', 'The same position came up three times');
      else if (chess.isDrawByFiftyMoves()) end(g, '1/2-1/2', 'Fifty moves without a capture or pawn move');
      else startTurn(g);
    },
    /** The player's own browser reports this, so it can be faked. It is only a hint. */
    away(g, color, { away }) {
      if (g.status !== 'playing') return;
      setAway(g.signs[color], away === true, g.chess.turn() === color ? g.turnAt : null);
    },
    resign(g, color) {
      playing(g);
      end(g, wins(other(color)), `${SIDE[color]} resigned`);
    },
    draw(g, color, { accept }) {
      playing(g);
      if (accept === false) {
        if (g.drawOffer === other(color)) g.drawOffer = null;
      } else if (g.drawOffer === other(color)) end(g, '1/2-1/2', 'Draw agreed');
      else g.drawOffer = color;
    },
    rematch(g, color) {
      if (g.status !== 'over') throw new ApiError(409, 'The game is still going.');
      if (g.rematch !== other(color)) { g.rematch = color; return; }
      g.players = { w: g.players.b, b: g.players.w };
      reset(g);
      g.round++;
      g.status = 'playing';
    },
  };

  function playing(g) {
    if (g.status !== 'playing') throw new ApiError(409, 'This game is not in progress.');
  }

  // ---------- Updates ----------

  const colorOf = (g, token) => ['w', 'b'].find((c) => g.players[c] && token && g.players[c].token === token);

  function view(g, token) {
    const you = colorOf(g, token);
    const online = (c) => [...g.streams].some((s) => s.token === g.players[c]?.token);
    const player = (c) => g.players[c] && { name: g.players[c].name, online: online(c), away: g.status === 'playing' && g.signs[c].leftAt !== null };
    return {
      id: g.id, round: g.round, you, status: g.status, time: g.time, moves: g.moves,
      players: { w: player('w'), b: player('b') },
      clocks: g.clocks && { w: remaining(g, 'w'), b: remaining(g, 'b') },
      running: g.turnSince ? g.chess.turn() : null,
      drawOffer: g.drawOffer, rematch: g.rematch, result: g.result, reason: g.reason,
      signs: g.status === 'over' ? { w: summarize(g.signs.w), b: summarize(g.signs.b) } : null,
    };
  }

  function broadcast(g) {
    for (const s of g.streams) s.res.write(`data: ${JSON.stringify(view(g, s.token))}\n\n`);
  }

  function listen(g, token, req, res, who) {
    if (!colorOf(g, token)) throw new ApiError(403, 'You are not a player in this game.');
    const open = listening.get(who) || 0;
    if (open >= MAX_STREAMS.visitor) throw new ApiError(429, 'Too many games are open. Close some and try again.');
    listening.set(who, open + 1);
    const same = [...g.streams].filter((s) => s.token === token);
    if (same.length >= MAX_STREAMS.seat) hangUp(g, same[0]);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no',
    });
    const stream = { token, res };
    g.streams.add(stream);
    res.on('error', () => {}); // a dropped connection; 'close' follows
    stream.beat = setInterval(() => res.write(': still here\n\n'), 20000);
    req.on('close', () => {
      clearInterval(stream.beat);
      if (listening.get(who) > 1) listening.set(who, listening.get(who) - 1);
      else listening.delete(who);
      g.streams.delete(stream);
      if (games.has(g.id)) broadcast(g);
    });
    broadcast(g);
  }

  // ---------- HTTP ----------

  const readText = (req) => new Promise((resolve, reject) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      text += chunk;
      if (text.length <= 2000) return;
      req.pause();
      reject(new ApiError(413, 'Request too large.'));
    });
    req.on('end', () => resolve(text));
    req.on('close', () => reject(new ApiError(400, 'Request cut off.')));
  });

  async function readBody(req) {
    const text = await readText(req);
    let body;
    try { body = JSON.parse(text); } catch { /* handled below */ }
    if (!body || typeof body !== 'object') throw new ApiError(400, 'Invalid request.');
    return body;
  }

  async function route(req, res, url) {
    const who = visitor(req, ipHeader);
    if (!allowRequest(who)) throw new ApiError(429, 'Too many requests. Wait a minute and try again.');
    const [, , , id, action] = url.pathname.split('/'); // /api/games/<id>/<action>
    if (req.method === 'POST' && !id) {
      const body = await readBody(req);
      if (!allowNew(who)) throw new ApiError(429, 'You have started a lot of games. Wait a few minutes and try again.');
      return create(body);
    }
    const g = games.get(id);
    if (!g) throw new ApiError(404, 'This game no longer exists.');
    if (req.method === 'GET' && action === 'events') { listen(g, url.searchParams.get('token'), req, res, who); return undefined; }
    if (req.method === 'GET' && !action) return view(g, null);
    if (req.method !== 'POST') throw new ApiError(405, 'Not allowed.');
    const body = await readBody(req);
    if (action === 'join') return join(g, body);
    if (!Object.hasOwn(actions, action)) throw new ApiError(404, 'Not found.');
    const color = colorOf(g, body.token);
    if (!color) throw new ApiError(403, 'You are not a player in this game.');
    g.active = Date.now();
    actions[action](g, color, body);
    broadcast(g);
    return { ok: true };
  }

  /** Handles /api/games requests. */
  async function handle(req, res, url) {
    try {
      const result = await route(req, res, url);
      if (result) res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(result));
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      if (res.headersSent) { res.end(); return; }
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json', ...(req.complete ? {} : { Connection: 'close' }) })
        .end(JSON.stringify({ error: e instanceof ApiError ? e.message : 'Something went wrong.' }));
    }
  }

  return { handle, close: () => [...games.values()].forEach(remove) };
};
