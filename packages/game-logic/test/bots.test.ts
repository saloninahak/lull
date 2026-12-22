import { describe, expect, it } from 'vitest';
import {
  connect4,
  connect4Bot,
  dots,
  dotsBot,
  isError,
  morris,
  morrisBot,
  sim,
  simBot,
  tictactoe,
  tictactoeBot,
  type BotLevel,
  type Game,
} from '../src/index.ts';

const two = [
  { id: 'a', name: 'a' },
  { id: 'b', name: 'b' },
];

/** a small seeded random, so the tests are the same every run */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const clock = () => performance.now();
const quick = (seed = 1) => ({ random: seeded(seed), now: clock, budgetMs: 150 });

/** play a whole game: `bot` for player b, random legal moves for player a */
function playOut<S, M>(
  game: Pick<Game<S, M>, 'apply' | 'status'> & { legalMoves?: (s: S, id: string) => M[] },
  start: S,
  bot: (s: S, me: string) => M | null,
  random: () => number,
  limit = 400,
): S {
  let state = start;
  for (let i = 0; i < limit; i++) {
    const status = game.status(state);
    if (status.over) return state;
    const turn = status.turn!;
    let move: M | null;
    if (turn === 'b') move = bot(state, 'b');
    else {
      const all = game.legalMoves!(state, turn);
      move = all[Math.floor(random() * all.length)] ?? null;
    }
    expect(move).not.toBeNull();
    const next = game.apply(state, move!, turn);
    expect(isError(next)).toBe(false);
    state = next as S;
  }
  return state;
}

const LEVELS: BotLevel[] = ['easy', 'medium', 'hard'];

describe('the computer', () => {
  it('only ever makes legal moves, at every level, in every game', () => {
    // a short think is plenty to check the moves are legal
    const fast = () => ({ random: seeded(3), now: clock, budgetMs: 15 });
    for (const level of LEVELS) {
      const r = seeded(7);
      playOut(tictactoe, tictactoe.init(two), (s, me) => tictactoeBot(s, me, level, fast()), r);
      playOut(connect4, connect4.init(two), (s, me) => connect4Bot(s, me, level, fast()), r);
      playOut(dots, dots.init(two, { size: 4 }), (s, me) => dotsBot(s, me, level, fast()), r);
      playOut(sim, sim.init(two), (s, me) => simBot(s, me, level, fast()), r);
      playOut(morris, morris.init(two), (s, me) => morrisBot(s, me, level, fast()), r, 300);
    }
  }, 60_000);

  it('waits for its turn', () => {
    expect(tictactoeBot(tictactoe.init(two), 'b', 'hard', quick())).toBeNull();
  });

  it('tic tac toe: medium and hard take a win, and block one', () => {
    // a: x at 0 and 1, b: o at 3 and 4. b to move after a plays 8.
    let s = tictactoe.init(two);
    for (const [cell, by] of [
      [0, 'a'],
      [3, 'b'],
      [1, 'a'],
      [4, 'b'],
      [8, 'a'],
    ] as const) {
      s = tictactoe.apply(s, { cell }, by) as typeof s;
    }
    for (const level of ['medium', 'hard'] as const) {
      expect(tictactoeBot(s, 'b', level, quick())).toEqual({ cell: 5 });
    }
    // now a block: a threatens 0-1-2, b has nothing yet
    let t = tictactoe.init(two);
    t = tictactoe.apply(t, { cell: 0 }, 'a') as typeof t;
    t = tictactoe.apply(t, { cell: 4 }, 'b') as typeof t;
    t = tictactoe.apply(t, { cell: 1 }, 'a') as typeof t;
    for (const level of ['medium', 'hard'] as const) {
      expect(tictactoeBot(t, 'b', level, quick())).toEqual({ cell: 2 });
    }
  });

  it('tic tac toe: hard never loses to random play', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 20; seed++) {
      const end = playOut(
        tictactoe,
        tictactoe.init(two),
        (s, me) =>
          tictactoeBot(s, me, 'hard', { random: seeded(seed), now: clock, budgetMs: 1000 }),
        seeded(seed * 31),
      );
      expect(tictactoe.status(end).winner ?? []).not.toContain('a');
    }
  });

  it('connect four: hard takes a win, and blocks one', () => {
    // a has three in the bottom row at columns 0, 1 and 2
    let s = connect4.init(two);
    for (const [col, by] of [
      [0, 'a'],
      [6, 'b'],
      [1, 'a'],
      [6, 'b'],
      [2, 'a'],
    ] as const) {
      s = connect4.apply(s, { col }, by) as typeof s;
    }
    expect(connect4Bot(s, 'b', 'hard', quick())).toEqual({ col: 3 });

    // both have three: b has column 6, a the bottom row. winning beats blocking.
    let t = connect4.init(two);
    for (const [col, by] of [
      [0, 'a'],
      [6, 'b'],
      [1, 'a'],
      [6, 'b'],
      [0, 'a'],
      [6, 'b'],
      [2, 'a'],
    ] as const) {
      t = connect4.apply(t, { col }, by) as typeof t;
    }
    expect(connect4Bot(t, 'b', 'hard', quick())).toEqual({ col: 6 });
  });

  it('connect four: hard beats random play', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 5; seed++) {
      const end = playOut(
        connect4,
        connect4.init(two),
        (s, me) => connect4Bot(s, me, 'hard', quick(seed)),
        seeded(seed * 17),
      );
      expect(connect4.status(end).winner).toEqual(['b']);
    }
  });

  it('squares: takes a box that is there for the taking', () => {
    // three sides of the top-left box on the small board
    let s = dots.init(two, { size: 4 });
    s = dots.apply(s, { edge: 0 }, 'a') as typeof s; // top
    s = dots.apply(s, { edge: 3 }, 'b') as typeof s; // bottom
    s = dots.apply(s, { edge: 12 }, 'a') as typeof s; // left
    // b's turn, and the right side (edge 13) closes the box
    for (const level of ['medium', 'hard'] as const) {
      expect(dotsBot(s, 'b', level, quick())).toEqual({ edge: 13 });
    }
  });

  it('sim: never draws its own triangle when it has a choice', () => {
    // b owns 0-1 and 0-2, so 1-2 would close b's own triangle
    let s = sim.init(two);
    for (const [edge, by] of [
      [14, 'a'],
      [0, 'b'],
      [13, 'a'],
      [1, 'b'],
      [12, 'a'],
    ] as const) {
      s = sim.apply(s, { edge }, by) as typeof s;
    }
    for (const level of ['medium', 'hard'] as const) {
      const move = simBot(s, 'b', level, quick());
      expect(move?.edge).not.toBe(5);
    }
  });

  it('morris: answers a draw offer', () => {
    const s = { ...morris.init(two), inHand: [0, 0] as [number, number], drawOffer: 0 as const };
    expect(morrisBot(s, 'b', 'hard', quick())).toEqual({ type: 'acceptDraw' });
    expect(morrisBot(s, 'a', 'hard', quick())).toBeNull();
  });
});
