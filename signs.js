// Fair play signs from a live game: leaving the page on your own turn, and spending oddly even time on moves.
// They are hints for people to weigh, never proof, and nothing here ends a game or blames anyone.
const AWAY = 3000; // shorter absences are ignored, such as dismissing a notification
const WARM_UP = 4; // opening moves are often played at one steady speed
const ENOUGH = 12;
const EVEN = 0.3; // spread of thinking times, as a share of the average

exports.createSigns = () => ({ turns: 0, awayTurns: 0, times: [], leftAt: null, turnAway: 0 });

/** Time spent away during this turn so far. */
const absence = (s, turnAt, now) => s.turnAway + (s.leftAt === null ? 0 : Math.max(0, now - Math.max(s.leftAt, turnAt)));

/** Records the player leaving or coming back. `turnAt` is when their turn began, or null if it isn't their turn. */
exports.setAway = function setAway(s, away, turnAt, now = Date.now()) {
  if (away) { s.leftAt ??= now; return; }
  if (turnAt !== null) s.turnAway = absence(s, turnAt, now);
  s.leftAt = null;
};

exports.recordMove = function recordMove(s, turnAt, now = Date.now()) {
  s.turns++;
  s.times.push(now - turnAt);
  if (absence(s, turnAt, now) >= AWAY) s.awayTurns++;
  s.turnAway = 0;
};

/** Whether thinking time hardly changed from move to move. Fast games are skipped, as everyone moves quickly in them. */
function isEven(all) {
  const times = all.slice(WARM_UP);
  if (times.length < ENOUGH) return false;
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const spread = Math.sqrt(times.reduce((sum, t) => sum + (t - mean) ** 2, 0) / times.length);
  return mean >= 3000 && spread / mean < EVEN;
}

exports.summarize = (s) => ({ turns: s.turns, away: s.awayTurns, even: isEven(s.times) });
