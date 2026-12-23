import { hasSprintVectors, parseSprintVectors, setSprintVectors } from '@lull/game-logic';
// word sprint judges every guess on the server, so the server needs its word list
// (packages/game-logic/data). wrangler bundles it into the worker as bytes.
import list from '../../../packages/game-logic/data/wordsprint-vectors.bin';

/**
 * read the word list. this runs once, when the worker starts, which has its own
 * allowance, so no message pays for it. without the list that one game says so
 * and the rest carry on.
 */
export function loadWordList(): void {
  if (hasSprintVectors()) return;
  try {
    setSprintVectors(parseSprintVectors(new Uint8Array(list)));
  } catch (e) {
    console.error('word sprint: could not load the word list', e);
  }
}
