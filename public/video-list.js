// The video library, by part of the game and topic: [YouTube ID, title here, channel, minutes].
// To add a video, put it here and run `node tools/check-videos.mjs`.
export const SECTIONS = {
  openings: { label: 'Openings', topics: {
    'Getting started': [
      ['346S2bg8Gjw', 'How to play any opening', 'Remote Chess Academy', 31],
      ['fpGsEeoQuww', 'Ten openings in about ten minutes, with Fabiano Caruana', 'Team Liquid Chess', 13],
      ['6IegDENuxU4', 'How to study openings', 'GothamChess', 23],
    ],
    'For White': [
      ['MhNs8GLo894', 'Italian Game', 'Remote Chess Academy', 20],
      ['49H728S_VjM', 'London System', 'GothamChess', 10],
      ['ECMMct_jnEM', 'London System in depth', 'GothamChess', 30],
      ['NTOPdpKMuUI', 'Queen\u2019s Gambit', 'Anna Cramling', 35],
      ['CL4_YoUkl_Q', 'Ruy Lopez, explained simply by Fabiano Caruana', 'Chess.com', 2],
      ['IQrtrPvU3bQ', 'Ruy Lopez in depth', 'Remote Chess Academy', 24],
      ['_r4QNfOzPik', 'Scotch Game', 'Remote Chess Academy', 7],
      ['6QQ5sw-SgNw', 'Vienna Game', 'Saint Louis Chess Club', 47],
      ['kOYn6MFcNKU', 'English Opening', 'Chessbrainly', 4],
    ],
    'For Black': [
      ['rmbU97iftC8', 'Caro-Kann Defense', 'GothamChess', 9],
      ['DCRj6cMJAOQ', 'Caro-Kann Defense, a second look', 'GM Huschenbeth', 13],
      ['qP_jVuPc3QU', 'Caro-Kann Defense in depth', 'Saint Louis Chess Club', 53],
      ['M9nqKf-0I8c', 'Sicilian Defense, a quick look', 'Chess.com', 5],
      ['4Xpk9VIHX0s', 'Sicilian Defense', 'GM Huschenbeth', 13],
      ['iXEEAoYeNSI', 'French Defense', 'Remote Chess Academy', 15],
      ['4Rrt0Lm176I', 'Scandinavian Defense', 'thechesswebsite', 10],
      ['OGehkS76Q24', 'Scandinavian Defense in depth', 'Saint Louis Chess Club', 48],
      ['u2vc9OQy6FQ', 'King\u2019s Indian Defense', 'michechess', 38],
      ['VBImnh_ioJk', 'Nimzo-Indian Defense', 'Volclus', 58],
    ],
  } },
  middlegames: { label: 'Middlegames', topics: {
    'Tactics and checkmates': [
      ['EFODqEcAkxA', 'First tactics to learn', 'Duolingo Chess', 4],
      ['dpuK-ft7yPI', 'Discovered attacks', 'ChessKid', 7],
      ['SqJluVo3-Uw', 'Overloading, deflection and removing the defender', 'Engineer\u2019s Gambit', 17],
      ['EAHhI6IXdts', '32 checkmate patterns', 'Chess Talk', 20],
      ['ZY8VuGYK0eY', '54 tactics with examples', 'Volclus', 37],
      ['9Ga9dP3bvN8', 'How to calculate', 'GothamChess', 32],
    ],
    'Making a plan': [
      ['F98JdnLyUXA', 'Ten useful plans', 'Chess Vibes', 13],
      ['h7S9uE3lT0I', 'A simple guide to positional chess', 'Remote Chess Academy', 13],
      ['78LcnqlzGHk', 'Golden rules for the middlegame', 'Chessfactor', 27],
      ['tfoT-8BQp1Y', 'Middlegame planning', 'Saint Louis Chess Club', 46],
      ['uCRIi-Y-TYQ', 'Develop a middlegame plan', 'Saint Louis Chess Club', 50],
      ['L_gaskXC1m8', 'What to do with a bad bishop', 'ChessCoach Andras', 11],
      ['yfDREcw5GBM', 'Outplaying your opponent, for 1600 and up', 'GothamChess', 68],
    ],
    'Pawns': [
      ['hqHi8YT8bnM', 'Pawn structure, an introduction', 'Chess.com', 4],
      ['h58-sBkPQt8', 'How to use your pawns', 'GothamChess', 16],
      ['1wtuc5jeYBM', 'Doubled pawns and holes', 'Saint Louis Chess Club', 20],
      ['iQRtyMieFFI', 'The minority attack', 'Chess.com', 10],
      ['nOs2fG_Hc_A', 'Isolated queen pawn', 'Saint Louis Chess Club', 41],
    ],
    'Attack and sacrifice': [
      ['ps61M78Lef0', 'The Greek gift sacrifice', 'LionChess - Chess Coaching', 10],
      ['SXpXgELqqCU', 'Attacking the castled king', 'Saint Louis Chess Club', 39],
      ['_ijunCGyTmI', 'Checkmating attacks', 'Saint Louis Chess Club', 43],
      ['XPTuzXpNUPM', 'The exchange sacrifice', 'Jim\'s Chess Channel', 44],
    ],
  } },
  endgames: { label: 'Endgames', topics: {
    'Basic checkmates': [
      ['Cbh2pRvM3aU', 'Checkmate with king and queen', 'Chess Talk', 5],
      ['93JAN4nXW5I', 'Checkmate with king and rook', 'Chess Talk', 7],
      ['r3EqM17jvOc', 'Checkmate with bishop and knight', 'ChessNetwork', 14],
    ],
    'Kings and pawns': [
      ['tO3Xhz7c-rg', 'Five rules that win endgames', 'Chess Talk', 15],
      ['WTUtqOAtVfM', 'The opposition', 'GM Huschenbeth', 13],
      ['CJOiJzsKECQ', 'King and pawn against king', 'Hanging Pawns', 33],
      ['UnrMMktlpJo', 'King and pawn endgames', 'Saint Louis Chess Club', 47],
      ['QUqq7wSLE78', 'Introduction to pawn endgames', 'Daniel Naroditsky', 30],
      ['n3FufrVltsc', 'Using your king', 'Daniel Naroditsky', 65],
      ['W0Lw4ox_n_M', 'Understanding passed pawns', 'Daniel Naroditsky', 54],
      ['iyl_vVXeFuI', 'Pawn breakthroughs', 'Daniel Naroditsky', 48],
      ['Gu1jnDjEXT8', 'Pawn races', 'Daniel Naroditsky', 52],
      ['Fxjthnv7mBQ', 'Advanced pawn endgames', 'Daniel Naroditsky', 69],
    ],
    'Rooks': [
      ['VlKZiFA0S0U', 'Rook and extra pawn', 'Chess.com', 12],
      ['yrdgbB_dhg0', 'Lucena and Philidor positions', 'Saint Louis Chess Club', 38],
      ['jYI27mLIFKM', 'Philidor and Lucena, a one-to-one lesson', 'ChessDojo', 38],
      ['Trrwo3vDOsw', 'More important rook endgames', 'Saint Louis Chess Club', 56],
    ],
    'Queens, bishops and knights': [
      ['ipR0Rn9S_-k', 'Queen against a pawn about to promote', 'Saint Louis Chess Club', 52],
      ['kkGlRNTH80o', 'Bishop against knight, a quick look', 'Chess.com', 3],
      ['EJXFL1nVYiY', 'Bishop against knight in depth', 'Saint Louis Chess Club', 56],
      ['gFqvOI0HFak', 'Bishops of opposite colors', 'Chess.com', 4],
      ['m0zMjxe2Vgc', 'Endgame strategies with Andrea Botez', 'Daniel Naroditsky', 70],
    ],
  } },
};

export const allVideos = () => Object.values(SECTIONS).flatMap((s) => Object.values(s.topics).flat());
