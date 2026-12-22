# Word list for Word sprint

`wordsprint-vectors.bin` is how Word sprint says how close a guess is to the secret word. It holds the 60,000 most common plain English words, each as a short list of numbers. Words that mean similar things have similar numbers.

The score of a guess is its place among all 60,000 words, ranked by closeness to the answer. The closest words score high, an unrelated word scores near zero, and the answer is 100.

## Where it comes from

[GloVe](https://nlp.stanford.edu/projects/glove/) word vectors, trained on Wikipedia and Gigaword (the `glove.6B` set, 100 dimensions).

> Jeffrey Pennington, Richard Socher, Christopher D. Manning. 2014. _GloVe: Global Vectors for Word Representation._

Released under the [Public Domain Dedication and License v1.0](https://opendatacommons.org/licenses/pddl/1-0/). The copy read by the build script is the gensim conversion at `fse/glove-wiki-gigaword-100` on Hugging Face.

## What was changed

`pnpm build:sprint` (`scripts/build-wordsprint-vectors.mjs`) makes the file smaller in three steps:

1. Keep the 60,000 most common words made of plain letters, plus every word a puzzle uses.
2. Subtract the average word and keep the 64 directions that carry the most (principal components).
3. Squeeze every number to 4 bits, two to a byte.

The file is committed. Nobody has to run the script to play. Run it again only when the puzzles in `src/wordsprint-puzzles.ts` change.

## Format

All numbers are little-endian.

| Bytes        | What                                                                       |
| ------------ | -------------------------------------------------------------------------- |
| 0 to 3       | `LSV2`                                                                     |
| 4 to 7       | number of words                                                            |
| 8 to 11      | numbers per word (64)                                                      |
| 12 to 15     | length of the word text in bytes                                           |
| then         | the words as UTF-8, one per line, most common first                        |
| then to end  | the numbers: 4 bits each, low nibble first, value minus 8, one word at a time |

The server reads it from disk when it starts. The browser downloads it only when Word sprint is opened on one's own, and only then.
