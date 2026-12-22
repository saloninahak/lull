// turns a cut-out photo into a die-cut sticker: the photo, a white border that follows
// its outline (smoothed, the way a cutter would round it), and a hairline rim outside
// the border. saved as WebP with a transparent background.
//
//   node scripts/make-sticker.mjs cutout.png sticker.webp [--long 560] [--border 0.035] [--brighten 1.2]
//
// the input must already be cut out (a PNG with a transparent background). the rock
// paper scissors stickers were cut with @imgly/background-removal-node, which runs
// offline, and then went through this. it needs sharp, which the project doesn't
// depend on, so add it for the moment:  npm install --no-save sharp
//
//   --long      the longest side of the finished sticker, in px (default 560)
//   --border    the white border, as a share of the photo's longest side (default 0.035)
//   --rim       the hairline outside the border, in px at the finished size (default 1.4)
//   --brighten  lift a dim photo before it is bordered, 1 leaves it alone

import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const INF = 1e12;

/** one line of the squared distance transform (Felzenszwalb and Huttenlocher) */
function line(f, n, out, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/** squared distance from every pixel to the nearest 'on' pixel */
function distanceSquared(on, w, h) {
  const d = new Float64Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = on[i] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const o = new Float64Array(n);
  const z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = d[y * w + x];
    line(f, h, o, v, z);
    for (let y = 0; y < h; y++) d[y * w + x] = o[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = d[y * w + x];
    line(f, w, o, v, z);
    for (let x = 0; x < w; x++) d[y * w + x] = o[x];
  }
  return d;
}

const clear = { r: 0, g: 0, b: 0, alpha: 0 };

async function sticker(input, { long, border, rim, brighten }) {
  const SS = 2; // work at twice the size, then shrink: smooth edges

  // 1. trim the photo to what is in it
  let photo = await sharp(input).ensureAlpha().trim({ background: clear, threshold: 1 }).toBuffer();
  if (brighten !== 1) {
    photo = await sharp(photo).modulate({ brightness: brighten }).linear(1.04, 6).toBuffer();
  }
  const trimmed = await sharp(photo).metadata();

  // 2. size it so photo, border and rim end up at `long`
  const photoLong = Math.round((long * SS) / (1 + 2 * border + 0.02));
  const scale = photoLong / Math.max(trimmed.width, trimmed.height);
  const pw = Math.round(trimmed.width * scale);
  const ph = Math.round(trimmed.height * scale);
  const small = await sharp(photo).resize(pw, ph, { kernel: 'lanczos3' }).toBuffer();
  const R = Math.round(photoLong * border); // border width
  const C = Math.round(R * 0.9); // how much the cutter rounds concave corners
  const pad = R + C + Math.round(R * 0.6) + 4;
  const W = pw + pad * 2;
  const H = ph + pad * 2;

  // 3. the photo's shape on the big canvas
  const raw = await sharp(small).ensureAlpha().raw().toBuffer();
  const shape = new Uint8Array(W * H);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      shape[(y + pad) * W + (x + pad)] = raw[(y * pw + x) * 4 + 3] > 96 ? 1 : 0;
    }
  }

  // 4. the cutter's line: grow the shape by R + C, then pull it back in by C. that rounds
  //    the outline and bridges narrow gaps, between fingers or between a blade and a handle
  const near = distanceSquared(shape, W, H);
  const outside = new Uint8Array(W * H);
  for (let i = 0; i < outside.length; i++) outside[i] = Math.sqrt(near[i]) <= R + C ? 0 : 1;
  const far = distanceSquared(outside, W, H); // distance to the outside of the grown shape
  const white = Buffer.alloc(W * H * 4);
  const edge = Buffer.alloc(W * H * 4);
  const ring = rim * SS;
  for (let i = 0; i < W * H; i++) {
    const inside = Math.sqrt(far[i]);
    const cover = Math.max(0, Math.min(1, inside - C + 0.5));
    const outer = Math.max(0, Math.min(1, inside - C + ring + 0.5));
    white[i * 4] = white[i * 4 + 1] = white[i * 4 + 2] = 255;
    white[i * 4 + 3] = Math.round(cover * 255);
    edge[i * 4] = 20;
    edge[i * 4 + 1] = 20;
    edge[i * 4 + 2] = 24;
    edge[i * 4 + 3] = Math.round(outer * 255 * 0.2);
  }

  // 5. stack: rim, white border, photo
  const stack = await sharp({ create: { width: W, height: H, channels: 4, background: clear } })
    .composite([
      { input: edge, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 },
      { input: white, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 },
      { input: small, left: pad, top: pad },
    ])
    .png()
    .toBuffer();

  // 6. trim the empty margin, shrink to the finished size
  return sharp(stack)
    .trim({ background: clear, threshold: 1 })
    .resize({ width: long, height: long, fit: 'inside', kernel: 'lanczos3' })
    .webp({ quality: 88, alphaQuality: 100, effort: 6 })
    .toBuffer();
}

const [from, to, ...rest] = process.argv.slice(2);
if (!from || !to) {
  console.error(
    'usage: node scripts/make-sticker.mjs cutout.png sticker.webp [--long 560] [--border 0.035]',
  );
  process.exit(1);
}
const option = (name, fallback) => {
  const at = rest.indexOf(`--${name}`);
  return at >= 0 ? Number(rest[at + 1]) : fallback;
};
const done = await sticker(await readFile(from), {
  long: option('long', 560),
  border: option('border', 0.035),
  rim: option('rim', 1.4),
  brighten: option('brighten', 1),
});
await writeFile(to, done);
const meta = await sharp(done).metadata();
console.log(`${to}: ${meta.width}x${meta.height}, ${(done.length / 1024).toFixed(1)} KB`);
