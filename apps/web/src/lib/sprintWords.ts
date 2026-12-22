import { useCallback, useEffect, useState } from 'react';
import {
  hasSprintVectors,
  parseSprintVectors,
  setSprintVectors,
  WORD_SPRINT_PUZZLES,
} from '@lull/game-logic';
// the word list (about 2 MB). vite gives it a hashed address and the browser keeps it.
import wordListUrl from '../../../../packages/game-logic/data/wordsprint-vectors.bin?url';

/**
 * word sprint on your own scores every guess on this pc, so it needs the
 * word list. it is fetched once, when you open the game, and never again.
 * in a room the server does the scoring and nothing is fetched.
 */
let loading: Promise<void> | null = null;

export function loadWordList(): Promise<void> {
  if (hasSprintVectors()) return Promise.resolve();
  if (!loading) {
    loading = fetch(wordListUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`word list: ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => setSprintVectors(parseSprintVectors(new Uint8Array(buf))))
      .catch((e: unknown) => {
        loading = null;
        throw e;
      });
  }
  return loading;
}

export type WordListState = 'loading' | 'ready' | 'failed';

/** the state of the word list, and a way to try again */
export function useWordList(): { state: WordListState; retry: () => void } {
  const [state, setState] = useState<WordListState>(hasSprintVectors() ? 'ready' : 'loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    loadWordList().then(
      () => live && setState('ready'),
      () => live && setState('failed'),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState('loading');
    setAttempt((n) => n + 1);
  }, []);
  return { state, retry };
}

/* a new word every time ------------------------------------------------------- */

let bag: number[] = [];
let last = -1;

/**
 * the next puzzle. every puzzle comes up once, in a new order, before any
 * of them comes round again, and a new pass never starts with the one that
 * ended the last. so "another word" is always a different word.
 */
export function nextSprintPuzzle(): number {
  if (bag.length === 0) {
    bag = WORD_SPRINT_PUZZLES.map((_, i) => i);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j]!, bag[i]!];
    }
    if (bag.length > 1 && bag[bag.length - 1] === last) {
      [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1]!, bag[0]!];
    }
  }
  last = bag.pop()!;
  return last;
}
