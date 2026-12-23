/**
 * a pencil, in code. strokes with a little hand in them: ends that land a
 * touch off, a slight bow, a circle that does not quite close. the same seed
 * always draws the same stroke, so a mark looks the same on every screen and
 * every time it is drawn again, and nothing is random while rendering.
 *
 * everything returns svg path data. the screens draw it with the motion
 * helpers in `motion.ts`, so it draws itself like a pencil would.
 */

export type Pt = readonly [number, number];

/** a small seeded generator (mulberry32): one seed gives one fixed run of numbers in 0..1 */
export function seeded(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** any text to a seed (fnv-1a) */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

type Rand = () => number;

const r1 = (v: number) => Math.round(v * 10) / 10;
/** a number from -1 to 1 */
const spread = (rand: Rand) => rand() * 2 - 1;

export type LineOptions = {
  /** how far each end may land from where it was aimed */
  shake?: number;
  /** how far the middle may bow off the straight */
  bow?: number;
  /** how far the stroke may run on past each end */
  reach?: number;
};

/** one stroke from a to b: the ends land a touch off, it may run a little past, and it bows a hair */
export function penLine(
  rand: Rand,
  a: Pt,
  b: Pt,
  { shake = 1, bow = 3, reach = 0 }: LineOptions = {},
): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const back = rand() * reach;
  const fore = rand() * reach;
  const sx = a[0] - ux * back + spread(rand) * shake;
  const sy = a[1] - uy * back + spread(rand) * shake;
  const ex = b[0] + ux * fore + spread(rand) * shake;
  const ey = b[1] + uy * fore + spread(rand) * shake;
  const bend = spread(rand) * bow;
  const mx = (sx + ex) / 2 - uy * bend;
  const my = (sy + ey) / 2 + ux * bend;
  return `M ${r1(sx)} ${r1(sy)} Q ${r1(mx)} ${r1(my)} ${r1(ex)} ${r1(ey)}`;
}

/** a smooth curve through the points (catmull-rom, written as cubic beziers) */
function smooth(pts: readonly Pt[]): string {
  const first = pts[0];
  if (!first) return '';
  let d = `M ${r1(first[0])} ${r1(first[1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p0 = pts[i - 1] ?? p1;
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return d;
}

/**
 * a circle by hand: it starts near the top, goes round once and a little more,
 * leans a touch, and tucks in at the end where it began.
 */
export function penRing(rand: Rand, cx: number, cy: number, r: number): string {
  const dir = rand() < 0.7 ? -1 : 1; // most hands go round anticlockwise
  const start = -Math.PI / 2 + spread(rand) * 0.8;
  const turns = 1.08 + rand() * 0.1;
  const rx = r * (1 + spread(rand) * 0.07);
  const ry = r * (1 + spread(rand) * 0.07);
  const lean = spread(rand) * 0.4;
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const steps = 24;
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = start + dir * t * turns * Math.PI * 2;
    // the radius breathes a little, and the last part tucks inside the start
    const tail = Math.max(0, (t - 0.8) / 0.2);
    const k = 1 + 0.045 * Math.sin(2 * a + p1) + 0.03 * Math.sin(3 * a + p2) - 0.12 * tail * tail;
    const x = rx * k * Math.cos(a);
    const y = ry * k * Math.sin(a);
    pts.push([
      cx + x * Math.cos(lean) - y * Math.sin(lean),
      cy + x * Math.sin(lean) + y * Math.cos(lean),
    ]);
  }
  return smooth(pts);
}

/** the same smooth curve, closed into a loop */
function smoothLoop(pts: readonly Pt[]): string {
  const n = pts.length;
  if (n < 3) return '';
  const at = (i: number) => pts[(i + n) % n]!;
  let d = `M ${r1(at(0)[0])} ${r1(at(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return `${d} Z`;
}

/**
 * a round blot pressed on by hand, like a bingo dauber or an ink stamp: closed, a
 * little lumpy, never quite a circle. fill it, don't stroke it.
 */
export function penBlob(seed: number, cx: number, cy: number, r: number): string {
  const rand = seeded(seed);
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const a1 = 0.04 + rand() * 0.04;
  const a2 = 0.025 + rand() * 0.03;
  const steps = 14;
  const pts: Pt[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const k = 1 + a1 * Math.sin(2 * a + p1) + a2 * Math.sin(3 * a + p2) + spread(rand) * 0.02;
    pts.push([cx + r * k * Math.cos(a), cy + r * k * Math.sin(a)]);
  }
  return smoothLoop(pts);
}

/**
 * pencil shading: parallel strokes across a box, in the order a hand makes them,
 * slanted `angle` degrees. clip them to the shape being shaded.
 */
export function penHatch(
  seed: number,
  box: readonly [number, number, number, number],
  gap: number,
  angle = -35,
): string[] {
  const rand = seeded(seed);
  const [x0, y0, x1, y1] = box;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  // long enough to cross the box at any slant
  const half = Math.hypot(x1 - x0, y1 - y0) / 2 + gap;
  const t = (angle * Math.PI) / 180;
  const ux = Math.cos(t);
  const uy = Math.sin(t);
  const out: string[] = [];
  for (let s = -half; s <= half; s += gap) {
    const mx = cx - uy * s;
    const my = cy + ux * s;
    out.push(
      penLine(rand, [mx - ux * half, my - uy * half], [mx + ux * half, my + uy * half], {
        shake: gap * 0.12,
        bow: gap * 0.3,
      }),
    );
  }
  return out;
}

/* things the games draw ---------------------------------------------------- */

/** an x in a 100-unit cell: two quick strokes that cross near the middle */
export function penCross(seed: number): [string, string] {
  const rand = seeded(seed);
  const lean = spread(rand) * 3;
  const opts = { shake: 2.2, bow: 3.4, reach: 4 };
  const first = penLine(rand, [29 + lean, 28], [71 + lean, 72], opts);
  const second = penLine(rand, [71 - lean, 29], [29 - lean, 71], opts);
  return [first, second];
}

/** an o in a 100-unit cell */
export function penCircle(seed: number): string {
  const rand = seeded(seed);
  return penRing(rand, 50 + spread(rand) * 1.5, 50 + spread(rand) * 1.5, 21);
}

/**
 * the hash of a tic tac toe board, in the order a hand draws it: the upright
 * lines first, then the lines across. each runs a little short or a little
 * long, like it was drawn without looking.
 */
export function penGrid(n: number, units: number, seed: number): string[] {
  const rand = seeded(seed);
  const cell = units / n;
  const lines: string[] = [];
  for (const upright of [true, false]) {
    for (let k = 1; k < n; k++) {
      const at = k * cell;
      const from = cell * (-0.03 + rand() * 0.12);
      const to = units - cell * (-0.03 + rand() * 0.12);
      const drift = spread(rand) * 1.2;
      const opts = { shake: 0.8, bow: 2.6 };
      lines.push(
        upright
          ? penLine(rand, [at + drift, from], [at - drift, to], opts)
          : penLine(rand, [from, at + drift], [to, at - drift], opts),
      );
    }
  }
  return lines;
}

/** the line struck through a winning row: a quick stroke that runs a little past each end */
export function penStrike(seed: number, a: Pt, b: Pt): string {
  return penLine(seeded(seed), a, b, { shake: 1.6, bow: 5, reach: 3 });
}

/** a quick double underline in a 200 by 12 box: along, then back a little lower */
export function penUnderline(seed: number): [string, string] {
  const rand = seeded(seed);
  return [
    penLine(rand, [3, 5], [197, 4.5], { shake: 1.1, bow: 3.5 }),
    penLine(rand, [186, 8.5], [30, 8], { shake: 1, bow: 3 }),
  ];
}

/**
 * tally marks, in fives: four strokes and one across them. every stroke has its
 * own seed, so adding one leaves the others exactly as they were.
 */
export function penTally(count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const rand = seeded(seedOf(`tally:${i}`));
    const group = Math.floor(i / 5);
    const at = i % 5;
    const x0 = group * 28;
    if (at < 4) {
      const x = x0 + at * 5.5;
      out.push(
        penLine(rand, [x + spread(rand) * 0.5, 1], [x + spread(rand) * 0.7, 15], {
          shake: 0.5,
          bow: 1.2,
        }),
      );
    } else {
      out.push(penLine(rand, [x0 - 3, 12], [x0 + 19, 3.5], { shake: 0.6, bow: 1.6, reach: 1 }));
    }
  }
  return out;
}

/** the box the tally for `count` fills, in its own units, so it can be centered exactly (see `penTally`) */
export function tallyBox(count: number): { x: number; width: number } {
  if (count <= 0) return { x: 0, width: 1 };
  const group = Math.floor((count - 1) / 5);
  const inGroup = ((count - 1) % 5) + 1;
  // the stroke across a finished group starts a little to the left of it
  const left = count >= 5 ? -3 : 0;
  const right = group * 28 + (inGroup === 5 ? 19 : (inGroup - 1) * 5.5);
  return { x: left - 1.6, width: right - left + 3.2 };
}
