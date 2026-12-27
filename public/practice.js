// Openings to practise against the computer. The first moves are played for you, and the game goes on from there.

/** [key, name, moves]. A key matches the opening's or gambit's address on the Games page, where there is one. */
const FOR = {
  w: [
    ['london-system', 'London System', 'd4 d5 Nf3 Nf6 Bf4'],
    ['rapport-jobava-system', 'Jobava London', 'd4 Nf6 Nc3 d5 Bf4'],
    ['italian-game', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
    ['giuoco-piano', 'Italian Game: Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5'],
    ['ruy-lopez', 'Ruy Lopez (Spanish)', 'e4 e5 Nf3 Nc6 Bb5'],
    ['scotch-game', 'Scotch Game', 'e4 e5 Nf3 Nc6 d4'],
    ['vienna-game', 'Vienna Game', 'e4 e5 Nc3'],
    ['four-knights-game', 'Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6'],
    ['queens-gambit', "Queen's Gambit", 'd4 d5 c4'],
    ['catalan-opening', 'Catalan Opening', 'd4 Nf6 c4 e6 g3'],
    ['english-opening', 'English Opening', 'c4'],
    ['trompowsky-attack', 'Trompowsky Attack', 'd4 Nf6 Bg5'],
    ['kings-gambit', "King's Gambit", 'e4 e5 f4'],
    ['evans-gambit', 'Evans Gambit', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4'],
    ['vienna-gambit', 'Vienna Gambit', 'e4 e5 Nc3 Nf6 f4'],
    ['danish-gambit', 'Danish Gambit', 'e4 e5 d4 exd4 c3'],
  ],
  b: [
    ['caro-kann-defense', 'Caro-Kann Defense', 'e4 c6'],
    ['sicilian-defense', 'Sicilian Defense', 'e4 c5'],
    ['sicilian-najdorf', 'Sicilian: Najdorf', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
    ['sicilian-dragon', 'Sicilian: Dragon', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'],
    ['french-defense', 'French Defense', 'e4 e6'],
    ['scandinavian-defense', 'Scandinavian Defense', 'e4 d5'],
    ['pirc-defense', 'Pirc Defense', 'e4 d6 d4 Nf6 Nc3 g6'],
    ['alekhine-defense', 'Alekhine Defense', 'e4 Nf6'],
    ['russian-game', 'Petrov Defense (Russian Game)', 'e4 e5 Nf3 Nf6'],
    ['kings-indian-defense', "King's Indian Defense", 'd4 Nf6 c4 g6 Nc3 Bg7'],
    ['nimzo-indian-defense', 'Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nc3 Bb4'],
    ['grunfeld-defense', 'Grünfeld Defense', 'd4 Nf6 c4 g6 Nc3 d5'],
    ['slav-defense', 'Slav Defense', 'd4 d5 c4 c6'],
    ['dutch-defense', 'Dutch Defense', 'd4 f5'],
    ['benko-gambit', 'Benko Gambit', 'd4 Nf6 c4 c5 d5 b5'],
  ],
};

/** Every opening as { key, name, side, moves }. `side` is the player whose choice it is. */
export const PRACTICE = Object.entries(FOR).flatMap(([side, list]) => list.map(([key, name, moves]) => ({ key, name, side, moves: moves.split(' ') })));

export const practiceFor = (key) => PRACTICE.find((o) => o.key === key) || null;
