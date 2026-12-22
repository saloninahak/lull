import { C4_COLS, C4_ROWS, type Connect4Move, type Connect4State } from './connect4.ts';
import { boxesOfEdge, sidesDrawn, type DotsMove, type DotsState } from './dots.ts';
import {
  destinations,
  MILLS,
  onBoard,
  type MorrisMove,
  type MorrisState,
  type Seat,
} from './morris.ts';
import { closesTriangle, type SimMove, type SimSeat, type SimState } from './sim.ts';
import { THROWS, type Throw } from './rps.ts';
import type { TicTacToeMove, TicTacToeState } from './tictactoe.ts';
import { isError, type Game } from './types.ts';
import { connect4 } from './connect4.ts';
import { dots } from './dots.ts';
import { morris } from './morris.ts';
import { sim } from './sim.ts';
import { tictactoe } from './tictactoe.ts';

/**
 * the computer, for the two-player games on one screen. one search for
 * every game (minimax with alpha-beta, deepening until the time is up),
 * plus a small per-game guess at who is ahead when it can't see to the end.
 *
 * easy mostly plays at random but takes a win it can see.
 * medium looks two moves ahead: it wins when it can and blocks when it must.
 * hard thinks as far as it can in half a second.
 *
 * rock paper scissors has nothing to search, so its bot (at the bottom) reads
 * you instead: what you have thrown and how you answer what it threw.
 */

export type BotLevel = 'easy' | 'medium' | 'hard';
export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'medium', 'hard'];

type Rules<S, M> = Pick<Game<S, M>, 'apply' | 'status'> & {
  legalMoves?: (state: S, playerId: string) => M[];
};

/**
 * the rules stay pure and time-free, so whoever asks for a move brings the
 * dice and the clock. the browser passes Math.random and performance.now.
 */
export type BotOptions = {
  /** 0 to 1 */
  random: () => number;
  /** a ms clock, for hard's time budget */
  now: () => number;
  /** how long hard may think */
  budgetMs?: number;
};

type Think<S, M> = {
  rules: Rules<S, M>;
  evaluate: (state: S, me: string) => number;
  /** best guesses first: a better order lets the search cut more */
  order?: (state: S, moves: M[]) => M[];
};

const WIN = 1_000_000;

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

type Search<S, M> = Think<S, M> & {
  me: string;
  deadline: number;
  now: () => number;
  nodes: number;
  timeUp: boolean;
};

function movesFor<S, M>(t: Think<S, M>, state: S): M[] {
  const turn = t.rules.status(state).turn;
  if (!turn || !t.rules.legalMoves) return [];
  const list = t.rules.legalMoves(state, turn);
  return t.order ? t.order(state, list) : list;
}

function search<S, M>(
  t: Search<S, M>,
  state: S,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
): number {
  const status = t.rules.status(state);
  if (status.over) {
    if (status.draw || !status.winner?.length) return 0;
    // a quick win beats a slow one, a slow loss beats a quick one
    return status.winner.includes(t.me) ? WIN - ply : -WIN + ply;
  }
  if (depth === 0) return t.evaluate(state, t.me);
  if ((++t.nodes & 127) === 0 && t.now() > t.deadline) t.timeUp = true;
  if (t.timeUp) return 0;

  const list = movesFor(t, state);
  if (list.length === 0) return t.evaluate(state, t.me);
  const mine = status.turn === t.me;
  let best = mine ? -Infinity : Infinity;
  for (const move of list) {
    const next = t.rules.apply(state, move, status.turn!);
    if (isError(next)) continue;
    const value = search(t, next, depth - 1, ply + 1, alpha, beta);
    if (t.timeUp) return 0;
    if (mine) {
      if (value > best) best = value;
      if (best > alpha) alpha = best;
    } else {
      if (value < best) best = value;
      if (best < beta) beta = best;
    }
    if (alpha >= beta) break;
  }
  return Number.isFinite(best) ? best : t.evaluate(state, t.me);
}

/** the move `me` should make, or null when there is nothing to play */
export function chooseMove<S, M>(
  think: Think<S, M>,
  state: S,
  me: string,
  level: BotLevel,
  options: BotOptions,
): M | null {
  const { random, now } = options;
  if (think.rules.status(state).turn !== me || !think.rules.legalMoves) return null;
  const all = think.rules.legalMoves(state, me);
  if (all.length === 0) return null;

  // easy: most of the time, any move at all
  if (level === 'easy' && random() < 0.6) return all[Math.floor(random() * all.length)] as M;

  const maxDepth = level === 'easy' ? 1 : level === 'medium' ? 2 : 40;
  const budget = level === 'hard' ? (options.budgetMs ?? 500) : Infinity;
  const start = now();
  // shuffle first, so equally good moves aren't always played the same way
  let order = shuffled(all, random);
  if (think.order) order = think.order(state, order);

  let chosen = order[0] as M;
  for (let depth = 1; depth <= maxDepth; depth++) {
    const t: Search<S, M> = {
      ...think,
      me,
      // the first, shallow look always finishes
      deadline: depth === 1 ? Infinity : start + budget,
      now,
      nodes: 0,
      timeUp: false,
    };
    let best = -Infinity;
    let bestMove: M | null = null;
    const scored: Array<[M, number]> = [];
    for (const move of order) {
      const next = think.rules.apply(state, move, me);
      if (isError(next)) continue;
      const value = search(t, next, depth - 1, 1, best, Infinity);
      if (t.timeUp) break;
      scored.push([move, value]);
      if (value > best) {
        best = value;
        bestMove = move;
      }
    }
    if (t.timeUp) break;
    if (bestMove !== null) chosen = bestMove;
    // look at the best moves first next time round
    order = scored.sort((a, b) => b[1] - a[1]).map(([m]) => m);
    // the end is in sight either way: no need to look further
    if (Math.abs(best) > WIN / 2) break;
    if (now() - start > budget) break;
  }
  return chosen;
}

/* tic tac toe ----------------------------------------------------------------- */

function ticLines(size: number, length: number): number[][] {
  const out: number[][] = [];
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ] as const;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      for (const [dr, dc] of dirs) {
        const line: number[] = [];
        for (let k = 0; k < length; k++) {
          const rr = r + dr * k;
          const cc = c + dc * k;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) break;
          line.push(rr * size + cc);
        }
        if (line.length === length) out.push(line);
      }
    }
  }
  return out;
}

const ticLineCache = new Map<string, number[][]>();

const ticThink: Think<TicTacToeState, TicTacToeMove> = {
  rules: tictactoe,
  evaluate(state, me) {
    const key = `${state.size}:${state.winLength}`;
    let lines = ticLineCache.get(key);
    if (!lines) {
      lines = ticLines(state.size, state.winLength);
      ticLineCache.set(key, lines);
    }
    const mark = state.players[0] === me ? 'x' : 'o';
    let score = 0;
    for (const line of lines) {
      let mine = 0;
      let theirs = 0;
      for (const cell of line) {
        const m = state.board[cell];
        if (m === mark) mine++;
        else if (m !== null) theirs++;
      }
      if (theirs === 0 && mine > 0) score += 10 ** mine;
      else if (mine === 0 && theirs > 0) score -= 10 ** theirs;
    }
    return score;
  },
  order(state, moves) {
    // the middle first: it sits on the most lines
    const mid = (state.size - 1) / 2;
    const dist = (cell: number) =>
      Math.abs(Math.floor(cell / state.size) - mid) + Math.abs((cell % state.size) - mid);
    return moves.slice().sort((a, b) => dist(a.cell) - dist(b.cell));
  },
};

export const tictactoeBot = (
  state: TicTacToeState,
  me: string,
  level: BotLevel,
  options: BotOptions,
) => chooseMove(ticThink, state, me, level, options);

/* connect four ---------------------------------------------------------------- */

const C4_WINDOWS: number[][] = (() => {
  const out: number[][] = [];
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ] as const;
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      for (const [dr, dc] of dirs) {
        const w: number[] = [];
        for (let k = 0; k < 4; k++) {
          const rr = r + dr * k;
          const cc = c + dc * k;
          if (rr < 0 || rr >= C4_ROWS || cc < 0 || cc >= C4_COLS) break;
          w.push(rr * C4_COLS + cc);
        }
        if (w.length === 4) out.push(w);
      }
    }
  }
  return out;
})();

const c4Think: Think<Connect4State, Connect4Move> = {
  rules: connect4,
  evaluate(state, me) {
    const seat = state.players[0] === me ? 0 : 1;
    let score = 0;
    for (const w of C4_WINDOWS) {
      let mine = 0;
      let theirs = 0;
      for (const cell of w) {
        const s = state.board[cell];
        if (s === seat) mine++;
        else if (s !== null) theirs++;
      }
      if (theirs === 0) score += mine === 3 ? 50 : mine === 2 ? 5 : 0;
      if (mine === 0) score -= theirs === 3 ? 60 : theirs === 2 ? 5 : 0;
    }
    // the middle column joins the most fours
    for (let r = 0; r < C4_ROWS; r++) {
      const s = state.board[r * C4_COLS + 3];
      if (s === seat) score += 4;
      else if (s !== null) score -= 4;
    }
    return score;
  },
  order(_state, moves) {
    return moves.slice().sort((a, b) => Math.abs(a.col - 3) - Math.abs(b.col - 3));
  },
};

export const connect4Bot = (
  state: Connect4State,
  me: string,
  level: BotLevel,
  options: BotOptions,
) => chooseMove(c4Think, state, me, level, options);

/* squares --------------------------------------------------------------------- */

/** 0: closes a box. 1: safe. 2: hands a box to the next player. */
function dotsKind(state: DotsState, edge: number): number {
  let kind = 1;
  for (const b of boxesOfEdge(state.size, edge)) {
    if (state.boxes[b] !== null) continue;
    const sides = sidesDrawn(state, b);
    if (sides === 3) return 0;
    if (sides === 2) kind = 2;
  }
  return kind;
}

const dotsThink: Think<DotsState, DotsMove> = {
  rules: dots,
  evaluate(state, me) {
    const seat = state.players.indexOf(me);
    let score = 0;
    state.scores.forEach((s, i) => (score += i === seat ? s * 100 : -s * 100));
    // boxes one line from closing belong to whoever moves next
    let open = 0;
    for (let b = 0; b < state.boxes.length; b++) {
      if (state.boxes[b] === null && sidesDrawn(state, b) === 3) open++;
    }
    score += (state.turn === seat ? 1 : -1) * open * 80;
    return score;
  },
  order(state, moves) {
    return moves.slice().sort((a, b) => dotsKind(state, a.edge) - dotsKind(state, b.edge));
  },
};

export const dotsBot = (state: DotsState, me: string, level: BotLevel, options: BotOptions) =>
  chooseMove(dotsThink, state, me, level, options);

/* sim ------------------------------------------------------------------------- */

function safeLines(state: SimState, seat: SimSeat): number {
  let n = 0;
  state.edges.forEach((owner, edge) => {
    if (owner === null && !closesTriangle(state.edges, edge, seat)) n++;
  });
  return n;
}

const simThink: Think<SimState, SimMove> = {
  rules: sim,
  evaluate(state, me) {
    const seat: SimSeat = state.players[0] === me ? 0 : 1;
    const them: SimSeat = seat === 0 ? 1 : 0;
    // whoever has more lines left that don't lose is better off
    return (safeLines(state, seat) - safeLines(state, them)) * 10;
  },
  order(state, moves) {
    const seat = state.turn;
    const loses = (m: SimMove) => (closesTriangle(state.edges, m.edge, seat) ? 1 : 0);
    return moves.slice().sort((a, b) => loses(a) - loses(b));
  },
};

export const simBot = (state: SimState, me: string, level: BotLevel, options: BotOptions) =>
  chooseMove(simThink, state, me, level, options);

/* nine men's morris ----------------------------------------------------------- */

function mobility(state: MorrisState, seat: Seat): number {
  if (state.inHand[seat] > 0) return 0;
  const probe = { ...state, turn: seat, removing: false };
  let n = 0;
  state.board.forEach((s, p) => {
    if (s === seat) n += destinations(probe, p).length;
  });
  return n;
}

function morrisScore(state: MorrisState, me: string): number {
  const seat: Seat = state.players[0] === me ? 0 : 1;
  const them: Seat = seat === 0 ? 1 : 0;
  const pieces = (s: Seat) => state.inHand[s] + onBoard(state, s);
  let score = (pieces(seat) - pieces(them)) * 100;
  for (const mill of MILLS) {
    let mine = 0;
    let theirs = 0;
    for (const p of mill) {
      if (state.board[p] === seat) mine++;
      else if (state.board[p] === them) theirs++;
    }
    if (mine === 3) score += 12;
    else if (theirs === 3) score -= 12;
    else if (mine === 2 && theirs === 0) score += 8;
    else if (theirs === 2 && mine === 0) score -= 8;
  }
  score += (mobility(state, seat) - mobility(state, them)) * 3;
  // a mill just made means a piece is about to go
  if (state.removing) score += state.turn === seat ? 90 : -90;
  return score;
}

const morrisThink: Think<MorrisState, MorrisMove> = {
  rules: morris,
  evaluate: morrisScore,
};

/** morris also answers a draw offer: it takes the draw unless it's ahead */
export function morrisBot(
  state: MorrisState,
  me: string,
  level: BotLevel,
  options: BotOptions,
): MorrisMove | null {
  if (state.drawOffer !== null) {
    if (state.players[state.drawOffer] === me) return null;
    return morrisScore(state, me) > 50 ? { type: 'declineDraw' } : { type: 'acceptDraw' };
  }
  return chooseMove(morrisThink, state, me, level, options);
}

/* rock paper scissors ------------------------------------------------------------------- */

/**
 * what has been thrown so far, oldest first. the bot is only ever given the
 * past, so it can't see the throw it is about to meet.
 */
export type RpsHistory = { you: readonly Throw[]; bot: readonly Throw[] };

/** what beats each throw */
const BEATEN_BY: Record<Throw, Throw> = { rock: 'paper', paper: 'scissors', scissors: 'rock' };
/** what each throw beats */
const BEATS: Record<Throw, Throw> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

const anyThrow = (random: () => number): Throw => THROWS[Math.floor(random() * THROWS.length)]!;

/** the throw seen most often in `counts`, or null when there is none or two are level */
function topOf(counts: Record<Throw, number>): Throw | null {
  const most = Math.max(counts.rock, counts.paper, counts.scissors);
  const leaders = THROWS.filter((t) => counts[t] === most);
  return most > 0 && leaders.length === 1 ? leaders[0]! : null;
}

function commonest(list: readonly Throw[]): Throw | null {
  const counts: Record<Throw, number> = { rock: 0, paper: 0, scissors: 0 };
  for (const t of list) counts[t]++;
  return topOf(counts);
}

/** a guess at what you throw next, from the rounds before it. no dice, so it can be replayed. */
type Reading = (you: readonly Throw[], bot: readonly Throw[]) => Throw | null;

/**
 * "what came before round i?", as a key. people repeat themselves in context:
 * after this, they throw that. the key may only use rounds before i.
 */
type Context = (you: readonly Throw[], bot: readonly Throw[], i: number) => string | null;

/** what you threw most often right after the same context */
function afterContext(context: Context): Reading {
  return (you, bot) => {
    const now = context(you, bot, you.length);
    if (now === null) return null;
    const counts: Record<Throw, number> = { rock: 0, paper: 0, scissors: 0 };
    for (let i = 1; i < you.length; i++) if (context(you, bot, i) === now) counts[you[i]!]++;
    return topOf(counts);
  };
}

const READINGS: readonly Reading[] = [
  // you throw what you threw last
  (you) => you.at(-1) ?? null,
  // you go round the circle: rock, paper, scissors, rock
  (you) => (you.length ? BEATEN_BY[you.at(-1)!] : null),
  // or round the other way
  (you) => (you.length ? BEATS[you.at(-1)!] : null),
  // you have a favourite
  (you) => commonest(you.slice(-20)),
  // you throw what beats what the bot just threw
  (_you, bot) => (bot.length ? BEATEN_BY[bot.at(-1)!] : null),
  // you throw what the bot just threw
  (_you, bot) => bot.at(-1) ?? null,
  // after this throw of yours, you tend to throw that
  afterContext((you, _bot, i) => (i >= 1 ? you[i - 1]! : null)),
  // after these two, that
  afterContext((you, _bot, i) => (i >= 2 ? `${you[i - 2]}${you[i - 1]}` : null)),
  // after this round (your throw and its throw), that: win-stay, lose-shift and the like
  afterContext((you, bot, i) => (i >= 1 ? `${you[i - 1]}${bot[i - 1]}` : null)),
];

/** a reading's recent record rises 2/3 for a hit and falls 1/3 for a miss, so luck averages zero */
const RECORD_KEEPS = 0.9;
/** how good a reading's record has to be before the bot trusts it: a few hits in a row */
const TRUSTED = 2;
/** how many rounds back the bot looks */
const MEMORY = 60;

/**
 * what the best-trusted reading of your habits says you will throw next, or
 * null when nothing has been right often enough to bother. each reading is
 * scored by playing it back through the rounds so far.
 */
function readYou(history: RpsHistory): Throw | null {
  const you = history.you.slice(-MEMORY);
  const bot = history.bot.slice(-MEMORY);
  const records = READINGS.map(() => 0);
  for (let t = 1; t < you.length; t++) {
    const before = [you.slice(0, t), bot.slice(0, t)] as const;
    READINGS.forEach((reading, k) => {
      const guess = reading(...before);
      records[k] =
        records[k]! * RECORD_KEEPS + (guess === null ? 0 : guess === you[t] ? 2 / 3 : -1 / 3);
    });
  }
  let best: Throw | null = null;
  let bestRecord = TRUSTED;
  READINGS.forEach((reading, k) => {
    if (records[k]! <= bestRecord) return;
    const guess = reading(you, bot);
    if (guess !== null) {
      best = guess;
      bestRecord = records[k]!;
    }
  });
  return best;
}

/**
 * what the bot throws, given only what was thrown before.
 *
 * easy mostly throws at random, but likes to repeat itself.
 * medium notices which throw you favour, and often beats it.
 * hard looks for patterns in what you do, and beats the one that has been
 * working. against someone throwing truly at random, every level wins a third.
 */
export function rpsBot(history: RpsHistory, level: BotLevel, options: BotOptions): Throw {
  const { random } = options;
  if (level === 'easy') {
    const last = history.bot.at(-1);
    return last && random() < 0.4 ? last : anyThrow(random);
  }
  if (level === 'medium') {
    const favourite = history.you.length >= 4 ? commonest(history.you.slice(-12)) : null;
    return favourite && random() < 0.6 ? BEATEN_BY[favourite] : anyThrow(random);
  }
  const next = readYou(history);
  return next && random() < 0.85 ? BEATEN_BY[next] : anyThrow(random);
}
