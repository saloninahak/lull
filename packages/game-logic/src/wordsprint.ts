import { nextInt, seedFrom } from './rng.ts';
import {
  asRecord,
  checkPlayers,
  type Game,
  type MoveResult,
  type Player,
  type Status,
} from './types.ts';
import { hasSprintVectors, sprintKnows, sprintRank } from './wordsprint-vectors.ts';
import { WORD_SPRINT_PUZZLES } from './wordsprint-puzzles.ts';

/**
 * word sprint (readme 7.20). five hints point at one secret word. type a
 * guess and see how close it is, from 0 to 100. five guesses each.
 *
 * you start with one hint. a wrong guess shows the next one, so the fifth
 * and last guess has all five. in a race everyone has their own count, and
 * a hint you haven't earned yet isn't even sent to your pc.
 *
 * how close a guess is comes from the word list in wordsprint-vectors.ts: the
 * guess is ranked against every word the list knows by how near it is in
 * meaning to the answer. the nearest few words score in the 90s, the
 * hundredth nearest about 58, the thousandth about 25, and a word that has
 * nothing to do with it scores under 5. a word the list doesn't know is
 * refused, and costs nothing.
 *
 * on your own: find it before the guesses run out. with friends it's a race
 * on the same word: the first to find it wins, and if nobody does, the
 * closest guess wins.
 */

export const SPRINT_GUESSES = 5;
export const SPRINT_WORD_MIN = 2;
export const SPRINT_WORD_MAX = 14;

/**
 * the plain form of a word, so "waves" counts as "wave" and "ewes" as "ewe".
 * it only has to be the same on both sides of a comparison.
 */
export function sprintStem(word: string): string {
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

/** the word as the list knows it: itself, or its singular. null if neither is on the list. */
function known(word: string): string | null {
  if (sprintKnows(word)) return word;
  const stem = sprintStem(word);
  return stem !== word && sprintKnows(stem) ? stem : null;
}

/** is this a word the list can score? */
export const sprintHasWord = (word: string): boolean => known(word) !== null;

/**
 * how a rank turns into a score. each pair is [ln(1 + rank), score], and a
 * rank between two of them lands on the straight line between. the log scale
 * makes the first few places count for the most: the nearest word is 99, the
 * tenth 85, the hundredth 58, the thousandth about 25. the points were set by
 * checking a few hundred pairs of words by hand.
 */
const CURVE: readonly (readonly [number, number])[] = [
  [0, 99],
  [1.1, 94],
  [2.4, 85],
  [3.4, 72],
  [4.6, 58],
  [5.5, 42],
  [6.2, 32],
  [7.2, 21],
  [8, 14],
  [8.5, 11],
  [9, 8],
  [10, 3],
  [11.1, 0],
];

function scoreOfRank(rank: number): number {
  const x = Math.log1p(rank);
  for (let i = 1; i < CURVE.length; i++) {
    const [x1, y1] = CURVE[i]!;
    if (x <= x1) {
      const [x0, y0] = CURVE[i - 1]!;
      return Math.round(y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
    }
  }
  return 0;
}

/**
 * a hint is the puzzle's own word for something close, so even where the word
 * list disagrees it never scores below this. later hints give more away. the
 * first hint is on show from the start, so it is never guessed.
 */
const HINT_FLOOR = [0, 30, 40, 50, 60] as const;

/**
 * how close a word is to a puzzle's answer: 100 for the answer, then a score
 * from the word's rank among every word on the list. null when the word isn't on it.
 */
export function sprintScore(puzzle: number, word: string): number | null {
  const p = WORD_SPRINT_PUZZLES[puzzle];
  if (!p) return null;
  const stem = sprintStem(word);
  if (stem === sprintStem(p.answer)) return 100;
  const w = known(word);
  const rank = w === null ? null : sprintRank(p.answer, w);
  if (rank === null) return null;
  const floor = HINT_FLOOR[p.hints.findIndex((h) => sprintStem(h) === stem)] ?? 0;
  return Math.max(scoreOfRank(rank), floor);
}

/* game ---------------------------------------------------------------------- */

export type SprintGuess = { word: string; score: number };

export type WordSprintState = {
  players: string[];
  /** which of WORD_SPRINT_PUZZLES this round is */
  puzzle: number;
  guesses: Record<string, SprintGuess[]>;
  /** whoever found the word first */
  winner: string | null;
};

export type WordSprintMove = { type: 'guess'; word: string };

export type WordSprintError =
  | 'game-over'
  | 'not-a-player'
  | 'out-of-guesses'
  | 'bad-move'
  | 'bad-word'
  | 'a-hint'
  | 'repeat'
  /** the word isn't on the list, so nobody can say how close it is */
  | 'unknown-word'
  /** the word list hasn't loaded yet */
  | 'no-word-list';

/** `puzzle`: which one to play. left out, the seed picks. */
export type WordSprintOptions = { puzzle?: number };

export type WordSprintView = {
  players: string[];
  /** the hints you have earned so far: one more with every wrong guess */
  hints: string[];
  /** how many there are in all */
  hintTotal: number;
  /** your own guesses, or null when you are only watching */
  mine: SprintGuess[] | null;
  /** how many guesses each player has used. never which words. */
  used: Record<string, number>;
  /** who has found it */
  found: Record<string, boolean>;
  winner: string | null;
  /** the word, once the round is over */
  answer: string | null;
  over: boolean;
};

const bestOf = (state: WordSprintState, id: string) =>
  Math.max(0, ...(state.guesses[id] ?? []).map((g) => g.score));

const allOut = (state: WordSprintState) =>
  state.players.every((id) => (state.guesses[id]?.length ?? 0) >= SPRINT_GUESSES);

const isOver = (state: WordSprintState) => state.winner !== null || allOut(state);

/** how many hints a player has earned: one to start, one more per guess, all once it's over */
function hintsShown(state: WordSprintState, id: string): number {
  const total = WORD_SPRINT_PUZZLES[state.puzzle]!.hints.length;
  if (isOver(state)) return total;
  const guesses = state.guesses[id];
  return guesses ? Math.min(total, guesses.length + 1) : 1;
}

export const wordsprint: Game<WordSprintState, WordSprintMove, WordSprintOptions, WordSprintError> =
  {
    id: 'wordsprint',
    minPlayers: 1,
    maxPlayers: 8,

    init(players: Player[], options): WordSprintState {
      checkPlayers(players, 1, 8);
      const asked = options?.puzzle;
      const [random] = nextInt(options?.seed ?? seedFrom('wordsprint'), WORD_SPRINT_PUZZLES.length);
      const puzzle =
        asked !== undefined && Number.isInteger(asked) && WORD_SPRINT_PUZZLES[asked]
          ? asked
          : random;
      return {
        players: players.map((p) => p.id),
        puzzle,
        guesses: Object.fromEntries(players.map((p) => [p.id, []])),
        winner: null,
      };
    },

    view(state, viewer): WordSprintView {
      const puzzle = WORD_SPRINT_PUZZLES[state.puzzle]!;
      const over = isOver(state);
      return {
        players: [...state.players],
        hints: puzzle.hints.slice(0, hintsShown(state, viewer)),
        hintTotal: puzzle.hints.length,
        mine: state.guesses[viewer] ? [...state.guesses[viewer]!] : null,
        used: Object.fromEntries(state.players.map((id) => [id, state.guesses[id]!.length])),
        found: Object.fromEntries(
          state.players.map((id) => [id, state.guesses[id]!.some((g) => g.score === 100)]),
        ),
        winner: state.winner,
        answer: over ? puzzle.answer : null,
        over,
      };
    },

    apply(state, move, by): MoveResult<WordSprintState, WordSprintError> {
      if (isOver(state)) return { error: 'game-over' };
      const mine = state.guesses[by];
      if (!mine) return { error: 'not-a-player' };
      if (mine.length >= SPRINT_GUESSES) return { error: 'out-of-guesses' };

      const m = asRecord(move);
      if (m?.type !== 'guess' || typeof m.word !== 'string') return { error: 'bad-move' };
      const word = m.word.trim().toLowerCase();
      if (
        !/^[a-z]+$/.test(word) ||
        word.length < SPRINT_WORD_MIN ||
        word.length > SPRINT_WORD_MAX
      ) {
        return { error: 'bad-word' };
      }
      const stem = sprintStem(word);
      // the hints on show can't be guessed. one that hasn't been shown yet can.
      const shown = WORD_SPRINT_PUZZLES[state.puzzle]!.hints.slice(0, hintsShown(state, by));
      if (shown.some((h) => sprintStem(h) === stem)) return { error: 'a-hint' };
      if (mine.some((g) => sprintStem(g.word) === stem)) return { error: 'repeat' };

      if (!hasSprintVectors()) return { error: 'no-word-list' };
      const score = sprintScore(state.puzzle, word);
      if (score === null) return { error: 'unknown-word' };
      return {
        ...state,
        guesses: { ...state.guesses, [by]: [...mine, { word, score }] },
        winner: score === 100 ? by : null,
      };
    },

    status(state): Status {
      if (state.winner) return { winner: [state.winner], over: true };
      if (!allOut(state)) return { over: false };
      // on your own, running out is just running out
      if (state.players.length === 1) return { over: true };
      // nobody found it: the closest guess wins, and level is a draw
      const best = state.players.map((id) => bestOf(state, id));
      const top = Math.max(...best);
      const leaders = state.players.filter((_, i) => best[i] === top);
      if (leaders.length === state.players.length) return { draw: true, over: true };
      return { winner: leaders, over: true };
    },
  };
