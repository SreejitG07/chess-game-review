// Builds public/games/ from a folder of PGN files: every World Championship game, the celebrated games, each player's
// most exciting wins, and enough other games to cover each opening, gambit and ending. Every move is replayed.
// Run with: node tools/build-games.mjs <folder with events/*.pgn and players/*.pgn>
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { ENDGAMES, endgameOf, familyOf, gambitOf, openingOf } from '../public/game-kinds.js';
import { Chess } from '../public/vendor/chess.js';
import { GREAT_GAMES, PLAYERS, TITLE_MATCHES } from './great-games.mjs';

const PUBLIC = new URL('../public/', import.meta.url);
const surname = (name) => name.split(',')[0].trim();
const plain = (san) => san.replace(/[+#]/g, '');

// ---------- Replaying (in worker threads) ----------

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };

function lead(fen) {
  let total = 0;
  for (const ch of fen.split(' ')[0]) {
    const value = VALUE[ch.toLowerCase()];
    if (value) total += ch < 'a' ? value : -value;
  }
  return total;
}

const placement = (fen) => fen.split(' ')[0];

function study(game, book) {
  const chess = new Chess();
  const fens = [];
  for (const san of game.sans) {
    try { chess.move(san); } catch { return { ...game, illegal: `${san} at ply ${fens.length + 1}` }; }
    fens.push(chess.fen());
  }
  // The most material the winner was behind by for three moves in a row, which means a real sacrifice.
  const side = { '1-0': 1, '0-1': -1 }[game.result] || 0;
  const behind = side ? fens.map((f) => -side * lead(f)) : [];
  let sacrifice = 0;
  for (let i = 0; i + 5 < behind.length; i++) sacrifice = Math.max(sacrifice, Math.min(...behind.slice(i, i + 6)));
  return { ...game, sans: chess.history(), opening: openingOf(fens, book), ending: endgameOf(fens), sacrifice, mate: chess.isCheckmate(),
    last: placement(fens.at(-1)) };
}

if (!isMainThread) {
  const book = JSON.parse(readFileSync(new URL('vendor/openings.json', PUBLIC)));
  parentPort.postMessage(workerData.map((g) => study(g, book)));
}

// ---------- Reading ----------

const QUICK = /blitz|rapid|bullet|speed|blind|simul|960|random|freestyle|armageddon|titled|online|chess\.?com|chess24|lichess|playchess|banter|internet|clutch|tie-?break|\b[35]'|amber|\bINT\b/i;

function read(folder) {
  const games = [];
  const seen = new Set();
  for (const group of ['events', 'players']) {
    for (const file of readdirSync(path.join(folder, group)).filter((f) => f.endsWith('.pgn')).sort()) {
      const source = file.replace('.pgn', '');
      const text = readFileSync(path.join(folder, group, file), 'latin1').replace(/\r\n?/g, '\n');
      for (const pgn of text.split(/\n(?=\[Event )/)) {
        const tags = Object.fromEntries([...pgn.matchAll(/^\[(\w+) "(.*)"\]\s*$/gm)].map((m) => [m[1], m[2].trim()]));
        if (!tags.White || tags.FEN) continue;
        const sans = pgn.replace(/^\[.*\]\s*$/gm, '').replace(/\{[^}]*\}/g, ' ').replace(/\d+\.+/g, ' ').trim().split(/\s+/)
          .filter((x) => !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(x));
        if (!sans.length) continue;
        const year = Number(tags.Date?.slice(0, 4)) || null;
        const title = group === 'events' ? source : null;
        // The same game often sits in both players' files. Title games are never dropped: some repeat move for move.
        const key = [surname(tags.White), surname(tags.Black), year, sans.slice(0, 40).join(' ')].join('|').toLowerCase();
        if (!title && seen.has(key)) continue;
        seen.add(key);
        games.push({
          title, source, year, sans, white: tags.White, black: tags.Black, result: tags.Result, event: tags.Event, site: tags.Site, round: tags.Round,
          elo: [Number(tags.WhiteElo) || 0, Number(tags.BlackElo) || 0], quick: !title && QUICK.test(`${tags.Event} ${tags.Site}`),
        });
      }
    }
  }
  return games;
}

function replay(games) {
  const threads = Math.max(1, Math.min(8, availableParallelism() - 2));
  const size = Math.ceil(games.length / threads);
  return Promise.all(Array.from({ length: threads }, (_, i) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: games.slice(i * size, (i + 1) * size), argv: process.argv.slice(2) });
    worker.once('message', resolve).once('error', reject);
  }))).then((parts) => parts.flat());
}

// ---------- Names ----------

/** Usual English spellings, and first names the files leave out. */
const ALIASES = {
  nepomniachtchi: 'Ian Nepomniachtchi', kortschnoj: 'Viktor Korchnoi', korchnoi: 'Viktor Korchnoi', bogoljubow: 'Efim Bogoljubov', smyslov: 'Vasily Smyslov',
  janowsky: 'Dawid Janowski', berkes: 'Ferenc Berkes',
};

/** "Carlsen,M" and "Carlsen, Magnus" are one person: use the fullest first name seen for a surname and initial, if only one fits. */
function naming(games) {
  const known = new Map();
  const split = (name) => {
    const [last, first = ''] = name.split(',').map((s) => s.trim());
    return [last, first.split(/[\s.]+/)[0]];
  };
  for (const g of games) {
    for (const [last, first] of [split(g.white), split(g.black)]) {
      if (first.length < 3) continue;
      const key = `${last} ${first[0]}`.toLowerCase();
      if (!known.has(key)) known.set(key, new Map());
      known.get(key).set(first, (known.get(key).get(first) || 0) + 1);
    }
  }
  const stars = Object.values(PLAYERS).map(([full]) => full);
  const star = (last, first) => {
    const l = last.toLowerCase();
    if (l === 'gukesh') return 'Gukesh Dommaraju';
    if (l === 'dommaraju') return 'Gukesh Dommaraju';
    if (l.startsWith('praggnanandhaa') || first.toLowerCase().startsWith('praggnanandhaa')) return 'Praggnanandhaa';
    if (l === 'ding' && /^l/i.test(first)) return 'Ding Liren';
    if (l === 'jussupow') return 'Artur Yusupov';
    if (l === 'polgar') return /^ju/i.test(first) || first === 'J' ? 'Judit Polgar' : null;
    const initial = { fischer: 'R', kasparov: 'G', alekhine: 'A', kieseritzky: 'L' }[l];
    if (l === 'fischer' && first[0] === initial) return 'Bobby Fischer';
    const last2 = l === 'capablanca' ? 'Capablanca' : last;
    return stars.find((s) => s.split(' ').at(-1).toLowerCase() === last2.toLowerCase() && s[0] === (first[0] || s[0])) || null;
  };
  return (name) => {
    const [last, first] = split(name);
    if (name.startsWith('Duke Karl')) return 'Duke Karl and Count Isouard';
    if (!name.includes(',')) return name.replace(/\s+/g, ' ');
    const fixed = ALIASES[last.toLowerCase()] || star(last, first);
    if (fixed) return fixed;
    if (first.length >= 3) return `${first} ${last}`;
    const options = [...(known.get(`${last} ${first[0] || ''}`.toLowerCase()) || [])].sort((a, b) => b[1] - a[1]);
    const total = options.reduce((n, [, c]) => n + c, 0);
    return options.length && options[0][1] >= 0.9 * total ? `${options[0][0]} ${last}` : `${first ? `${first[0]} ` : ''}${last}`;
  };
}

// ---------- Choosing ----------

/** Takes the best of each decade in turn, so a list isn't all from one era. */
function spread(games, worth, count) {
  const decades = new Map();
  for (const g of games) {
    const decade = Math.floor((g.year || 1900) / 10);
    if (!decades.has(decade)) decades.set(decade, []);
    decades.get(decade).push(g);
  }
  for (const list of decades.values()) list.sort((a, b) => worth(b) - worth(a));
  const picked = [];
  for (let i = 0; picked.length < count && [...decades.values()].some((l) => l[i]); i++) {
    for (const list of decades.values()) if (list[i] && picked.length < count) picked.push(list[i]);
  }
  return picked;
}

function groupBy(games, key) {
  const groups = new Map();
  for (const g of games) {
    const k = key(g);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(g);
  }
  return groups;
}

/** Finds each celebrated game, and stops if any of them is missing or unclear. */
function markGreat(games) {
  const problems = [];
  for (const [white, black, year, clue, name, note] of GREAT_GAMES) {
    const fits = games.filter((g) => g.year === year && surname(g.white).startsWith(white) && surname(g.black).startsWith(black)
      && clue.split(' ').filter(Boolean).every((c) => (/^r\d/.test(c) ? g.round === c.slice(1) : g.sans.some((s) => plain(s) === c))));
    if (fits.length === 1) fits[0].great = [name, note];
    else problems.push(`${name}: ${fits.length} fit\n${fits.map((g) => `   ${g.event} | round ${g.round} | ${g.result} | ${g.sans.length} plies | ...${g.sans.slice(-4).join(' ')} | ${g.source}`).join('\n')}`);
  }
  if (problems.length) throw new Error(problems.join('\n'));
}

async function build(folder) {
  const all = read(folder);
  markGreat(all);
  const asked = all.filter((g) => !g.quick || g.great);
  const studied = await replay(asked);
  const illegal = studied.filter((g) => g.illegal);
  const games = studied.filter((g) => !g.illegal);
  console.log(`${all.length} games read, ${studied.length} replayed, ${illegal.length} with an illegal move left out`);

  const chosen = new Set(games.filter((g) => g.title));
  const nameOf = naming(all);
  const starNames = new Set(Object.values(PLAYERS).map(([name]) => name));
  for (const g of games) { g.names = [nameOf(g.white), nameOf(g.black)]; }

  for (const g of games) if (g.great) chosen.add(g);

  const serious = games.filter((g) => !g.quick && (g.sans.length >= 34 || g.mate));
  const strength = (g) => (g.elo[0] && g.elo[1] ? (Math.min(...g.elo) - 2500) / 100 : g.names.every((n) => starNames.has(n)) ? 2 : 0);
  for (const [name] of Object.values(PLAYERS)) {
    const wins = serious.filter((g) => (g.result === '1-0' && g.names[0] === name) || (g.result === '0-1' && g.names[1] === name));
    const worth = (g) => 1.2 * Math.min(4, g.sacrifice) + Math.min(3, strength(g)) + (g.mate ? 1 : 0) + (g.sans.length <= 70 ? 0.7 : 0);
    const best = [...wins].sort((a, b) => worth(b) - worth(a)).slice(0, 50);
    for (const g of best) { (g.best ??= []).push(name); chosen.add(g); }
  }

  const fill = (groups, target, least, worth) => {
    for (const [, list] of groups) {
      if (list.length < least) continue;
      const have = list.filter((g) => chosen.has(g)).length;
      if (have < target) spread(list.filter((g) => !chosen.has(g)), worth, target - have).forEach((g) => chosen.add(g));
    }
  };
  const lively = (g) => strength(g) + Math.min(3, g.sacrifice) + (g.result === '1/2-1/2' ? 0 : 1);
  const patient = (g) => strength(g) + Math.min(60, g.sans.length - g.ending[1]) / 20 + (g.result === '1/2-1/2' ? 0 : 1);
  fill(groupBy(serious, (g) => familyOf(g.opening[1])), 40, 12, lively);
  fill(groupBy(serious, (g) => gambitOf(g.opening[1])), 30, 4, lively);
  fill(groupBy(serious, (g) => g.ending?.[0]), 80, 1, patient);

  write([...chosen], nameOf);
}

// ---------- Writing ----------

function write(games) {
  const slug = (text) => text.normalize('NFD').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
  const used = new Set();
  const dictionary = () => { const list = []; const at = new Map(); return { list, id: (v) => { if (!at.has(v)) at.set(v, list.push(v) - 1); return at.get(v); } }; };
  const names = dictionary();
  const events = dictionary();
  const openings = dictionary();
  const matches = Object.keys(TITLE_MATCHES);
  const kinds = Object.keys(ENDGAMES);
  const players = Object.values(PLAYERS).map(([name]) => name);
  const shelves = {};
  games.sort((a, b) => (a.year || 0) - (b.year || 0) || matches.indexOf(a.title) - matches.indexOf(b.title));
  const rows = games.map((g) => {
    const hash = createHash('sha256').update(`${g.names}${g.year}${g.event}${g.round}${g.sans}`).digest('hex');
    const id = `${slug(surname(g.white))}-${slug(surname(g.black))}-${g.year}-${hash.slice(0, 5)}`;
    if (used.has(id)) throw new Error(`Two games are called ${id}`);
    used.add(id);
    const event = g.title ? 'World Championship' : g.event.replace(/\s+/g, ' ');
    const round = /^\d/.test(g.round || '') ? g.round.replace(/\.1$/, '') : '';
    (shelves[hash[0]] ??= {})[id] = [g.names[0], g.names[1], g.year, g.result, event, round, g.elo[0], g.elo[1], g.sans.join(' ')];
    return [id, names.id(g.names[0]), names.id(g.names[1]), g.year, ['1-0', '0-1', '1/2-1/2'].indexOf(g.result), events.id(event), round,
      openings.id(g.opening.join(' ')), Math.ceil(g.sans.length / 2), g.sacrifice >= 2 ? 1 : 0,
      g.ending ? [kinds.indexOf(g.ending[0]), g.ending[1]] : 0, matches.indexOf(g.title), (g.best || []).map((n) => players.indexOf(n)), g.great ? [...g.great, g.last] : 0]
      .map((v, i) => (i === 12 && !v.length ? 0 : v));
  });
  const folder = new URL('games/', PUBLIC);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  // Pictures for the cards: where each opening and gambit begins, and a real example of each ending.
  const art = { openings: {}, gambits: {}, endgames: {} };
  const { lines } = JSON.parse(readFileSync(new URL('opening-lines.json', PUBLIC)));
  for (const [full, line] of [...lines].sort((a, b) => a[1].length - b[1].length)) {
    const chess = new Chess();
    line.split(' ').forEach((m) => chess.move(m));
    art.openings[familyOf(full.slice(4))] ??= placement(chess.fen());
    const gambit = gambitOf(full.slice(4));
    if (gambit) art.gambits[gambit] ??= placement(chess.fen());
  }
  for (const g of games.filter((x) => x.ending && x.title).concat(games.filter((x) => x.ending))) {
    if (art.endgames[g.ending[0]]) continue;
    const chess = new Chess();
    g.sans.slice(0, g.ending[1] + 2).forEach((m) => chess.move(m));
    art.endgames[g.ending[0]] = placement(chess.fen());
  }
  const kept = { openings: new Set(games.map((g) => familyOf(g.opening[1]))), gambits: new Set(games.map((g) => gambitOf(g.opening[1]))) };
  for (const [kind, set] of Object.entries(kept)) for (const k of Object.keys(art[kind])) if (!set.has(k)) delete art[kind][k];
  const index = {
    art,
    names: names.list, events: events.list, openings: openings.list,
    matches: matches.map((m) => [Number(m.match(/\d{4}/)[0]), ...TITLE_MATCHES[m]]), players: Object.values(PLAYERS), games: rows,
  };
  writeFileSync(new URL('index.json', folder), JSON.stringify(index));
  for (const [shelf, content] of Object.entries(shelves)) writeFileSync(new URL(`${shelf}.json`, folder), JSON.stringify(content));
  console.log(`${rows.length} games kept`);
}

if (isMainThread) {
  if (!process.argv[2]) throw new Error('Give the folder that holds events/ and players/.');
  await build(process.argv[2]);
}
