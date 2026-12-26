# Game Review

Paste a chess PGN and get a move-by-move review: what went wrong, why, and what to play instead.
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

## Openings

"Openings" lets you pick White or Black and play through any opening, or find one by name. On your turn it
recommends a move and says why; on your opponent's turn it lists the usual replies and your answer to each.
Every move you try is judged. "Opening guide" does the same from any opening position in a reviewed game.

The recommendations are in `public/guide.js`, and `npm test` has the engine check each one. After changing
`vendor/openings.json`, run `node tools/build-openings.mjs` to rebuild `public/opening-lines.json`.

## Playing a friend

Open "Play a friend", choose a time control and send the private link. The first person to open it joins.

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
- `public/explore.js` handles your own what-if moves and their live evaluation.
- `public/app.js`, `board.js`, `pieces.js` are the interface.

Labels follow chess.com's categories, based on winning chances lost: under 2% excellent, under 5% good,
under 10% inaccuracy, under 20% mistake, otherwise blunder. Accuracy uses Lichess's published formula.
Chess.com's exact formulas are private, so numbers will not match theirs exactly.

## Third-party files (`public/vendor`)

Stockfish.js (GPL-3.0), chess.js (BSD-2-Clause), Outfit and League Gothic (OFL-1.1), chess pieces by
Cburnett and Rfc1394 via cm-chessboard (CC BY-SA 3.0, outlines thinned), opening names from the
chess-opening-info package (ISC). `public/credits.html` gives the required credits and
source links, so keep it, and update it if you replace any of these files.

## Chess.com ratings

For games exported from Chess.com, the browser looks up both players' current ratings in Chess.com's public
player data. The server isn't involved: Chess.com refuses automated requests. Other games show no ratings.
