/**
 * the word list behind word sprint's percentages (readme 7.20).
 *
 * it is the 60,000 most common plain English words, each with a vector of 64
 * numbers that says what the word means: words used in the same places get
 * vectors that point the same way. that is how "wool" can sit close to
 * "sheep" and "board" far from it, with no list of related words written by
 * hand.
 *
 * the vectors are GloVe (Pennington, Socher and Manning, 2014), public
 * domain under the PDDL. scripts/build-wordsprint-vectors.mjs shrinks them to
 * 64 numbers of 4 bits each, after taking out the directions that only say
 * how common a word is. the file is
 * packages/game-logic/data/wordsprint-vectors.bin, about 2.4 MB. the server
 * reads it at start, and the browser fetches it when you open word sprint on
 * your own.
 *
 * the rules stay pure: the list is set once, and then it never changes.
 */

export type SprintVectors = {
  words: readonly string[];
  index: ReadonlyMap<string, number>;
  dim: number;
  /** words.length rows of `dim` numbers, each from -7 to 7 */
  data: Int8Array;
  /** the length of each row, so a similarity is a dot product over two lengths */
  norms: Float32Array;
};

const MAGIC = 'LSV2';

/** read the file made by scripts/build-wordsprint-vectors.mjs */
export function parseSprintVectors(bytes: Uint8Array): SprintVectors {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  if (magic !== MAGIC) throw new Error('that is not a word sprint word list');
  const count = view.getUint32(4, true);
  const dim = view.getUint32(8, true);
  const textLength = view.getUint32(12, true);

  // the words are plain a to z, one per line, so no text decoder is needed
  let text = '';
  for (let at = 16; at < 16 + textLength; at += 8192) {
    const end = Math.min(16 + textLength, at + 8192);
    text += String.fromCharCode(...bytes.subarray(at, end));
  }
  const words = text.split('\n');
  if (words.length !== count) throw new Error('the word list is damaged');

  // two numbers to a byte, each from -7 to 7 stored as 1 to 15
  const packed = bytes.subarray(16 + textLength, 16 + textLength + (count * dim) / 2);
  const data = new Int8Array(count * dim);
  for (let i = 0; i < packed.length; i++) {
    data[2 * i] = (packed[i]! & 15) - 8;
    data[2 * i + 1] = (packed[i]! >> 4) - 8;
  }
  const norms = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let d = 0; d < dim; d++) sum += data[i * dim + d]! ** 2;
    norms[i] = Math.sqrt(sum) || 1;
  }
  return { words, index: new Map(words.map((w, i) => [w, i])), dim, data, norms };
}

let current: SprintVectors | null = null;
/** how close every word is to one answer, worked out once and kept */
const closeness = new Map<string, Float32Array>();

export function setSprintVectors(vectors: SprintVectors | null): void {
  current = vectors;
  closeness.clear();
}

export const hasSprintVectors = () => current !== null;

/** is this a word the list knows? */
export const sprintKnows = (word: string) => current?.index.has(word) ?? false;

function closenessTo(v: SprintVectors, answer: number, key: string): Float32Array {
  const cached = closeness.get(key);
  if (cached) return cached;
  const { data, norms, dim, words } = v;
  const sims = new Float32Array(words.length);
  for (let j = 0; j < words.length; j++) {
    let dot = 0;
    for (let d = 0; d < dim; d++) dot += data[j * dim + d]! * data[answer * dim + d]!;
    sims[j] = dot / (norms[j]! * norms[answer]!);
  }
  closeness.set(key, sims);
  return sims;
}

/**
 * how many words in the list are closer in meaning to `answer` than `guess`
 * is, not counting the answer itself. 0 is the nearest word there is. null
 * when either word isn't on the list.
 */
export function sprintRank(answer: string, guess: string): number | null {
  const v = current;
  if (!v) return null;
  const a = v.index.get(answer);
  const g = v.index.get(guess);
  if (a === undefined || g === undefined) return null;
  const sims = closenessTo(v, a, answer);
  const mine = sims[g]!;
  let closer = 0;
  for (let j = 0; j < sims.length; j++) if (j !== a && sims[j]! > mine) closer++;
  return closer;
}

/** the closest words to an answer, nearest first. for tests and for checking a puzzle. */
export function sprintNeighbours(answer: string, count = 10): string[] {
  const v = current;
  const a = v?.index.get(answer);
  if (!v || a === undefined) return [];
  const sims = closenessTo(v, a, answer);
  return [...sims.keys()]
    .filter((j) => j !== a)
    .sort((x, y) => sims[y]! - sims[x]!)
    .slice(0, count)
    .map((j) => v.words[j]!);
}
