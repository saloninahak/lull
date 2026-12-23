import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Transition } from 'motion/react';
import { validPath } from '@lull/game-logic';
import { Disc, StickerShadow, useSvgId } from '../../components/pieces';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { breathe, drawIn, HOP, hopTiming, settle, slap, stroke } from '../../lib/motion';
import { seeded, seedOf } from '../../lib/pencil';
import { useRoving } from '../../lib/roving';
import { play } from '../../lib/sound';

/** 100 units per cell */
const CELL = 100;
/** a number's sticker, its white border included */
const NUM = 31;
const NUM_EDGE = 4.5;
/** the pen tip on the end of your line */
const TIP = 15;
const TIP_EDGE = 4;

/** a new grid, in seconds: the frame and its lines draw themselves, then the numbers go on in order */
const LAND_AT = 0.36;
const LAND_GAP = 0.065;

/** a finished line, in seconds: light runs along it from 1 to the end, then the numbers hop in turn */
const GLINT_AT = 0.2;
const glintTime = (cells: number) => 0.8 + cells * 0.012;

type BoardProps = {
  size: number;
  numbers: readonly number[];
  /** your line so far */
  path: readonly number[];
  editable: boolean;
  /** the line changed while dragging */
  onDraft: (cells: number[]) => void;
  /** the finger lifted, or a key was pressed: time to tell the server */
  onCommit: (cells: number[]) => void;
};

/** where a tap on `cell` takes the line: start it, grow it, or pull it back */
export function stepTo(
  puzzle: { size: number; numbers: readonly number[] },
  path: readonly number[],
  cell: number,
): number[] | null {
  const at = path.indexOf(cell);
  if (at >= 0) return path.slice(0, at + 1);
  const next = [...path, cell];
  return validPath({ size: puzzle.size as 6 | 7, numbers: [...puzzle.numbers] }, next)
    ? next
    : null;
}

/** the frame, as one stroke that starts along the top, so it can draw itself round */
function frameOf(at: number, side: number, r: number): string {
  const end = at + side;
  return [
    `M ${at + r} ${at} H ${end - r} A ${r} ${r} 0 0 1 ${end} ${at + r}`,
    `V ${end - r} A ${r} ${r} 0 0 1 ${end - r} ${end}`,
    `H ${at + r} A ${r} ${r} 0 0 1 ${at} ${end - r}`,
    `V ${at + r} A ${r} ${r} 0 0 1 ${at + r} ${at}`,
  ].join(' ');
}

/** the lines between the cells: the uprights, then across. straight, so the grid stays crisp. */
function linesOf(size: number, units: number): string[] {
  const at = Array.from({ length: size - 1 }, (_, k) => (k + 1) * CELL);
  return [...at.map((x) => `M ${x} 0 V ${units}`), ...at.map((y) => `M 0 ${y} H ${units}`)];
}

/**
 * a wooden tick each time your line takes in a number, whether it got there by a
 * drag, a key or a hint. pulling the line back is quiet.
 */
function useBoardSounds(reached: number) {
  const before = useRef(reached);
  useEffect(() => {
    const prev = before.current;
    before.current = reached;
    if (reached > prev) play('tick');
  }, [reached]);
}

/**
 * the zip grid. the frame and its lines draw themselves, then the numbers are pressed
 * on, in order, as stickers. a soft line runs through the cell centers in the accent,
 * with a pen tip on its end that chases each new cell. a number your line takes in
 * pops and takes the accent. dragging back over your own line pulls it back to that
 * cell. a finished line catches the light from 1 to the end, and the numbers hop.
 */
export function ZipBoard({ size, numbers, path, editable, onDraft, onCommit }: BoardProps) {
  const units = size * CELL;
  const reduce = useReducedMotion();
  const shadow = useSvgId('zip-shadow');
  const dragging = useRef(false);
  const latest = useRef<number[]>([...path]);
  useEffect(() => {
    if (!dragging.current) latest.current = [...path];
  }, [path]);

  const points = useMemo(
    () => Array.from({ length: size * size }, (_, i) => [i % size, Math.floor(i / size)] as const),
    [size],
  );
  const { onKeyDown: rove, itemProps } = useRoving(points);
  // backspace takes the line back one cell
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.key === 'Backspace' || e.key === 'Delete') && editable) {
      e.preventDefault();
      if (latest.current.length > 0) {
        latest.current = latest.current.slice(0, -1);
        onCommit(latest.current);
      }
      return;
    }
    rove(e);
  };
  const onLine = useMemo(() => new Set(path), [path]);

  const center = (c: number) =>
    [(c % size) * CELL + CELL / 2, Math.floor(c / size) * CELL + CELL / 2] as const;
  const d = path.map((c, i) => `${i ? 'L' : 'M'} ${center(c)[0]} ${center(c)[1]}`).join(' ');

  const frame = useMemo(() => frameOf(1, units - 2, 18), [units]);
  const lines = useMemo(() => linesOf(size, units), [size, units]);
  // each number sits a few degrees off the straight, the same way on every screen
  const tilts = useMemo(
    () => numbers.map((n, i) => (n ? (seeded(seedOf(`zip:${size}:${i}:${n}`))() * 2 - 1) * 5 : 0)),
    [numbers, size],
  );

  const head = path[path.length - 1];
  const count = Math.max(0, ...numbers);
  const done = head !== undefined && path.length === size * size && numbers[head] === count;
  useBoardSounds(path.reduce((n, c) => (numbers[c] ? n + 1 : n), 0));

  // every cell the line takes, the pen tip lands on it. pulling the line back just slides it.
  const [tip, setTip] = useState({ length: path.length, lands: 0 });
  if (tip.length !== path.length) {
    setTip({ length: path.length, lands: path.length > tip.length ? tip.lands + 1 : tip.lands });
  }

  const step = (cell: number) => {
    const next = stepTo({ size, numbers }, latest.current, cell);
    if (!next) return false;
    latest.current = next;
    onDraft(next);
    return true;
  };

  const cellAt = (e: PointerEvent) => {
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const v = el?.closest<HTMLElement>('[data-cell]')?.dataset.cell;
    return v === undefined ? null : Number(v);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!editable || e.button !== 0) return;
    const cell = cellAt(e);
    if (cell === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    step(cell);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const cell = cellAt(e);
    if (cell === null || cell === latest.current[latest.current.length - 1]) return;
    step(cell);
  };

  const onPointerUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onCommit(latest.current);
  };

  const shine = glintTime(path.length);

  return (
    <div className="relative aspect-square w-[min(calc(100vw_-_48px),calc(100dvh_-_420px),440px)] min-w-[280px]">
      <svg
        viewBox={`0 0 ${units} ${units}`}
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
        focusable="false"
      >
        <StickerShadow id={shadow} unit={units / 400} />
        <motion.path
          d={frame}
          fill="none"
          className="stroke-faint"
          strokeWidth={2}
          {...drawIn(reduce, stroke(0.45))}
        />
        <g fill="none" className="stroke-hairline" strokeWidth={2}>
          {lines.map((l, i) => (
            <motion.path key={l} d={l} {...drawIn(reduce, stroke(0.24, 0.06 + i * 0.022))} />
          ))}
        </g>
        {path.length > 0 ? (
          <path
            d={path.length === 1 ? `${d} L ${center(path[0]!)[0]} ${center(path[0]!)[1]}` : d}
            fill="none"
            stroke="var(--accent)"
            strokeOpacity={0.4}
            strokeWidth={CELL * 0.42}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {done ? <LineGlint d={d} cells={path.length} delay={GLINT_AT} duration={shine} /> : null}
        {/* under the numbers, so a number the line is on covers it */}
        <AnimatePresence>
          {head !== undefined ? (
            <Tip
              key="tip"
              at={center(head)}
              lands={tip.lands}
              live={editable && !done}
              shadow={shadow}
            />
          ) : null}
        </AnimatePresence>
        {numbers.map((n, i) => {
          if (!n) return null;
          const [x, y] = center(i);
          return (
            <NumberDisc
              key={i}
              x={x}
              y={y}
              n={n}
              tilt={tilts[i] ?? 0}
              on={onLine.has(i)}
              landAt={LAND_AT + (n - 1) * LAND_GAP}
              hopAt={done ? GLINT_AT + shine : null}
              shadow={shadow}
            />
          );
        })}
      </svg>

      <div
        role="grid"
        aria-label={copy.play.board}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="absolute inset-0 grid touch-none select-none"
        style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}
      >
        {numbers.map((n, i) => (
          <button
            key={i}
            type="button"
            role="gridcell"
            data-cell={i}
            {...itemProps(i)}
            aria-label={copy.zip.cell(Math.floor(i / size), i % size, n, onLine.has(i))}
            aria-disabled={!editable}
            onClick={(e) => {
              // keyboard and screen readers. a mouse tap is handled on pointer down.
              if (e.detail !== 0 || !editable) return;
              if (step(i)) onCommit(latest.current);
            }}
            className={cx(
              'rounded-md outline-offset-[-6px]',
              editable ? 'cursor-pointer' : 'cursor-default',
            )}
          />
        ))}
      </div>
    </div>
  );
}

type NumberProps = {
  x: number;
  y: number;
  n: number;
  /** a few degrees off the straight, like it was pressed on by hand */
  tilt: number;
  /** on your line: the face takes the accent */
  on: boolean;
  /** when it goes onto a new grid, in seconds */
  landAt: number;
  /** once the line is done: when the hops begin, in seconds */
  hopAt: number | null;
  shadow: string;
};

/**
 * a number, printed on a round sticker. it's pressed onto a new grid in its turn, pops
 * and takes the accent when your line takes it in, goes back to ink if the line is
 * pulled back past it, and hops once the line is done.
 */
function NumberDisc({ x, y, n, tilt, on, landAt, hopAt, shadow }: NumberProps) {
  const face = NUM - NUM_EDGE;
  return (
    <g transform={`translate(${x} ${y})`}>
      <motion.g
        initial={{ opacity: 0, y: -10, scale: 1.45, rotate: tilt - 14 }}
        animate={{ opacity: 1, y: 0, scale: 1, rotate: tilt }}
        transition={{ ...slap, delay: landAt, opacity: { duration: 0.12, delay: landAt } }}
      >
        <motion.g
          animate={hopAt !== null ? HOP : { y: 0, scale: 1 }}
          transition={hopAt !== null ? hopTiming(n - 1, hopAt) : { duration: 0.2 }}
        >
          {/* the pop as the line takes it in. one already on the line when the board went up just sits. */}
          <motion.g initial={false} animate={{ scale: on ? [1.3, 1] : 1 }} transition={slap}>
            <Disc r={NUM} edge={NUM_EDGE} color="var(--text)" shadow={shadow} groove={false}>
              <motion.circle
                r={face}
                fill="var(--accent)"
                initial={false}
                animate={{ opacity: on ? 1 : 0 }}
                transition={{ duration: 0.18 }}
              />
              {/* a hairline where the print meets the border, so an ink face still reads on a dark page */}
              <circle r={face} fill="none" stroke="var(--sticker-rim)" strokeWidth={1.2} />
              <text
                dy="0.35em"
                textAnchor="middle"
                fill="var(--bg)"
                fontSize={25}
                fontWeight={500}
                className="font-mono"
              >
                {n}
              </text>
            </Disc>
          </motion.g>
        </motion.g>
      </motion.g>
    </g>
  );
}

type TipProps = {
  at: readonly [number, number];
  /** goes up each time the line takes a cell, so the tip lands again */
  lands: number;
  /** the line is still yours to draw: the tip breathes while it waits */
  live: boolean;
  shadow: string;
};

/**
 * the pen tip on the end of your line: it chases the newest cell on a spring, lands
 * on each one with a little press, and breathes while the line waits for more.
 */
function Tip({ at, lands, live, shadow }: TipProps) {
  const [x, y] = at;
  return (
    <motion.g
      initial={{ x, y, opacity: 0 }}
      animate={{ x, y, opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.14 } }}
      transition={{ x: slap, y: slap, opacity: { duration: 0.12 } }}
    >
      <motion.g
        animate={live ? { scale: [1, 1.12, 1] } : { scale: 1 }}
        transition={live ? breathe : settle}
      >
        <motion.g key={lands} initial={{ scale: 1.4 }} animate={{ scale: 1 }} transition={slap}>
          <Disc r={TIP} edge={TIP_EDGE} color="var(--accent)" shadow={shadow} groove={false} />
        </motion.g>
      </motion.g>
    </motion.g>
  );
}

/**
 * light running along a finished line once, from 1 to the end: a pale dash with a soft
 * halo round it. the dash is measured along the line, so it is about two cells long on
 * any grid. with reduced motion it isn't there at all.
 */
function LineGlint({
  d,
  cells,
  delay,
  duration,
}: {
  d: string;
  cells: number;
  delay: number;
  duration: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return null;
  const dash = Math.min(0.4, 2 / Math.max(1, cells - 1));
  // it starts just before the line and leaves just past its end, so nothing shows at either
  const initial = { pathLength: dash, pathSpacing: 1 + dash, pathOffset: -dash, opacity: 0 };
  const animate = { pathOffset: 1, opacity: [0, 1, 1, 0] };
  const transition: Transition = {
    pathOffset: { duration, delay, ease: [0.45, 0, 0.35, 1] },
    opacity: { duration, delay, times: [0, 0.08, 0.86, 1] },
  };
  return (
    <g fill="none" stroke="var(--sticker-edge)" strokeLinecap="round" strokeLinejoin="round">
      <motion.path
        d={d}
        strokeWidth={CELL * 0.34}
        strokeOpacity={0.35}
        initial={initial}
        animate={animate}
        transition={transition}
      />
      <motion.path
        d={d}
        strokeWidth={CELL * 0.13}
        strokeOpacity={0.9}
        initial={initial}
        animate={animate}
        transition={transition}
      />
    </g>
  );
}
