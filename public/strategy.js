// The coach in games against the computer: what kind of position this is, the plan that suits it, why strong players
// choose that plan, and when it is right. A plan is only offered if a move the engine rates among the best follows it.
import { achievementDetails, toWhite, verdict, winChance } from './review.js';
import { NAME, SIDE, VALUE, at, exchangeGain, hanging, list, materialSwing, other, pieces, playUci } from './tactics.js';
import {
  badBishops, chainWing, distance, height, inFront, kingZone, knightPath, outposts, passedPawns, pawnBreaks, reach, readPosition, shield, weakPawns,
} from './position.js';
import { Chess } from './vendor/chess.js';

const COLORS = { plan: '#7a5ef0', target: '#ffc566', danger: '#ff7d74' };
const arrow = (from, to, kind = 'plan') => ({ from, to, color: COLORS[kind] });
const CLOSE = 4; // percent of winning chances a move may give up and still count as good

/** Engine lines for every move, best first. A search cut short can list a move twice, so the deepest line wins. */
function rankLines(lines, turn) {
  const byMove = new Map();
  for (const l of lines) if (!byMove.has(l.pv[0]) || byMove.get(l.pv[0]).depth < l.depth) byMove.set(l.pv[0], l);
  const ranked = [...byMove.values()].map((line) => ({ line, score: toWhite(line, turn) }))
    .map((r) => ({ ...r, chance: winChance(r.score, turn) }))
    .sort((a, b) => b.chance - a.chance || (b.line.cp ?? 0) - (a.line.cp ?? 0));
  return ranked;
}

/**
 * @param fen   the position, with the player to move
 * @param lines engine lines for its legal moves
 * @param prev  the move played just before, if any
 * @returns up to three plans, the most useful first: { key, title, parts: [{ label, text, arrows, marks }], move }.
 *          `move` is one more part, naming a move, for when the player asks to see it.
 */
export function advise(fen, lines, prev) {
  const chess = new Chess(fen);
  const me = chess.turn();
  const legal = new Map(chess.moves({ verbose: true }).map((m) => [m.lan, m]));
  const ranked = rankLines(lines, me).filter((r) => legal.has(r.line.pv[0]))
    .map((r) => ({ ...r, move: legal.get(r.line.pv[0]) }));
  if (!ranked.length) return [];
  const [best] = ranked;
  for (const r of ranked) r.loss = best.chance - r.chance;
  const good = ranked.filter((r) => r.loss <= CLOSE);
  const facts = readPosition(chess);
  const ctx = { fen, chess, me, them: other(me), legal: [...legal.values()], ranked, good, best, facts, prev };

  const plans = THEMES.flatMap((theme) => theme(ctx) || []).flatMap((p) => {
    const fit = good.find((r) => p.fits(r.move));
    return fit ? [{ ...p, fit }] : [];
  }).sort((a, b) => b.weight - a.weight);
  const urgent = plans[0]?.urgent;
  const shown = urgent ? plans.slice(0, 1) : plans.slice(0, 3);
  const usual = best.move.captured || /[+#]/.test(best.move.san) ? forcing(ctx) : patience(ctx);
  return (shown.length ? shown : [{ ...usual, fit: best }]).map((p) => build(p, ctx));
}

function build({ key, title, now, plan, why, when, mind, arrows = [], marks = [], fit, urgent }, ctx) {
  const { fen, me, best, prev, facts } = ctx;
  const kind = { closed: 'The position is closed. ', open: 'The position is open. ', mixed: '' }[facts.kind];
  const picture = { arrows: arrows.map((a) => arrow(...a)), marks };
  const plain = { arrows: [], marks };
  const { move, score, line } = fit;
  const does = achievementDetails(fen, move.lan, { prev, line: line.pv, score });
  const about = does.length ? `It ${list(does.map((d) => d.text))}.` : 'It makes no threat yet, but it helps the plan.';
  const gap = best.move.lan === move.lan ? 'It is also the engine\'s first choice.'
    : `The engine's first choice is ${best.move.san}, but there is very little between them.`;
  return {
    key,
    title,
    parts: [
      { label: 'What is going on', text: `${urgent || facts.endgame ? '' : kind}${now} Right now it is ${verdict(best.score)}.`, ...plain },
      { label: 'The plan', text: plan, ...picture },
      { label: 'Why strong players do it', text: why, ...picture },
      { label: 'When to do it', text: when, ...picture },
      { label: 'The psychology', text: mind, ...plain },
    ],
    move: {
      label: 'A move that fits',
      text: `${move.san}. ${about} ${gap}`,
      arrows: [arrow(move.from, move.to), ...does.flatMap((d) => d.arrows).filter(([from, to]) => from !== move.from && from !== to).map(([f, t]) => arrow(f, t, 'target'))],
      marks: does.flatMap((d) => d.marks),
    },
  };
}

// ---------- Helpers for the plans ----------

const after = (fen, move) => { const c = new Chess(fen); playUci(c, move.lan); return c; };
const isMinor = (type) => type === 'n' || type === 'b';
const castles = (m) => /[kq]/.test(m.flags);
const own = (ctx, type) => pieces(ctx.chess, ctx.me).filter((p) => p.type === type).map((p) => p.square);
/** Does this move swap a piece, or offer to swap it, for one worth about as much? */
function trades({ fen, them }, m) {
  if (m.piece === 'p' || m.piece === 'k') return false;
  const even = (type) => type !== 'p' && Math.abs(VALUE[type] - VALUE[m.piece]) <= 1;
  const next = after(fen, m);
  const defended = next.attackers(m.to, them);
  if (m.captured) return even(m.captured) && defended.length > 0;
  return defended.some((s) => next.get(s).type === m.piece) && exchangeGain(next, m.to) === 0;
}
const attackersAfter = ({ fen, me }, m, square) => after(fen, m).attackers(square, me).length;
/** Is the first step of this route one of the good moves? */
const playable = ({ good }, [from, to]) => good.some((r) => r.move.from === from && r.move.to === to);
const moreOn = (ctx, m, square) => attackersAfter(ctx, m, square) > ctx.chess.attackers(square, ctx.me).length;

// ---------- Moments that cannot wait ----------

function inCheck({ chess, facts, me, them, ranked }) {
  if (!chess.isCheck()) return null;
  const from = chess.attackers(facts.kings[me], them);
  return {
    key: 'check', weight: 100, urgent: true, title: 'You are in check',
    now: ranked.length === 1 ? 'You have only one legal move.' : `You have ${ranked.length} legal ways out.`,
    plan: 'Go through the three ways out in order: take the piece that is checking you, block the check, or move the king.',
    why: 'Strong players look at the capture first, because it can end the attack at once. They move the king last, because that often costs the right to castle.',
    when: 'Block when the blocking piece is defended. Move the king when the new square is safer than the old one, not only free of check.',
    mind: 'A check feels like a blow, so people answer it too fast. Many checks are harmless. Take a breath and compare all the answers.',
    arrows: from.map((s) => [s, facts.kings[me], 'danger']), marks: [facts.kings[me]], fits: () => true,
  };
}

function takeBack({ prev, best }) {
  if (!prev?.captured || best.move.to !== prev.to || !best.move.captured) return null;
  return {
    key: 'recapture', weight: 98, urgent: true, title: 'Finish the trade first',
    now: `Your ${NAME[prev.captured]} was just taken on ${prev.to}.`,
    plan: `Take back on ${prev.to}. If more than one piece can do it, work out which one ends up better placed.`,
    why: 'Strong players count the trade to its end before they think about anything else. A plan is worth little if you are a piece down.',
    when: 'Take back at once unless you have a check or a bigger threat that has to be answered first.',
    mind: 'Losing a piece makes people want revenge somewhere else on the board. Stay with the square where the trade is happening.',
    marks: [prev.to], fits: (m) => m.to === prev.to,
  };
}

function chance({ fen, me, best, good, ranked }) {
  const { score, line, move } = best;
  const mate = score.mate !== undefined && best.chance === 100;
  const swing = mate ? null : materialSwing(fen, line.pv, me);
  const free = move.captured && exchangeGain(new Chess(fen), move.to) > 0;
  const rare = good.length <= 2 && ranked.length > 5;
  if (!mate && !((free || (swing.net > 0 && best.chance >= 45)) && rare)) return null;
  return {
    key: 'chance', weight: 97, urgent: true, title: mate ? 'There is a checkmate here' : 'There is a chance to win something',
    now: mate ? `You can force mate in ${Math.abs(score.mate)}.` : 'One of your moves is much stronger than the rest.',
    plan: `Leave long-term plans for now. Look at every check, then every capture, then every threat. Start with your ${NAME[move.piece]}.`,
    why: 'Strong players look for forcing moves before anything else, because the opponent has only a few answers and you can see further ahead.',
    when: 'Do this whenever the enemy king is short of squares, or an enemy piece has no defender. Before you play it, ask what their best reply is.',
    mind: 'A good chance often comes right after the opponent relaxes. People miss it because they are still following their old plan.',
    marks: [move.from], fits: (m) => m.lan === move.lan,
  };
}

function danger({ fen, me, them, chess, best }) {
  const loose = [...hanging(fen, me)].sort((a, b) => b[1].gain - a[1].gain);
  if (!loose.length) return null;
  const [square, { type, gain }] = loose[0];
  const answers = (m) => (m.from === square ? !hanging(after(fen, m).fen(), me).has(m.to) : !hanging(after(fen, m).fen(), me).has(square));
  if (!answers(best.move)) return null;
  return {
    key: 'danger', weight: gain >= 2 ? 95 : 75, urgent: gain >= 2, title: `Look after your ${NAME[type]}`,
    now: `Your ${NAME[type]} on ${square} can be taken, and you would lose material.`,
    plan: 'You have four answers: move it, defend it, take the attacker, or make a bigger threat of your own.',
    why: 'Strong players ask one question after every enemy move: what does it threaten? They deal with that before they return to their plan.',
    when: 'Defend when the piece already stands well. Move it when defending would tie another piece down. Counter-attack only if your threat is worth more.',
    mind: 'When you are busy with your own idea it is easy to miss theirs. Looking from the opponent\'s side of the board for a moment fixes most of that.',
    arrows: chess.attackers(square, them).map((s) => [s, square, 'danger']), marks: [square], fits: answers,
  };
}

function critical({ good, ranked, best }) {
  if (good.length > 2 || ranked.length < 8 || (ranked[good.length]?.loss ?? 0) < 12) return null;
  return {
    key: 'critical', weight: 80, urgent: true, title: 'This is a critical moment',
    now: `Only ${good.length === 1 ? 'one move keeps' : 'two moves keep'} your position together. The others give away a lot.`,
    plan: `Spend your time here. Ask what the opponent wants to play next, then look for the move that stops it. Look closely at your ${NAME[best.move.piece]}.`,
    why: 'Strong players do not use the same time on every move. They play the easy moves quickly and save their energy for moments like this one.',
    when: 'Slow down when pieces are in contact, when kings are open, or when a trade is about to change the pawns for good.',
    mind: 'A critical moment rarely announces itself. If every move looks a little uncomfortable, that feeling is a sign to stop and calculate.',
    marks: [best.move.from], fits: () => true,
  };
}

// ---------- Opening ----------

function develop({ chess, me, fen, facts }) {
  const back = me === 'w' ? '1' : '8';
  const home = [['b', 'n'], ['c', 'b'], ['f', 'b'], ['g', 'n']].map(([f, t]) => [f + back, t])
    .filter(([s, t]) => { const p = chess.get(s); return p?.color === me && p.type === t; }).map(([s]) => s);
  const move = Number(fen.split(' ')[5]);
  if (facts.endgame || move > 14 || home.length < 2) return null;
  return {
    key: 'develop', weight: 70 + home.length, title: 'Get your pieces out',
    now: `${home.length === 4 ? 'Four' : home.length === 3 ? 'Three' : 'Two'} of your knights and bishops are still at home.`,
    plan: 'Bring a new piece out with every move. Aim knights and bishops at the four center squares, then castle.',
    why: 'Strong players count active pieces, not only points. Three pieces in play against one is like having an extra army for a few moves. Paul Morphy won many of his famous games this way.',
    when: 'Do this until both knights and bishops are out and the king is safe. Break the rule only to win something or to stop a real threat.',
    mind: 'An early attack with one or two pieces is tempting because it feels active. A calm opponent chases those pieces and gets their own out for free.',
    marks: home, fits: (m) => (isMinor(m.piece) && home.includes(m.from)) || castles(m) || (m.piece === 'p' && move <= 3 && 'cde'.includes(m.to[0])),
  };
}

function castle({ legal, facts, me, them }) {
  const moves = legal.filter(castles);
  if (!moves.length || (facts.endgame && !facts.queens)) return null;
  return {
    key: 'castle', weight: 69, title: 'Put your king away',
    now: 'Your king is still in the center, and you can castle now.',
    plan: 'Castle. The king gets a wall of pawns and a rook joins the game in the same move.',
    why: 'Strong players castle before the center opens, not after. Once the d and e files open, a king in the middle is hit by every rook and queen.',
    when: `Castle on the side where your pawns have not moved.${facts.files.some((f) => 'de'.includes(f.name) && !f[them]) ? ' A center file is already open for them, so it matters now.' : ' If the center is locked shut, you can wait a move or two.'}`,
    mind: 'Castling feels like a quiet move, so people delay it for something exciting. Then one check stops it for the rest of the game.',
    marks: [facts.kings[me]], fits: castles,
  };
}

// ---------- Closed positions ----------

function knightsWhenClosed(ctx) {
  const { chess, facts, me } = ctx;
  const knights = own(ctx, 'n');
  if (facts.kind !== 'closed' || !knights.length) return null;
  const bad = badBishops(chess, facts, me)[0];
  const posts = outposts(facts, me).filter((s) => !knights.includes(s));
  const route = posts.flatMap((to) => knights.map((k) => knightPath(chess, k, to, facts)))
    .filter((p) => p && p.length <= 4 && playable(ctx, p)).sort((a, b) => a.length - b.length)[0];
  const improves = (m) => m.piece === 'n' && (route ? m.from === route[0] && m.to === route[1] : height(m.to, me) > height(m.from, me));
  return {
    key: 'closed', weight: 64, title: 'Use your knights here, not your bishops',
    now: `The pawns are locked together, so long lines are blocked.${bad ? ` Your bishop on ${bad.square} is stuck behind your own pawns.` : ''}`,
    plan: route
      ? `Bring the knight on ${route[0]} to ${route.at(-1)}. No enemy pawn can chase it away from there.`
      : 'Move your knights towards the enemy side of the board. They can jump over the locked pawns, and bishops and rooks cannot.',
    why: 'A bishop needs open lines and a knight does not. That is why strong players will give a bishop for a knight when the pawns lock. Aron Nimzowitsch and Tigran Petrosian built whole games on it.',
    when: `Do this while the pawns stay locked. If the center is about to open, keep your bishops, because they get stronger with every pawn that leaves.${bad ? ` If you can swap the bishop on ${bad.square} for a knight, that is usually a good deal.` : ''}`,
    mind: 'In a blocked game people get impatient and force something. You have time here. Take three or four quiet moves to move one knight, and let the opponent be the one who gets restless.',
    arrows: route ? route.slice(1).map((s, i) => [route[i], s]) : [], marks: route ? [route.at(-1)] : knights, fits: improves,
  };
}

function breakThrough(ctx) {
  const { facts, legal, ranked, me, chess } = ctx;
  if (facts.endgame || facts.kind === 'open' || !facts.locked.length) return null;
  const lossOf = (b) => ranked.find((r) => r.move.from === b.from && r.move.to === b.to)?.loss ?? 100;
  const breaks = pawnBreaks(legal, facts).filter((b) => b.hits.some((s) => 'cdef'.includes(s[0]))).map((b) => ({ ...b, loss: lossOf(b) })).filter((b) => b.loss <= 15)
    .sort((a, b) => a.loss - b.loss);
  const [b] = breaks;
  if (!b) return null;
  const ready = b.loss <= CLOSE;
  return {
    key: 'break', weight: ready ? 62 : 55, title: ready ? 'Open the game with a pawn' : 'Prepare a pawn break',
    now: 'Some pawns are blocked, so your pieces will not get through until a pawn opens a line.',
    plan: ready ? `Push or take with the pawn on ${b.from}, going to ${b.to}. It challenges the pawn on ${b.hits[0]} and opens a line for your pieces.`
      : `Aim for the pawn move to ${b.to}, but support it first. Bring one more piece to guard ${b.to}.`,
    why: 'When a position is stuck, pieces cannot unlock it, only pawns can. Strong players ask "what is my pawn break?" and arrange every piece around that one move.',
    when: 'Play it when your pieces already point at the line that will open, and yours is the safer king. If the opponent is better placed for an open game, keep it closed.',
    mind: 'A break cannot be taken back, so people put it off for ever or rush it. Threatening it for a few moves makes the opponent defend, and that alone helps you.',
    arrows: [[b.from, b.to], ...b.hits.filter((s) => s !== b.to).map((s) => [b.to, s, 'target'])], marks: [],
    fits: (m) => (ready ? m.from === b.from && m.to === b.to : m.piece !== 'p' && m.piece !== 'k' && !m.captured && chess.get(b.to) === undefined && moreOn({ fen: ctx.fen, me, chess }, m, b.to)),
  };
}

function playOnWing({ facts, me }) {
  if (facts.kind !== 'closed' || facts.endgame) return null;
  const chain = chainWing(facts, me);
  if (!chain) return null;
  const files = chain.wing === 'king' ? 'fgh' : 'abc';
  const side = chain.wing === 'king' ? 'kingside' : 'queenside';
  return {
    key: 'wing', weight: 54, title: `Play on the ${side}`,
    now: `The center is locked. Your pawns on ${chain.base} and ${chain.front} point at the ${side}.`,
    plan: `Play where your pawns point. Move pawns and pieces up on the ${side} and gain space there.`,
    why: 'You have more room on that side, so your pieces get there faster than the defenders. In the King\'s Indian, strong players race on opposite sides for exactly this reason.',
    when: 'Do it when the center cannot open. If it can, an attack on the side is usually met by a counter in the middle.',
    mind: 'It is tempting to answer everything the opponent does on their side. In a race, one useful move of your own is often better than one more defence.',
    arrows: [[chain.base, chain.front]], marks: [chain.front], fits: (m) => files.includes(m.to[0]) && !castles(m) && m.piece !== 'k' && height(m.to, me) >= 4 && height(m.to, me) > height(m.from, me),
  };
}

// ---------- Middlegame plans ----------

function outpost(ctx) {
  const { facts, me, chess } = ctx;
  if (facts.kind === 'closed') return null; // the closed plan already covers it
  const knights = own(ctx, 'n');
  const route = outposts(facts, me).filter((s) => !knights.includes(s)).flatMap((to) => knights.map((k) => knightPath(chess, k, to, facts)))
    .filter((p) => p && p.length <= 4 && playable(ctx, p)).sort((a, b) => a.length - b.length)[0];
  if (!route) return null;
  const to = route.at(-1);
  return {
    key: 'outpost', weight: 58, title: `Put a knight on ${to}`,
    now: `${to} is a strong square for you. Your pawn guards it and no enemy pawn can attack it.`,
    plan: `Bring the knight from ${route[0]} to ${to}${route.length > 2 ? `, going by ${list(route.slice(1, -1))}` : ''}.`,
    why: 'A knight that cannot be chased away ties the opponent down for the whole game. Garry Kasparov beat Anatoly Karpov in 1985 with a knight on d3 that froze nearly every black piece.',
    when: 'Do it when the square is safe for good. If the opponent can swap the knight off at once, trade the piece that would do that first.',
    mind: 'A knight deep in their position is annoying to live with. Opponents often give up a pawn or a better piece just to get rid of it.',
    arrows: route.slice(1).map((s, i) => [route[i], s]), marks: [to], fits: (m) => m.from === route[0] && m.to === route[1],
  };
}

function rookToFile(ctx) {
  const { facts, me, them } = ctx;
  const rooks = own(ctx, 'r');
  const files = facts.files.filter((f) => !f[me] && !rooks.some((s) => s[0] === f.name)).sort((a, b) => Number(b.open) - Number(a.open));
  if (!rooks.length || !files.length) return null;
  const f = files.find((x) => ctx.good.some((r) => r.move.piece === 'r' && r.move.to[0] === x.name));
  if (!f) return null;
  const go = ctx.good.find((r) => r.move.piece === 'r' && r.move.to[0] === f.name).move;
  return {
    key: 'file', weight: f.open ? 60 : 53, title: `Give your rook the ${f.name} file`,
    now: f.open ? `There are no pawns on the ${f.name} file, and none of your rooks is using it.` : `You have no pawn on the ${f.name} file, so a rook there looks straight at the enemy pawn.`,
    plan: `Put a rook on the ${f.name} file. Later, put the second rook behind it and aim for the ${me === 'w' ? '7th' : '2nd'} rank.`,
    why: 'A rook behind its own pawns does almost nothing. On an open file it can enter the enemy position, and there it attacks pawns from the side, where they cannot defend each other.',
    when: `Do it when a file has just opened, or is about to. Being first matters, because the side that holds the file decides who gets in.${f.open && ctx.chess.attackers(`${f.name}${them === 'w' ? 1 : 8}`, them).length ? ' If they answer with a rook too, bring your second one behind yours.' : ''}`,
    mind: 'If you do not know what to do, look at your rooks. They are the pieces people forget, because in most games they start by doing nothing.',
    arrows: [[go.from, go.to]], marks: [], fits: (m) => m.piece === 'r' && m.to[0] === f.name,
  };
}

function attackPawn(ctx) {
  const { facts, them, chess, me } = ctx;
  const target = weakPawns(facts, them).map((s) => ({ s, gap: chess.attackers(s, them).length - chess.attackers(s, me).length })).sort((a, b) => a.gap - b.gap)[0]?.s;
  if (!target) return null;
  return {
    key: 'weak', weight: facts.endgame ? 57 : 51, title: `Attack the weak pawn on ${target}`,
    now: `The pawn on ${target} has no pawn that can defend it, so pieces have to.`,
    plan: `Aim one more piece at ${target}. Keep adding until they run out of defenders. Also try to control ${inFront(target, them)}, the square in front of it, so that it cannot run away.`,
    why: 'Every piece that guards a weak pawn is a piece that does nothing else. Strong players often do not even want to win it. They want the defenders stuck there, and then they switch to the other side.',
    when: 'Do it when the position is calm and there is no attack on your king. Weak pawns do not go away, so there is no hurry.',
    mind: 'Defending the same pawn move after move is tiring, and tired players make mistakes. Magnus Carlsen wins many level-looking games with exactly this kind of pressure.',
    arrows: chess.attackers(target, me).map((s) => [s, target, 'target']), marks: [target],
    fits: (m) => m.piece !== 'p' && m.piece !== 'k' && m.to !== target && moreOn(ctx, m, target),
  };
}

function attackKing(ctx) {
  const { facts, me, them, chess } = ctx;
  const king = facts.kings[them];
  const guard = shield(facts, them).length;
  const zone = kingZone(king);
  const aimed = pieces(chess, me).filter((p) => !'pk'.includes(p.type) && zone.some((s) => chess.attackers(s, me).includes(p.square)));
  if (!own(ctx, 'q').length || facts.endgame || guard > 1 || aimed.length < 2) return null;
  const count = (c) => pieces(c, me).filter((p) => !'pk'.includes(p.type) && zone.some((s) => c.attackers(s, me).includes(p.square))).length;
  return {
    key: 'attack', weight: 61, title: 'Go for the king',
    now: `The enemy king on ${king} has ${guard ? 'only one pawn' : 'no pawns'} in front of it, and ${aimed.length === 2 ? 'two' : aimed.length === 3 ? 'three' : 'several'} of your pieces already look that way.`,
    plan: 'Bring one more piece towards the king before you start giving checks. Count attackers against defenders. You want at least one more than they have.',
    why: 'Mikhail Tal did not count every line to the end. He saw that the opponent had fewer defenders near the king than he had attackers, and that finding the right defence every move is very hard.',
    when: 'Attack when you have more pieces near their king than they do, and your own king is safe. Keep the queens on. If the attack slows down, stop and improve a piece.',
    mind: 'Being attacked is stressful even when the defence holds. Quiet moves that add a piece are often scarier than checks, because the opponent has to guess what is coming.',
    arrows: aimed.map((p) => [p.square, king, 'target']), marks: [king], fits: (m) => m.piece !== 'k' && count(after(ctx.fen, m)) > aimed.length,
  };
}

function longDiagonals(ctx) {
  const { facts, me, chess, fen } = ctx;
  const bishops = own(ctx, 'b');
  if (facts.kind !== 'open' || !bishops.length || facts.endgame) return null;
  const theirs = pieces(chess, other(me)).filter((p) => p.type === 'b').length;
  return {
    key: 'open', weight: 52 + (bishops.length === 2 && theirs < 2 ? 5 : 0), title: 'Give your bishops long lines',
    now: `The center pawns are gone, so lines are open.${bishops.length === 2 && theirs < 2 ? ' You have both bishops and they do not.' : ''}`,
    plan: 'Put your bishops on long diagonals where they see across the whole board, and keep them. Avoid locking the center again with your own pawns.',
    why: 'In an open position a bishop can attack and defend at the same time from far away, and a knight needs several moves to cross the board. That is why strong players prefer two bishops when lines are open.',
    when: 'Do it when the center is open or about to open. If the pawns lock again, this turns around and knights become the better pieces.',
    mind: 'Open positions punish slow moves. Before each move ask if the piece does something useful straight away. If it does not, look for one that does.',
    marks: bishops,
    fits: (m) => {
      if (m.piece !== 'b') return false;
      const next = new Chess(after(fen, m).fen().replace(` ${other(me)} `, ` ${me} `).replace(/ [a-h][36] /, ' - '));
      return reach(next, m.to, facts) > reach(chess, m.from, facts);
    },
  };
}

function tradeWhenAhead(ctx) {
  const lead = ctx.facts.points[ctx.me] - ctx.facts.points[ctx.them];
  if (lead < 2 || ctx.best.chance < 55) return null;
  return {
    key: 'ahead', weight: 62, title: 'You are ahead, so trade pieces',
    now: `You have ${lead} points more material than your opponent.`,
    plan: 'Swap pieces of the same value when you can, but keep your pawns. Queens are the best trade of all.',
    why: 'An extra piece matters more when fewer are left. Eight against seven is close, two against one is not. Strong players like José Raúl Capablanca simply trade down to an ending that wins itself.',
    when: 'Trade when it does not make your own position worse. Do not trade your last pawns, because you need one to make a new queen.',
    mind: 'When we are winning we want to finish in style. That gives the opponent chances. The boring way is the strong way here, and it is also the one that takes away their hope.',
    fits: (m) => trades(ctx, m),
  };
}

function complicate(ctx) {
  const lead = ctx.facts.points[ctx.me] - ctx.facts.points[ctx.them];
  if (lead > -2 || ctx.best.chance > 40 || ctx.facts.endgame) return null;
  return {
    key: 'behind', weight: 56, title: 'You are behind, so make it difficult',
    now: `You are ${-lead} points of material down.`,
    plan: 'Keep your pieces on the board, above all the queen. Make threats, so that the opponent has to find good moves again and again.',
    why: 'Every trade brings the opponent closer to an easy win. Strong players in trouble look for the move that is hardest to answer, not the one that loses most slowly.',
    when: 'Do this when quiet play clearly loses. If you can win the material back by force, do that first.',
    mind: 'The side that is winning often relaxes or becomes afraid of losing the win. Players who stay calm when they are behind save many games because of that.',
    fits: (m) => !trades(ctx, m) && m.piece !== 'k'
      && achievementDetails(ctx.fen, m.lan, {}).some((d) => /threatens|forks|pins|skewers|check/.test(d.text)),
  };
}

function freeYourself(ctx) {
  const { facts, me, them } = ctx;
  const room = (c) => facts.pawns[c].filter((s) => height(s, c) >= 5).length + facts.pawns[c].filter((s) => height(s, c) === 4 && 'cdef'.includes(s[0])).length;
  if (facts.endgame || room(them) - room(me) < 2) return null;
  return {
    key: 'cramped', weight: 50, title: 'You are short of space, so trade a piece',
    now: 'Their pawns are further up the board, and your pieces are in each other\'s way.',
    plan: 'Swap off one or two pieces. The ones that stay will have more room.',
    why: 'A small room is fine for two people and bad for six. Strong players with less space look for trades, and players with more space avoid them.',
    when: 'Do it when you cannot challenge their center with a pawn yet. Once you have room, stop trading unless it helps you.',
    mind: 'A cramped position makes people panic and throw pawns forward. It is often safer than it feels. Stay solid and let them prove they can break in.',
    fits: (m) => trades(ctx, m),
  };
}

// ---------- Passed pawns and endgames ----------

function pushPassed(ctx) {
  const { facts, me, chess } = ctx;
  const pawn = passedPawns(facts, me).find((s) => height(s, me) >= (facts.endgame ? 3 : 5));
  if (!pawn) return null;
  const next = inFront(pawn, me);
  return {
    key: 'passed', weight: facts.endgame ? 66 : 59, title: `Your pawn on ${pawn} is your big chance`,
    now: `No enemy pawn can stop your pawn on ${pawn}. It is ${8 - height(pawn, me)} steps from becoming a queen.`.replace('1 steps', 'one step'),
    plan: chess.get(next) ? `${next} is blocked. Drive the blocker away, or keep it busy so that your other pieces are free.`
      : `Push it when ${next} is safe. If it is not, first bring a piece to guard that square. A rook belongs behind the pawn.`,
    why: 'A passed pawn forces the opponent to use a real piece just to watch it. Strong players use that: the pawn holds the defenders on one side, and they win on the other.',
    when: 'Push it when it is supported and pieces have been traded. With many pieces on the board it can run too far ahead and get lost.',
    mind: 'A pawn close to queening makes the opponent look at nothing else. That is when they miss things on the other side of the board.',
    arrows: chess.get(next) ? [] : [[pawn, next]], marks: [pawn],
    fits: (m) => m.from === pawn || (m.piece === 'r' && m.to[0] === pawn[0] && height(m.to, me) < height(pawn, me)) || (m.piece !== 'p' && moreOn(ctx, m, next)),
  };
}

function blockade(ctx) {
  const { facts, me, them } = ctx;
  const pawn = passedPawns(facts, them).find((s) => height(s, them) >= 5);
  if (!pawn) return null;
  const stop = inFront(pawn, them);
  if (!stop || ctx.chess.get(stop)?.color === me) return null;
  return {
    key: 'blockade', weight: 67, title: `Stop the pawn on ${pawn}`,
    now: `Their pawn on ${pawn} has no pawn of yours in its way, and it wants to become a queen.`,
    plan: `Put a piece on ${stop}, right in front of it, or attack the pawn before it moves again. A knight is the best blocker. The king is good in an endgame.`,
    why: 'Aron Nimzowitsch said a passed pawn should be kept locked up like a criminal. A knight does this best, because it can still jump out and attack while it blocks. A queen or rook is wasted on that job.',
    when: 'Do it early. Two squares from the end is often too late, because then everything has to defend.',
    mind: 'People ignore a pawn while it is far away and panic when it is close. Deal with it while it is still a small problem.',
    marks: [stop, pawn], fits: (m) => m.to === stop || (m.to !== pawn && m.piece !== 'p' && (moreOn(ctx, m, pawn) || moreOn(ctx, m, stop))),
  };
}

function walkKing({ facts, me }) {
  if (!facts.endgame) return null;
  const king = facts.kings[me];
  const toCenter = (s) => Math.min(...['d4', 'e4', 'd5', 'e5'].map((c) => distance(s, c)));
  if (toCenter(king) === 0) return null;
  return {
    key: 'king', weight: 65, title: 'Bring your king into the game',
    now: 'Most pieces are gone, so your king is no longer in much danger.',
    plan: `Walk the king from ${king} towards the center. From there it can defend your pawns and attack theirs.`,
    why: 'In an endgame the king is worth about as much as a knight or a bishop. Strong players start walking it as soon as the queens come off, and they often win only because their king arrives first.',
    when: 'Do it once the queens are off and there are few pieces left to give check. If queens or two rooks are still there, look for checks before each step.',
    mind: 'We spend the whole game hiding the king, so it feels wrong to bring it out. That habit is the reason many people are one move too late in endgames.',
    marks: [king], fits: (m) => m.piece === 'k' && toCenter(m.to) < toCenter(m.from),
  };
}

// ---------- When nothing stands out ----------

const USUAL = { n: 5, b: 7, r: 8 };

function worstPiece(ctx) {
  const { chess, me, facts, good, fen } = ctx;
  if (chess.isCheck() || develop(ctx)) return null; // in the opening, pieces still at home are no surprise
  const lazy = pieces(chess, me).filter((p) => USUAL[p.type]).map((p) => ({ ...p, reach: reach(chess, p.square, facts) }))
    .filter((p) => p.reach <= USUAL[p.type] / 2).sort((a, b) => a.reach / USUAL[a.type] - b.reach / USUAL[b.type]);
  const helps = (p, m) => {
    if (m.from !== p.square || m.captured) return false;
    const next = new Chess(after(fen, m).fen().replace(` ${other(me)} `, ` ${me} `).replace(/ [a-h][36] /, ' - '));
    return reach(next, m.to, facts) > p.reach;
  };
  const p = lazy.find((x) => good.some((r) => helps(x, r.move)));
  if (!p) return null;
  return {
    key: 'worst', weight: 45, title: `Improve your ${NAME[p.type]} on ${p.square}`,
    now: `Your ${NAME[p.type]} on ${p.square} is one of your least useful pieces, with ${p.reach ? `only ${p.reach} good ${p.reach === 1 ? 'square' : 'squares'} to go to` : 'nowhere good to go'}.`,
    plan: `Find a better square for ${at(p.type, p.square)}. One where it attacks something or guards the center.`,
    why: 'When strong players see no clear plan, they ask which of their pieces is doing the least, and they move that one. The coach Vladimir Makogonov taught this rule, and it works in almost every quiet position.',
    when: 'Do it when neither side has a threat. If there is a check, a capture or an attack to deal with, do that first.',
    mind: 'Being stuck usually means looking for a brilliant move that is not there. Ask a smaller question, which piece is unhappy, and you will nearly always have something useful to do.',
    marks: [p.square], fits: (m) => helps(p, m),
  };
}

const forcing = ({ best }) => ({
  key: 'forcing', title: 'Look at checks and captures',
  now: 'This position is about concrete moves more than a long plan.',
  plan: `Go through your checks and captures one by one, and picture the reply to each. Start with your ${NAME[best.move.piece]} on ${best.move.from}.`,
  why: 'Strong players begin with the moves that force an answer, because those are the easiest to calculate. They think about plans once those moves lead nowhere.',
  when: 'Do it whenever pieces are touching each other. Before you take, count who is left standing at the end of the trade.',
  mind: 'People often take back or take first simply to end the tension. Take because the position after it is good for you, not to make the nerves stop.',
  marks: [best.move.from],
});

const patience = ({ best }) => ({
  key: 'patience', title: 'Make one small improvement',
  now: 'No single plan stands out here.',
  plan: `Make a useful move that weakens nothing, and see what they do. Your ${NAME[best.move.piece]} on ${best.move.from} is a good place to start.`,
  why: 'Strong players are happy to wait well. Anatoly Karpov won many games by improving his position a little each move and stopping the opponent\'s ideas before they began.',
  when: 'Do it when there is nothing to attack and nothing to defend. Before you move, ask what the opponent would play if it were their turn, and make that harder.',
  mind: 'Having no target feels like doing something wrong. It is not. Giving the opponent a chance to go wrong is a plan too.',
  marks: [best.move.from],
});

const THEMES = [
  inCheck, takeBack, chance, danger, critical, develop, castle, knightsWhenClosed, breakThrough, playOnWing, outpost, rookToFile, attackPawn,
  attackKing, longDiagonals, tradeWhenAhead, complicate, freeYourself, pushPassed, blockade, walkKing, worstPiece,
];
