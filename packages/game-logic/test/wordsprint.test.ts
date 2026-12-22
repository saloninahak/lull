import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  isError,
  parseSprintVectors,
  setSprintVectors,
  SPRINT_GUESSES,
  sprintKnows,
  sprintRank,
  sprintScore,
  sprintStem,
  WORD_SPRINT_PUZZLES,
  wordsprint,
  type WordSprintState,
  type WordSprintView,
} from '../src/index.ts';

const file = new URL('../data/wordsprint-vectors.bin', import.meta.url);
const loadWordList = () => setSprintVectors(parseSprintVectors(new Uint8Array(readFileSync(file))));
beforeAll(loadWordList);

const solo = [{ id: 'you', name: 'you' }];
const two = [
  { id: 'a', name: 'a' },
  { id: 'b', name: 'b' },
];

const ok = (r: ReturnType<typeof wordsprint.apply>): WordSprintState => {
  if (isError(r)) throw new Error(r.error);
  return r;
};
const guess = (s: WordSprintState, by: string, word: string) =>
  wordsprint.apply(s, { type: 'guess', word }, by);
const puzzleOf = (answer: string) => WORD_SPRINT_PUZZLES.findIndex((p) => p.answer === answer);
const score = (answer: string, word: string) => sprintScore(puzzleOf(answer), word);

/** a round on one fixed puzzle, whatever the seed */
function round(players = solo, answer = 'sheep'): WordSprintState {
  return wordsprint.init(players, { seed: 1, puzzle: puzzleOf(answer) });
}

describe('word sprint: the puzzles', () => {
  it('is six clean words each, and plenty of them', () => {
    const answers = new Set<string>();
    for (const p of WORD_SPRINT_PUZZLES) {
      expect(p.hints, p.answer).toHaveLength(5);
      const stems = [p.answer, ...p.hints].map(sprintStem);
      expect(new Set(stems).size, `${p.answer}: a word appears twice`).toBe(6);
      for (const word of [p.answer, ...p.hints]) {
        expect(word, `${p.answer}: ${word}`).toMatch(/^[a-z]+$/);
        expect(sprintKnows(word), `${p.answer}: "${word}" isn't on the word list`).toBe(true);
      }
      expect(answers.has(p.answer), `${p.answer} twice`).toBe(false);
      answers.add(p.answer);
    }
    expect(WORD_SPRINT_PUZZLES.length).toBeGreaterThanOrEqual(100);
  });

  it("never scores a hint below its floor, even where the word list doesn't see the link", () => {
    const floors = [0, 30, 40, 50, 60];
    WORD_SPRINT_PUZZLES.forEach((p, i) => {
      p.hints.forEach((h, k) => {
        expect(sprintScore(i, h)!, `${p.answer}: ${h}`).toBeGreaterThanOrEqual(floors[k]!);
      });
    });
    // "umbrella" is a hint for rain. left to the word list it would score 2.
    expect(score('rain', 'umbrella')).toBeGreaterThanOrEqual(50);
  });

  it('has hints the word list mostly agrees with, the later ones more than the first', () => {
    // the rank of each hint among all words, so the floors above don't hide a puzzle the list can't judge
    const near = (k: number) =>
      WORD_SPRINT_PUZZLES.filter((p) => (sprintRank(p.answer, p.hints[k]!) ?? Infinity) < 1000)
        .length / WORD_SPRINT_PUZZLES.length;
    expect(near(4)).toBeGreaterThan(0.7);
    expect(near(3)).toBeGreaterThan(0.6);
    expect(near(4)).toBeGreaterThan(near(0));
  });
});

describe('word sprint: how close a word is', () => {
  it('scores real guesses by meaning, never 0 for a word that is related', () => {
    // the guesses that scored 0 when this was a hand-made list
    const mango = (w: string) => score('mango', w)!;
    expect(mango('papaya')).toBeGreaterThanOrEqual(95);
    expect(mango('pineapple')).toBeGreaterThanOrEqual(90);
    expect(mango('banana')).toBeGreaterThanOrEqual(75);
    expect(mango('honey')).toBeGreaterThanOrEqual(55);
    expect(mango('sun')).toBeGreaterThanOrEqual(8);
    expect(mango('airport')).toBeLessThanOrEqual(10);
    expect(mango('pineapple')).toBeGreaterThan(mango('honey'));
    expect(mango('honey')).toBeGreaterThan(mango('sun'));
    expect(mango('sun')).toBeGreaterThan(mango('airport'));

    const sheep = (w: string) => score('sheep', w)!;
    expect(sheep('goat')).toBeGreaterThanOrEqual(80);
    expect(sheep('cow')).toBeGreaterThanOrEqual(75);
    expect(sheep('farm')).toBeGreaterThanOrEqual(50);
    expect(sheep('board')).toBeLessThanOrEqual(5);
    expect(sheep('goat')).toBeGreaterThan(sheep('farm'));
    expect(sheep('farm')).toBeGreaterThan(sheep('board'));
  });

  it('does not treat a word everyone uses as close to everything', () => {
    // "time" and "big" sit near the middle of the whole language, so a plain
    // nearest-word ranking gave them 60 to 80 against almost any answer
    const common = ['time', 'love', 'house', 'green', 'water', 'people', 'world', 'year', 'work'];
    const more = ['life', 'city', 'game', 'school', 'money', 'home', 'light', 'white', 'small'];
    const everyday = [
      ...common,
      ...more,
      'old',
      'big',
      'good',
      'new',
      'day',
      'name',
      'part',
      'way',
    ];
    let total = 0;
    let count = 0;
    WORD_SPRINT_PUZZLES.forEach((p, i) => {
      for (const w of everyday) {
        if (p.hints.includes(w) || p.answer === w) continue;
        total += sprintScore(i, w)!;
        count++;
      }
    });
    expect(total / count).toBeLessThan(12);
    expect(score('wind', 'big')!).toBeLessThan(25);
    expect(score('wind', 'time')!).toBeLessThan(25);
  });

  it('gives 100 to the answer alone, and a plural counts as the same word', () => {
    const p = puzzleOf('sheep');
    expect(sprintScore(p, 'sheep')).toBe(100);
    expect(sprintScore(p, 'sheeps')).toBe(100);
    for (const w of ['goat', 'cow', 'goats', 'cattle', 'wool', 'farm']) {
      expect(sprintScore(p, w)!, w).toBeLessThan(100);
    }
  });

  it("says null for a word the list doesn't know, a typo included", () => {
    expect(score('mango', 'mangop')).toBeNull();
    expect(score('mango', 'qzxvw')).toBeNull();
    expect(score('mango', 'pineapple')).not.toBeNull();
  });

  it('is a whole number from 0 to 100', () => {
    for (const w of ['goat', 'table', 'moon', 'pizza', 'airport', 'the', 'and']) {
      const s = score('sheep', w)!;
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(99);
    }
  });
});

describe('word sprint: a round', () => {
  it('takes guesses and shows how close each one is', () => {
    let s = round();
    s = ok(guess(s, 'you', 'goat'));
    s = ok(guess(s, 'you', ' Farm '));
    expect(s.guesses.you).toEqual([
      { word: 'goat', score: score('sheep', 'goat') },
      { word: 'farm', score: score('sheep', 'farm') },
    ]);
    expect(wordsprint.status(s)).toEqual({ over: false });
  });

  it("refuses a hint, a repeat, a non-word, a word it doesn't know, and a sixth guess", () => {
    let s = round();
    // "black" is the hint on show. "wool" isn't shown yet, so it is just a very good guess.
    expect(guess(s, 'you', 'black')).toEqual({ error: 'a-hint' });
    expect(guess(s, 'you', 'BLACKS')).toEqual({ error: 'a-hint' });
    expect(guess(s, 'you', 'two words')).toEqual({ error: 'bad-word' });
    expect(guess(s, 'you', 'x')).toEqual({ error: 'bad-word' });
    expect(guess(s, 'you', '123')).toEqual({ error: 'bad-word' });
    expect(guess(s, 'you', 'sheepp')).toEqual({ error: 'unknown-word' });
    expect(wordsprint.apply(s, { type: 'nonsense' } as never, 'you')).toEqual({
      error: 'bad-move',
    });
    expect(guess(s, 'nobody', 'goat')).toEqual({ error: 'not-a-player' });
    s = ok(guess(s, 'you', 'goat'));
    expect(guess(s, 'you', 'goats')).toEqual({ error: 'repeat' });
    for (const w of ['cow', 'pig', 'farm', 'horse']) s = ok(guess(s, 'you', w));
    expect(s.guesses.you).toHaveLength(SPRINT_GUESSES);
    expect(guess(s, 'you', 'herd')).toEqual({ error: 'game-over' });
  });

  it('does not count a word it refuses as a guess, or show a hint for it', () => {
    const s = round();
    const hintsOf = () => (wordsprint.view!(s, 'you') as WordSprintView).hints;
    expect(guess(s, 'you', 'mangop')).toEqual({ error: 'unknown-word' });
    expect(s.guesses.you).toEqual([]);
    expect(hintsOf()).toEqual(['black']);
  });

  it('starts with one hint and shows the next after every wrong guess', () => {
    let s = round();
    const hintsOf = () => (wordsprint.view!(s, 'you') as WordSprintView).hints;
    expect(hintsOf()).toEqual(['black']);
    s = ok(guess(s, 'you', 'goat'));
    expect(hintsOf()).toEqual(['black', 'white']);
    // a refused guess costs nothing and shows nothing
    expect(guess(s, 'you', 'white')).toEqual({ error: 'a-hint' });
    expect(hintsOf()).toEqual(['black', 'white']);
    for (const w of ['cow', 'pig', 'farm']) s = ok(guess(s, 'you', w));
    // the fifth and last guess is made with all five hints
    expect(hintsOf()).toEqual(['black', 'white', 'soft', 'fleece', 'wool']);
    expect((wordsprint.view!(s, 'you') as WordSprintView).hintTotal).toBe(5);
  });

  it('lets you guess a hint that has not been shown yet, like any other word', () => {
    let s = round();
    s = ok(guess(s, 'you', 'wool'));
    expect(s.guesses.you![0]).toEqual({ word: 'wool', score: score('sheep', 'wool') });
    expect(guess(s, 'you', 'wool')).toEqual({ error: 'repeat' });
  });

  it('is won by finding the word, even on the last guess', () => {
    let s = round();
    for (const w of ['goat', 'cow', 'pig', 'farm']) s = ok(guess(s, 'you', w));
    s = ok(guess(s, 'you', 'sheep'));
    expect(s.winner).toBe('you');
    expect(wordsprint.status(s)).toEqual({ winner: ['you'], over: true });
    expect(guess(s, 'you', 'horse')).toEqual({ error: 'game-over' });
  });

  it('on your own, running out of guesses is over with no winner', () => {
    let s = round();
    for (const w of ['goat', 'cow', 'pig', 'farm', 'horse']) s = ok(guess(s, 'you', w));
    expect(wordsprint.status(s)).toEqual({ over: true });
  });

  it('plays the puzzle it is asked for, or one from the seed', () => {
    expect(wordsprint.init(solo, { seed: 5, puzzle: 7 }).puzzle).toBe(7);
    expect(wordsprint.init(solo, { seed: 5, puzzle: 99_999 }).puzzle).toBe(
      wordsprint.init(solo, { seed: 5 }).puzzle,
    );
    expect(wordsprint.init(solo, { seed: 5 })).toEqual(wordsprint.init(solo, { seed: 5 }));
    const seen = new Set<number>();
    for (let seed = 0; seed < 300; seed++) seen.add(wordsprint.init(solo, { seed }).puzzle);
    expect(seen.size).toBeGreaterThan(60);
  });

  it('says so, and costs nothing, when the word list has not loaded', () => {
    const s = round();
    setSprintVectors(null);
    try {
      expect(guess(s, 'you', 'goat')).toEqual({ error: 'no-word-list' });
    } finally {
      loadWordList();
    }
    expect(isError(guess(s, 'you', 'goat'))).toBe(false);
  });
});

describe('word sprint: a race', () => {
  it('goes to the first to find it, and the others are cut off', () => {
    let s = round(two);
    s = ok(guess(s, 'a', 'goat'));
    s = ok(guess(s, 'b', 'sheep'));
    expect(wordsprint.status(s)).toEqual({ winner: ['b'], over: true });
    expect(guess(s, 'a', 'cow')).toEqual({ error: 'game-over' });
  });

  it('goes to the closest guess when nobody finds it, and level is a draw', () => {
    const play = (a: string[], b: string[]) => {
      let s = round(two);
      for (let i = 0; i < SPRINT_GUESSES; i++) {
        s = ok(guess(s, 'a', a[i]!));
        s = ok(guess(s, 'b', b[i]!));
      }
      return wordsprint.status(s);
    };
    const near = ['goat', 'cow', 'pig', 'farm', 'horse'];
    const far = ['table', 'airport', 'moon', 'pizza', 'chess'];
    expect(play(near, far)).toEqual({ winner: ['a'], over: true });
    expect(play(near, near)).toEqual({ draw: true, over: true });
  });

  it('shares only how many guesses each friend has used, never the words', () => {
    let s = round(two);
    s = ok(guess(s, 'a', 'goat'));
    s = ok(guess(s, 'a', 'cow'));
    const forB = wordsprint.view!(s, 'b') as WordSprintView;
    // a has earned three hints, b still has one: each friend has their own
    expect((wordsprint.view!(s, 'a') as WordSprintView).hints).toHaveLength(3);
    expect(forB.hints).toEqual(['black']);
    expect(JSON.stringify(forB)).not.toContain('fleece');
    expect(forB.used).toEqual({ a: 2, b: 0 });
    expect(forB.mine).toEqual([]);
    expect(forB.found).toEqual({ a: false, b: false });
    expect(forB.answer).toBeNull();
    const seen = JSON.stringify(forB);
    expect(seen).not.toContain('goat');
    expect(seen).not.toContain('sheep');
    // someone who joined late only watches
    expect((wordsprint.view!(s, 'late') as WordSprintView).mine).toBeNull();
  });

  it('shows the word once the round is over', () => {
    let s = round(two);
    expect((wordsprint.view!(s, 'a') as WordSprintView).answer).toBeNull();
    s = ok(guess(s, 'a', 'sheep'));
    const view = wordsprint.view!(s, 'b') as WordSprintView;
    expect(view.answer).toBe('sheep');
    // and every hint, as a recap
    expect(view.hints).toHaveLength(5);
    expect(view.found.a).toBe(true);
    expect(view.winner).toBe('a');
  });
});
