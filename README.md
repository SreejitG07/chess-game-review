# Rookwise

Play a friend by private link, and review games. Open a chess game and get a move-by-move review: what went wrong, why, and what to play instead.
Reviews run on your machine, no games are uploaded, and nothing needs installing beyond Node.js.

    npm start      # then open http://localhost:5178
    npm test

Keys: Left/Right step, Home/End jump, Space plays, F flips, A shows or hides suggested moves, Esc returns to the game.

On a mistake or blunder, "Why is it a blunder?" plays out what goes wrong, with arrows and voice. The best
move stays hidden until you press "Show best move".

During a review, press "Try a different move" (or just move a piece on the board) to see how another
move would have changed the position. "Show best move" reveals what the engine would have played.

Suggested moves appear as arrows: dark and bold for the best move, lighter and thinner for up to two others
that are nearly as good.

Press a move in any engine line to follow it. At any point, play your own move instead: the site compares it with
the engine's move, explains why it is good or bad, and shows how the engine would carry on. This also works during
a spoken walkthrough. "Explain this line" has the voice talk through every move, and it judges your own move out
loud when you play one instead of the engine's.

## Games from Chess.com

- Type a username to list that player's finished games, newest first. "Review latest game" checks again for the newest one.
  Players you look up are remembered in your browser; "Remove player" forgets one.
- Paste a game link to open that game. Chess.com can't look a game up by link alone, so the site searches the games of
  your remembered players, then asks for a player's name if it isn't there.

Only finished games are available, and a new one can take a few minutes to appear. Variants can't be reviewed.

## Openings

"Openings" lets you pick White or Black and play through any opening, or find one by name. On your turn it
recommends a move and says why; on your opponent's turn it lists the usual replies and your answer to each.
Every move you try is judged. "Opening guide" does the same from any opening position in a reviewed game.

The recommendations are in `public/guide.js`, and `npm test` has the engine check each one. After changing
`vendor/openings.json`, run `node tools/build-openings.mjs` to rebuild `public/opening-lines.json`.

## Playing a friend

Open "Play", choose a time control and press "Create game link", then share or copy the private link. The first person to open it joins.

- `npm start` keeps the site on this computer only. Two browser windows can play each other.
- `npm run wifi` also lets devices on the same Wi-Fi open it. Use a network you trust.

Games are kept in memory: restarting the server ends any that are in progress. Abandoned games are
cleared after 30 minutes, or a day if still being played.

## Putting it online

`render.yaml` sets the site up on Render's free plan. Push this folder to a GitHub repository, then in
Render choose New > Blueprint and pick that repository. The free plan sleeps after 15 quiet minutes, takes
about a minute to wake, and can restart at any time, which ends games in progress.

Any other Node.js host works too. Run a single instance behind HTTPS with `HOST=0.0.0.0`, and set
`CLIENT_IP_HEADER` to the header where that host puts the visitor's address. Without it, all visitors
share one set of request limits. Never name a header that visitors can set themselves.

Each visitor may start 20 games per 10 minutes and send 300 game requests per minute (`games.js`).

## How it works

- `server.js` starts the site and `static.js` serves its files. `games.js` runs live games: it checks every
  move and keeps the clocks. `limits.js` holds back misuse.
- `public/play.js` is the live game screen. It never loads the engine.

- `public/engine.js` runs Stockfish 19 Lite in several browser workers.
- `public/review.js` compares each move with the engine's best, labels it and writes the explanation.
- `public/tactics.js` finds the facts behind it: hanging pieces, forks, pins, material won in a line.
- `public/coach.js` builds the spoken "Why is this best?" and "Why is it a blunder?" walkthroughs; `voice.js` reads it aloud with the
  voices installed on your computer.
- `public/finder.js` finds finished Chess.com games by link or player; `ratings.js` gets ratings and pictures.
- `public/explore.js` handles your own what-if moves and their live evaluation.
- `public/index.html` and `home.js` are the home page; `review.html` holds both Game Review and Openings.
- `public/app.js`, `board.js`, `pieces.js` are the interface.

Labels follow chess.com's categories, based on winning chances lost: under 2% excellent, under 5% good,
under 10% inaccuracy, under 20% mistake, otherwise blunder. Accuracy uses Lichess's published formula.
Chess.com's exact formulas are private, so numbers will not match theirs exactly.

## Puzzles

"Puzzles" has a few hundred positions by theme and level, with hints and solutions. Progress stays in the browser. They come
from the Lichess puzzle collection (CC0). To choose a new set, download `lichess_db_puzzle.csv` from database.lichess.org
and run `node tools/build-puzzles.mjs lichess_db_puzzle.csv`. `npm test` checks that every puzzle can be solved.

## Fair play check

"Fair play check" in the review summary shows both players' accuracy and how engine-like their moves were. It
counts only moves with a real choice: no opening theory, forced moves, simple captures or decided positions. For
Chess.com games it can also compare this game with up to 10 of a player's recent rated games of the same kind.

It can't prove cheating. The typical values in `public/fairplay.js` were fitted to 153 public Lichess blitz and
rapid games rated about 800 to 2300, taking honest play for granted. Of the 259 results with enough moves, 5 came
out as "Worth a closer look" and none as "Very unusual". In simulated games it flagged all 5 players who copied
every move from an engine, but only 3 of 5 who copied half. Daily games and stronger players were not measured, and
Chess.com ratings are assumed to run about 200 points below Lichess ones.

## Fair play in live games

While a game with a friend is on, each player sees if the other leaves the page. Afterwards the result shows how many of
their own turns each player left the page for 3 seconds or more, and whether their thinking time was oddly even
(`signs.js`). "Check the moves with the engine" then runs the fair play check above on that game.

These are signs, not proof. The browser reports its own absences, so a determined cheat can hide them, and nothing can see
a second phone. The timing limit is well below anything in about 2,800 player results from public Lichess games, where it
flagged nobody. The engine never runs during a game, because the player could read its answers.

## Third-party files (`public/vendor`)

Stockfish.js (GPL-3.0), chess.js (BSD-2-Clause), Outfit and League Gothic (OFL-1.1), chess pieces by
Cburnett and Rfc1394 via cm-chessboard (CC BY-SA 3.0, outlines thinned), opening names from the
chess-opening-info package (ISC). `public/credits.html` gives the required credits and
source links, so keep it, and update it if you replace any of these files.

## Chess.com ratings

For games exported from Chess.com, the browser looks up both players' current ratings and profile pictures in
Chess.com's public player data. The server isn't involved: Chess.com refuses automated requests. Other games show no ratings.
