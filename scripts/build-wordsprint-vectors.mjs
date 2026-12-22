// builds the word list word sprint scores with: packages/game-logic/data/wordsprint-vectors.bin
//
// it takes the 60,000 most common plain words from GloVe (Pennington, Socher and
// Manning, 2014: Wikipedia + Gigaword, 100 dimensions, public domain under the
// PDDL) and makes each one smaller in three steps:
//   1. subtract the average word, so what is left is what makes a word itself
//   2. find the directions that carry the most (principal components), leave
//      out the first four and keep the next 64. the first few mostly say how
//      common a word is, which makes "time" and "big" look close to everything
//      (the "all-but-the-top" fix, Mu and Viswanath, 2018)
//   3. squeeze every number to 4 bits, two to a byte
// only the first rows of the big files are downloaded, with range requests.
//
// run it again only if the puzzles change: pnpm build:sprint
// the file is committed, so nobody has to run it to play.

import { mkdir, writeFile } from 'node:fs/promises';
import { WORD_SPRINT_PUZZLES } from '../packages/game-logic/src/wordsprint-puzzles.ts';

const BASE = 'https://huggingface.co/fse/glove-wiki-gigaword-100/resolve/main';
const DIM_IN = 100;
const DIM_OUT = 64;
/** the strongest directions to leave out */
const DROP = 4;
/** rows of GloVe to look through, most common first */
const LOOK_AT = 100_000;
/** how many plain words to keep */
const KEEP = 60_000;
const OUT = new URL('../packages/game-logic/data/wordsprint-vectors.bin', import.meta.url);

async function bytes(name, from, to) {
  const res = await fetch(`${BASE}/${name}`, { headers: { range: `bytes=${from}-${to}` } });
  if (res.status !== 206) throw new Error(`${name}: expected 206, got ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** the words of the gensim pickle in order, checked against the index stored with each one */
function vocabulary(buf, count) {
  const words = [];
  let p = buf.indexOf(Buffer.from([0x58, 3, 0, 0, 0, ...Buffer.from('the')]));
  if (p < 0) throw new Error('could not find where the words start');
  const end = Buffer.from([0x75, 0x62]); // "ub": the end of one entry
  for (let i = 0; i < count; i++) {
    if (buf[p] !== 0x58) throw new Error(`entry ${i}: expected a word at ${p}`);
    const len = buf.readUInt32LE(p + 1);
    const word = buf.toString('utf8', p + 5, p + 5 + len);
    let q = p + 5 + len;
    let next = -1;
    for (let tries = 0; tries < 12 && next < 0; tries++) {
      q = buf.indexOf(end, q);
      if (q < 0) break;
      // the number is stored in one, two or four bytes, and a byte of it can look
      // like the marker for another size, so try each reading and keep the one that fits
      const readings = [];
      if (buf[q - 2] === 0x4b) readings.push(buf[q - 1]);
      if (buf[q - 3] === 0x4d) readings.push(buf.readUInt16LE(q - 2));
      if (buf[q - 5] === 0x4a) readings.push(buf.readInt32LE(q - 4));
      if (readings.includes(i)) next = q + 2;
      else q += 1;
    }
    if (next < 0) throw new Error(`lost the words at entry ${i} (${word})`);
    words.push(word);
    p = next;
    // every thousand entries the pickle closes a batch and opens the next one: skip those marks
    for (let skip = 0; skip < 8 && buf[p] !== 0x58 && i + 1 < count; skip++) p++;
  }
  return words;
}

/** eigenvalues and eigenvectors of a small symmetric matrix (the Jacobi method) */
function eigen(cov, n) {
  const a = cov.map((r) => Float64Array.from(r));
  const v = Array.from({ length: n }, (_, i) => {
    const r = new Float64Array(n);
    r[i] = 1;
    return r;
  });
  for (let sweep = 0; sweep < 80; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-16) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const x = a[k][p];
          const y = a[k][q];
          a[k][p] = c * x - s * y;
          a[k][q] = s * x + c * y;
        }
        for (let k = 0; k < n; k++) {
          const x = a[p][k];
          const y = a[q][k];
          a[p][k] = c * x - s * y;
          a[q][k] = s * x + c * y;
        }
        for (let k = 0; k < n; k++) {
          const x = v[k][p];
          const y = v[k][q];
          v[k][p] = c * x - s * y;
          v[k][q] = s * x + c * y;
        }
      }
    }
  }
  return { values: a.map((row, i) => row[i]), vectors: v };
}

console.log('reading the words...');
const model = await bytes('glove-wiki-gigaword-100.model', 0, 9_500_000);
const words = vocabulary(model, LOOK_AT);
console.log(`  ${words.length} words, from "${words[0]}" to "${words[words.length - 1]}"`);

console.log('reading the vectors (about 40 MB)...');
const rows = await bytes(
  'glove-wiki-gigaword-100.model.vectors.npy',
  128,
  128 + LOOK_AT * DIM_IN * 4 - 1,
);
const vectors = new Float32Array(rows.buffer, rows.byteOffset, LOOK_AT * DIM_IN);

// the plain words, most common first, plus every word a puzzle uses
const plain = (w) => /^[a-z]{2,14}$/.test(w);
const need = new Set(WORD_SPRINT_PUZZLES.flatMap((x) => [x.answer, ...x.hints]));
const keep = [];
const kept = new Set();
for (let i = 0; i < words.length && keep.length < KEEP; i++) {
  if (plain(words[i])) {
    keep.push(i);
    kept.add(words[i]);
  }
}
const missing = [];
for (const w of need) {
  if (kept.has(w)) continue;
  const i = words.indexOf(w);
  if (i < 0) missing.push(w);
  else {
    keep.push(i);
    kept.add(w);
  }
}
if (missing.length) {
  console.log(`\nnot in the first ${LOOK_AT} words: ${missing.join(', ')}`);
  const bad = WORD_SPRINT_PUZZLES.filter((x) =>
    [x.answer, ...x.hints].some((w) => missing.includes(w)),
  );
  console.log(`puzzles to change or drop: ${bad.map((x) => x.answer).join(', ')}`);
  process.exit(1);
}

console.log(`working out the ${DIM_OUT} directions that matter...`);
const n = keep.length;
const mean = new Float64Array(DIM_IN);
for (const row of keep) for (let d = 0; d < DIM_IN; d++) mean[d] += vectors[row * DIM_IN + d];
for (let d = 0; d < DIM_IN; d++) mean[d] /= n;
const cov = Array.from({ length: DIM_IN }, () => new Float64Array(DIM_IN));
const centred = new Float64Array(DIM_IN);
for (const row of keep) {
  for (let d = 0; d < DIM_IN; d++) centred[d] = vectors[row * DIM_IN + d] - mean[d];
  for (let a = 0; a < DIM_IN; a++)
    for (let b = a; b < DIM_IN; b++) cov[a][b] += centred[a] * centred[b];
}
for (let a = 0; a < DIM_IN; a++) {
  for (let b = a; b < DIM_IN; b++) {
    cov[a][b] /= n;
    cov[b][a] = cov[a][b];
  }
}
const { values, vectors: axes } = eigen(cov, DIM_IN);
const order = [...values.keys()].sort((x, y) => values[y] - values[x]).slice(DROP, DROP + DIM_OUT);
const total = values.reduce((s, x) => s + x, 0);
console.log(
  `  these keep ${((order.reduce((s, k) => s + values[k], 0) / total) * 100).toFixed(1)}% of what the words say`,
);

// every word shrunk to length one, then scaled so one byte is used well
const squeezed = new Float32Array(n * DIM_OUT);
keep.forEach((row, i) => {
  for (let d = 0; d < DIM_IN; d++) centred[d] = vectors[row * DIM_IN + d] - mean[d];
  let len = 0;
  for (let k = 0; k < DIM_OUT; k++) {
    let sum = 0;
    for (let d = 0; d < DIM_IN; d++) sum += centred[d] * axes[d][order[k]];
    squeezed[i * DIM_OUT + k] = sum;
    len += sum * sum;
  }
  len = Math.sqrt(len) || 1;
  for (let k = 0; k < DIM_OUT; k++) squeezed[i * DIM_OUT + k] /= len;
});
// 4 bits is 15 steps, -7 to 7. the scale covers nearly every number, and the rare big one is clipped
const sorted = Float32Array.from(squeezed, Math.abs).sort();
const top = sorted[Math.floor(sorted.length * 0.999)];
const scale = 7 / top;
const packed = Buffer.alloc((n * DIM_OUT) / 2);
for (let i = 0; i < n * DIM_OUT; i += 2) {
  const lo = Math.max(-7, Math.min(7, Math.round(squeezed[i] * scale))) + 8;
  const hi = Math.max(-7, Math.min(7, Math.round(squeezed[i + 1] * scale))) + 8;
  packed[i / 2] = lo | (hi << 4);
}

const text = Buffer.from(keep.map((row) => words[row]).join('\n'), 'utf8');
const head = Buffer.alloc(16);
head.write('LSV2', 0, 'ascii');
head.writeUInt32LE(n, 4);
head.writeUInt32LE(DIM_OUT, 8);
head.writeUInt32LE(text.length, 12);
await mkdir(new URL('./', OUT), { recursive: true });
await writeFile(OUT, Buffer.concat([head, text, packed]));
console.log(
  `\nwrote ${n} words x ${DIM_OUT} numbers: ${((16 + text.length + packed.length) / 1e6).toFixed(2)} MB`,
);
