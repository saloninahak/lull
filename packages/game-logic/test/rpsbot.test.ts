import { describe, expect, it } from 'vitest';
import {
  BOT_LEVELS,
  roundWinners,
  rpsBot,
  THROWS,
  type BotLevel,
  type RpsHistory,
  type Throw,
} from '../src/index.ts';

/** dice that roll the same way every time, so a test plays the same match every time */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const ANSWER: Record<Throw, Throw> = { rock: 'paper', paper: 'scissors', scissors: 'rock' };
const pick = (random: () => number): Throw => THROWS[Math.floor(random() * 3)]!;

type Player = (history: RpsHistory, random: () => number) => Throw;

/** people you might be: each throws from the past rounds, never from the bot's coming throw */
const players: Record<string, Player> = {
  random: (_h, random) => pick(random),
  cycles: (h) => THROWS[h.you.length % 3]!,
  favourite: (_h, random) => (random() < 0.6 ? 'rock' : pick(random)),
  answersTheBot: (h, random) => (h.bot.length ? ANSWER[h.bot.at(-1)!] : pick(random)),
  stayOrShift: (h, random) => {
    const n = h.you.length;
    if (!n) return pick(random);
    const won = roundWinners({ you: h.you[n - 1]!, bot: h.bot[n - 1]! });
    return won.includes('you')
      ? h.you[n - 1]!
      : won.includes('bot')
        ? ANSWER[h.bot[n - 1]!]
        : pick(random);
  },
};

/** one match: how often the bot wins, how often you do, how often the bot repeats itself */
function match(level: BotLevel, player: Player, rounds = 600, seed = 11) {
  const random = dice(seed);
  const history = { you: [] as Throw[], bot: [] as Throw[] };
  let bot = 0;
  let you = 0;
  let repeats = 0;
  for (let i = 0; i < rounds; i++) {
    const botThrow = rpsBot(history, level, { random, now: () => 0 });
    const yourThrow = player(history, random);
    const winners = roundWinners({ you: yourThrow, bot: botThrow });
    if (winners.includes('bot')) bot++;
    else if (winners.includes('you')) you++;
    if (history.bot.at(-1) === botThrow) repeats++;
    history.you.push(yourThrow);
    history.bot.push(botThrow);
  }
  return { bot: bot / rounds, you: you / rounds, repeats: repeats / rounds };
}

describe('rock paper scissors bot', () => {
  it('always throws a real shape, even with nothing to go on', () => {
    for (const level of BOT_LEVELS) {
      for (const roll of [0, 0.34, 0.67, 0.999]) {
        const throwIt = rpsBot({ you: [], bot: [] }, level, { random: () => roll, now: () => 0 });
        expect(THROWS).toContain(throwIt);
      }
    }
  });

  it('throws the same thing for the same past and the same dice', () => {
    const past: RpsHistory = {
      you: ['rock', 'rock', 'paper', 'scissors', 'rock', 'rock'],
      bot: ['paper', 'rock', 'rock', 'paper', 'scissors', 'paper'],
    };
    for (const level of BOT_LEVELS) {
      const again = () => rpsBot(past, level, { random: dice(3), now: () => 0 });
      expect(again()).toBe(again());
    }
  });

  it('only gets the past, so it cannot know what you are about to throw', () => {
    // a different throw to come changes nothing the bot is given
    const past: RpsHistory = { you: ['rock', 'paper', 'scissors'], bot: ['rock', 'rock', 'paper'] };
    const a = rpsBot(past, 'hard', { random: dice(8), now: () => 0 });
    const b = rpsBot({ you: [...past.you], bot: [...past.bot] }, 'hard', {
      random: dice(8),
      now: () => 0,
    });
    expect(a).toBe(b);
    expect(rpsBot.length).toBe(3);
  });

  describe('easy', () => {
    it('is fair against someone throwing at random, and likes to repeat itself', () => {
      const m = match('easy', players.random!);
      expect(m.bot).toBeGreaterThan(0.25);
      expect(m.bot).toBeLessThan(0.42);
      expect(m.repeats).toBeGreaterThan(0.5);
      expect(m.repeats).toBeLessThan(0.7);
    });

    it('loses to someone who answers what it just threw', () => {
      const m = match('easy', players.answersTheBot!);
      expect(m.you).toBeGreaterThan(m.bot + 0.2);
    });
  });

  describe('medium', () => {
    it('is fair against someone throwing at random', () => {
      const m = match('medium', players.random!);
      expect(m.bot).toBeGreaterThan(0.26);
      expect(m.bot).toBeLessThan(0.42);
    });

    it('notices a favourite throw and beats it', () => {
      const m = match('medium', players.favourite!);
      expect(m.bot).toBeGreaterThan(0.45);
      expect(m.bot).toBeGreaterThan(m.you + 0.15);
    });
  });

  describe('hard', () => {
    it('is still fair against someone throwing at random: there is nothing to read', () => {
      for (const seed of [1, 2, 3]) {
        const m = match('hard', players.random!, 600, seed);
        expect(m.bot).toBeGreaterThan(0.26);
        expect(m.bot).toBeLessThan(0.42);
        expect(Math.abs(m.bot - m.you)).toBeLessThan(0.08);
      }
    });

    it('learns a pattern within a few rounds and keeps beating it', () => {
      const m = match('hard', players.cycles!, 300);
      expect(m.bot).toBeGreaterThan(0.75);
      // not before it has seen a few rounds
      const early = match('hard', players.cycles!, 3);
      expect(early.bot).toBeLessThan(0.7);
    });

    it('reads a favourite, a habit of answering it, and win-stay lose-shift', () => {
      expect(match('hard', players.favourite!).bot).toBeGreaterThan(0.55);
      expect(match('hard', players.answersTheBot!).bot).toBeGreaterThan(0.7);
      expect(match('hard', players.stayOrShift!).bot).toBeGreaterThan(0.65);
    });

    it('beats medium and easy at their own game', () => {
      for (const name of ['favourite', 'answersTheBot', 'stayOrShift'] as const) {
        const hard = match('hard', players[name]!).bot;
        expect(hard, name).toBeGreaterThan(match('medium', players[name]!).bot);
        expect(hard, name).toBeGreaterThan(match('easy', players[name]!).bot);
      }
    });

    it('thinks quickly, even after a long game', () => {
      const random = dice(5);
      const history = { you: [] as Throw[], bot: [] as Throw[] };
      for (let i = 0; i < 500; i++) {
        history.you.push(pick(random));
        history.bot.push(pick(random));
      }
      const start = performance.now();
      for (let i = 0; i < 20; i++) rpsBot(history, 'hard', { random, now: () => 0 });
      expect((performance.now() - start) / 20).toBeLessThan(15);
    });
  });
});
