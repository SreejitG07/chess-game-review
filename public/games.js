// The Games page: six sections, each split into groups, and each group a list of games that open in Review.
import { ENDGAMES } from './game-kinds.js';
import { RESULTS, groupBy, points, scores, search, slug, unpack } from './library.js';
import { practiceFor } from './practice.js';
import { h, icon } from './ui.js';

const $ = (id) => document.getElementById(id);
const PAGE = 60; // rows shown before "Show more"
const SVG = 'http://www.w3.org/2000/svg';

/** A small picture of a position, from the board part of a FEN. */
function miniBoard(board, flipped = false) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 8 8');
  svg.setAttribute('class', 'mini');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attributes) => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
    svg.append(el);
  };
  add('rect', { width: 8, height: 8, class: 'light' });
  let dark = '';
  for (let y = 0; y < 8; y++) for (let x = (y + 1) % 2; x < 8; x += 2) dark += `M${x} ${y}h1v1h-1z`;
  add('path', { d: dark, class: 'dark' });
  board.split('/').forEach((row, y) => {
    let x = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { x += Number(ch); continue; }
      const piece = document.createElementNS(SVG, 'svg');
      const at = { x: flipped ? 7 - x : x, y: flipped ? 7 - y : y, width: 1, height: 1, viewBox: '1.5 1.5 37 37' };
      for (const [k, v] of Object.entries(at)) piece.setAttribute(k, v);
      const use = document.createElementNS(SVG, 'use');
      use.setAttribute('href', `vendor/pieces.svg#${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toLowerCase()}`);
      piece.append(use);
      svg.append(piece);
      x++;
    }
  });
  return svg;
}

const last = (name) => name.split(' ').at(-1);
const ICONS = { greatest: 'star', championships: 'crown', players: 'medal', openings: 'openings', gambits: 'flame', endgames: 'king' };
const count = (n) => `${n.toLocaleString('en')} ${n === 1 ? 'game' : 'games'}`;
const reviewLink = (g, section, name) => {
  const side = section === 'players' ? (g.black === name ? 'b' : 'w') : g.result === 1 ? 'b' : 'w';
  return `review.html?game=${g.id}${side === 'b' ? '&side=b' : ''}${section === 'endgames' ? `&ply=${g.from}` : ''}`;
};

// ---------- Sections ----------

let games = [];
let sections = {};

function boardCard(href, board, title, line, flipped) {
  return h('a', { class: 'card', href }, miniBoard(board, flipped), h('b', {}, title), h('small', {}, line));
}

function build(data) {
  games = unpack(data);
  const { art } = data;
  const big = (groups, least) => [...groups].filter(([, list]) => list.length >= least).sort((a, b) => b[1].length - a[1].length);
  const byOpening = (label, note, groups, boards) => ({
    label, note,
    groups: groups.map(([name, list]) => ({ key: slug(name), name, line: count(list.length), games: list, board: boards[name] })),
    card: (g, key) => boardCard(`#${key}/${g.key}`, g.board, g.name, g.line),
  });
  const matches = groupBy(games, (g) => (g.match < 0 ? null : g.match));
  sections = {
    greatest: {
      label: 'Greatest', title: 'Greatest games', note: 'The most celebrated games ever played, and what makes each one special.',
      games: games.filter((g) => g.great),
      card: (g) => boardCard(reviewLink(g), g.great.board, g.great.name, `${last(g.white)} - ${last(g.black)}, ${g.year}`, g.result === 1),
    },
    championships: {
      label: 'Championships', title: 'World Championships', note: 'Title matches from 1886 to 2024. The newest come first.',
      groups: data.matches.map(([year, name, line], i) => ({ key: `${year}-${slug(name)}`, year, name, line, games: matches.get(i), table: scores(matches.get(i)) })).reverse(),
      card: (g, key) => {
        const [[, first], [, second]] = g.table;
        const score = h('span', { class: 'score' }, h('i', {}), `${points(first)} - ${points(second)}`);
        score.firstChild.style.setProperty('--share', first / (first + second));
        return h('a', { class: 'card match', href: `#${key}/${g.key}` }, h('span', { class: 'year' }, g.year), h('b', {}, g.name), h('small', {}, g.line), g.table.length === 2 ? score : h('span', { class: 'score' }, count(g.games.length)));
      },
    },
    players: {
      label: 'Players', title: 'Great players', note: 'Up to 50 wins each, picked for sacrifices and strong opponents.',
      groups: data.players.map(([name, line]) => ({ key: slug(name), name, line, games: games.filter((g) => g.best.includes(name)) })),
      card: (g, key) => h('a', { class: 'card player-card', href: `#${key}/${g.key}` },
        h('span', { class: 'initials' }, g.name.split(' ').map((w) => w[0]).filter((_, i, all) => i === 0 || i === all.length - 1).join('')),
        h('span', {}, h('b', {}, g.name), h('small', {}, g.line))),
    },
    openings: { ...byOpening('Openings', 'Every game sorted by how it began.', big(groupBy(games, (g) => g.family), 12), art.openings), title: 'By opening' },
    gambits: { ...byOpening('Gambits', 'Games where a pawn or more is offered early for faster play.', big(groupBy(games, (g) => g.gambit), 4), art.gambits), title: 'By gambit' },
    endgames: {
      label: 'Endgames', title: 'By endgame', note: 'Sorted by the pieces left at the end. Each game opens where the ending begins.',
      groups: Object.entries(ENDGAMES).map(([kind, name]) => {
        const list = games.filter((g) => g.ending === kind);
        return { key: kind, name, line: count(list.length), games: list, board: art.endgames[kind] };
      }).filter((g) => g.games.length >= 4),
      card: (g, key) => boardCard(`#${key}/${g.key}`, g.board, g.name, g.line),
    },
  };
}

// ---------- Lists of games ----------

function row(g, section, name) {
  const player = (who, won) => h(won ? 'b' : 'span', {}, who);
  return h('li', {}, h('a', { class: 'game', href: reviewLink(g, section, name) },
    h('span', { class: 'who' }, player(g.white, g.result === 0), ' - ', player(g.black, g.result === 1),
      g.great && h('em', {}, g.great.name), !g.great && g.sacrifice && h('em', {}, 'Sacrifice')),
    h('span', { class: 'outcome' }, RESULTS[g.result]),
    h('span', { class: 'what' }, g.opening),
    h('span', { class: 'when' }, `${g.event.replace(new RegExp(`\\s*${g.year}$`), '')}${g.match >= 0 && g.round ? `, game ${g.round}` : ''}, ${g.year}`),
    h('span', { class: 'long' }, g.moves === 1 ? 'Forfeit' : `${g.moves} moves`)));
}

function list(found, section, name) {
  const ul = h('ul', { class: 'rows' });
  const more = h('button', { class: 'secondary more', onclick: () => add() });
  let shown = 0;
  const add = () => {
    ul.append(...found.slice(shown, shown + PAGE).map((g) => row(g, section, name)));
    shown = Math.min(found.length, shown + PAGE);
    more.hidden = shown === found.length;
    more.textContent = `Show more (${(found.length - shown).toLocaleString('en')} left)`;
  };
  add();
  return [ul, more];
}

/** The part of an opening's name after its family: "Sicilian Defense: Najdorf Variation, English Attack" gives "Najdorf Variation". */
const variation = (g) => g.opening.split(':')[1]?.split(',')[0].trim() || null;

function groupPage(key, group) {
  const section = sections[key];
  const newest = key === 'championships' ? group.games : [...group.games].sort((a, b) => b.year - a.year);
  const holder = h('div', {});
  const show = (found) => holder.replaceChildren(...list(found, key, group.name));
  const kinds = key === 'openings' ? [...groupBy(newest, variation)].filter(([, l]) => l.length >= 4).sort((a, b) => b[1].length - a[1].length).slice(0, 10) : [];
  const chips = kinds.length > 1 && h('div', { class: 'chips' }, ...[['All', newest], ...kinds].map(([name, found], i) => {
    const chip = h('button', { onclick: () => {
      for (const c of chip.parentNode.children) c.setAttribute('aria-pressed', String(c === chip));
      show(found);
    } }, name);
    chip.setAttribute('aria-pressed', String(i === 0));
    return chip;
  }));
  const line = group.table?.length > 2 ? group.table.map(([who, n]) => `${last(who)} ${points(n)}`).join(', ')
    : group.table ? `${group.line}, ${points(group.table[0][1])} - ${points(group.table[1][1])}` : group.line;
  show(newest);
  return [
    h('a', { class: 'back', href: `#${key}` }, section.title),
    h('div', { class: 'group-head' }, group.board && miniBoard(group.board),
      h('div', {}, h('h2', {}, group.year ? `${group.year}: ${group.name}` : group.name), h('p', {}, line),
        practiceFor(group.key) && h('a', { class: 'secondary practise', href: `play.html?computer&opening=${group.key}` }, icon('computer'), 'Practise this opening'))),
    chips, holder,
  ].filter(Boolean);
}

function cards(key, some) {
  const { groups, games: own, card } = sections[key];
  return h('div', { class: `cards ${key}${some ? ' strip' : ''}` }, ...(groups || own).slice(0, some).map((x) => card(x, key)));
}

function sectionPage(key) {
  const { title, note } = sections[key];
  return [h('div', { class: 'section-head' }, h('div', {}, h('h2', { class: 'with-ico' }, icon(ICONS[key]), title), h('p', {}, note))), cards(key)];
}

/** One great game a day, large, above a taste of every section. */
function overview() {
  const great = sections.greatest.games;
  const g = great[Math.floor(Date.now() / 86400000) % great.length];
  const hero = h('section', { class: 'hero' }, miniBoard(g.great.board, g.result === 1),
    h('div', {}, h('h2', {}, g.great.name), h('p', { class: 'players' }, `${g.white} - ${g.black}, ${g.year}`), h('p', {}, g.great.note),
      h('a', { class: 'primary', href: reviewLink(g) }, 'Play through this game')));
  return [hero, ...Object.entries(sections).map(([key, { title, groups, games: own }]) => h('section', {},
    h('div', { class: 'section-head' }, h('h2', { class: 'with-ico' }, icon(ICONS[key]), title), h('a', { href: `#${key}` }, `See all ${(groups || own).length}`)),
    cards(key, key === 'players' ? 8 : 6)))];
}

// ---------- Moving around ----------

function show() {
  const [key, group] = decodeURIComponent(location.hash.slice(1)).split('/');
  const text = $('search').value.trim();
  const section = sections[key];
  for (const a of $('tabs').children) {
    if (!text && a.hash === `#${section ? key : ''}`) { a.setAttribute('aria-current', 'true'); a.scrollIntoView({ block: 'nearest', inline: 'center' }); } else a.removeAttribute('aria-current');
  }
  const chosen = section?.groups?.find((g) => g.key === group);
  document.title = `${chosen?.name || section?.title || 'Games'} - Rookwise`;
  if (text) {
    const found = search(games, text).sort((a, b) => !!b.great - !!a.great || b.year - a.year);
    $('view').replaceChildren(h('div', { class: 'section-head' }, h('h2', {}, found.length ? `${count(found.length)} found` : 'No games found')),
      ...(found.length ? list(found) : [h('p', {}, 'Try a surname, an opening such as Najdorf, or a year.')]));
  } else $('view').replaceChildren(...(chosen ? groupPage(key, chosen) : section ? sectionPage(key) : overview()));
}

window.addEventListener('hashchange', () => { $('search').value = ''; show(); scrollTo(0, 0); });
$('search').addEventListener('input', show);

try {
  const response = await fetch('games/index.json');
  if (!response.ok) throw new Error(response.status);
  build(await response.json());
  $('tabs').replaceChildren(h('a', { href: '#' }, icon('all'), 'All'), ...Object.entries(sections).map(([key, { label }]) => h('a', { href: `#${key}` }, icon(ICONS[key]), label)));
  show();
} catch (e) {
  console.error(e);
  $('view').replaceChildren(h('p', {}, 'The games could not be loaded. Reload the page to try again.'));
}
