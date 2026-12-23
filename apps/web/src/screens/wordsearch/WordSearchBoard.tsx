import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { lineBetween, type Placement } from '@lull/game-logic';
import { useSvgId } from '../../components/pieces';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { breathe, drawIn, flick, HOP, hopTiming, slap } from '../../lib/motion';
import { nudge } from '../../lib/nudge';
import { penLine, seeded, seedOf, type Pt } from '../../lib/pencil';
import { nearestInDirection } from '../../lib/roving';
import { play } from '../../lib/sound';

/** 100 units per cell in the overlay */
const CELL = 100;
/** how wide a highlighter swipe is */
const SWIPE = CELL * 0.72;

/** a find, in seconds: the swipe, its letters hopping along behind it, then light crossing it */
const SWIPE_TIME = 0.32;
const HOP_AT = 0.12;
const GLINT_AT = 0.4;
/** every word found: each swipe catches the light in turn, in the order they were found */
const SOLVED_AT = 1.05;
const SOLVED_GAP = 0.12;

type BoardProps = {
  size: number;
  grid: readonly string[];
  words: readonly string[];
  /** your finds */
  found: readonly Placement[];
  editable: boolean;
  /** a cell to point at, from a hint */
  hintCell?: number | null;
  onFind: (from: number, to: number, el: Element | null) => void;
};

/** where a drag from `start` toward `over` lands, snapped to the nearest of the eight ways */
function snap(size: number, start: number, over: number): number {
  const r = Math.floor(start / size);
  const c = start % size;
  const dr = Math.floor(over / size) - r;
  const dc = (over % size) - c;
  if (dr === 0 && dc === 0) return start;
  const angle = Math.round(Math.atan2(dr, dc) / (Math.PI / 4)) * (Math.PI / 4);
  const sr = Math.round(Math.sin(angle));
  const sc = Math.round(Math.cos(angle));
  let len = Math.max(Math.abs(dr), Math.abs(dc));
  while (len > 0) {
    const er = r + sr * len;
    const ec = c + sc * len;
    if (er >= 0 && er < size && ec >= 0 && ec < size) return er * size + ec;
    len--;
  }
  return start;
}

const centerOf = (size: number, c: number): Pt => [
  (c % size) * CELL + CELL / 2,
  Math.floor(c / size) * CELL + CELL / 2,
];

type Swipe = { word: string; from: Pt; to: Pt; d: string };

/**
 * a find, swiped by hand with a highlighter from its first letter to its last: a slight
 * bow, ends that land a touch off. seeded by the word and where it is, so it is the
 * same swipe on every screen.
 */
function swipeOf(size: number, { word, cells }: Placement): Swipe {
  const from = centerOf(size, cells[0]!);
  const to = centerOf(size, cells[cells.length - 1]!);
  const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const rand = seeded(seedOf(`ws:${word}:${cells[0]}-${cells[cells.length - 1]}`));
  const d = penLine(rand, from, to, { shake: 3, bow: Math.min(14, 4 + span * 0.012), reach: 6 });
  return { word, from, to, d };
}

/** a gentle chime for every word found, so a room hears its own finds land */
function useBoardSounds(count: number) {
  const before = useRef(count);
  useEffect(() => {
    const prev = before.current;
    before.current = count;
    if (count > prev) play('chime');
  }, [count]);
}

/**
 * a square of letters in mono. drag from a word's first letter to its last
 * (or click one, then the other). each find is swiped with a highlighter in the
 * accent, its letters hop along it, light crosses it, and the word is struck off
 * the list in pencil. find them all and every swipe catches the light in turn.
 */
export function WordSearchBoard({
  size,
  grid,
  words,
  found,
  editable,
  hintCell = null,
  onFind,
}: BoardProps) {
  const reduce = useReducedMotion();
  const units = size * CELL;
  const points = useMemo(
    () => Array.from({ length: size * size }, (_, i) => [i % size, Math.floor(i / size)] as const),
    [size],
  );
  const [focus, setFocus] = useState(0);
  /** the first letter picked by a click or the keyboard */
  const [anchor, setAnchor] = useState<number | null>(null);
  /** a drag in progress: where it began and where it reaches */
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dragging = useRef(false);
  const cellRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const center = (c: number) => centerOf(size, c);
  const capsule = (from: number, to: number) => {
    const [x1, y1] = center(from);
    const [x2, y2] = center(to);
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  };
  const inFound = useMemo(() => new Set(found.flatMap((f) => f.cells)), [found]);
  const doneWords = new Set(found.map((f) => f.word));
  const swipes = useMemo(() => found.map((f) => swipeOf(size, f)), [found, size]);
  const allFound = words.length > 0 && found.length >= words.length;
  useBoardSounds(found.length);

  // the word just found, so its letters can hop and its swipe catch the light.
  // finds already there when the board went up (joining a room mid-race) just sit.
  const [fresh, setFresh] = useState<{ count: number; word: string | null; n: number }>({
    count: found.length,
    word: null,
    n: 0,
  });
  if (fresh.count !== found.length) {
    const grew = found.length > fresh.count;
    setFresh({
      count: found.length,
      word: grew ? (found[found.length - 1]?.word ?? null) : null,
      n: fresh.n + 1,
    });
  }
  /** each letter of the fresh word, and how far along the word it is */
  const hops = useMemo(() => {
    const f = found.find((p) => p.word === fresh.word);
    return new Map(f ? f.cells.map((c, i) => [c, i] as const) : []);
  }, [found, fresh.word]);
  const freshSwipe = swipes.find((s) => s.word === fresh.word);

  const submit = (from: number, to: number, el: Element | null) => {
    if (!lineBetween(size, from, to)) return nudge(el);
    onFind(from, to, el);
  };

  const pick = (cell: number, el: Element | null) => {
    if (!editable) return nudge(el);
    if (anchor === null) return setAnchor(cell);
    if (anchor === cell) return setAnchor(null);
    const from = anchor;
    setAnchor(null);
    submit(from, cell, el);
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
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    setDrag({ from: cell, to: cell });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current || !drag) return;
    const cell = cellAt(e);
    if (cell === null) return;
    const to = snap(size, drag.from, cell);
    if (to !== drag.to) setDrag({ ...drag, to });
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current || !drag) return;
    dragging.current = false;
    const { from, to } = drag;
    setDrag(null);
    const el = cellRefs.current[to] ?? null;
    // no movement is a click: it picks a first letter, or finishes one
    if (from === to) return pick(from, el);
    setAnchor(null);
    submit(from, to, el ?? e.currentTarget);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const cell = Number((e.target as HTMLElement).dataset.cell);
    if (!Number.isInteger(cell)) return;
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const next = nearestInDirection(points, cell, e.key);
      setFocus(next);
      cellRefs.current[next]?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(cell, e.target as Element);
    } else if (e.key === 'Escape') {
      setAnchor(null);
    }
  };

  // what's being marked right now: a drag, or from the picked letter to the focused one
  const live = drag
    ? drag
    : anchor !== null && focus !== anchor && lineBetween(size, anchor, focus)
      ? { from: anchor, to: focus }
      : null;

  return (
    <div className="flex w-full flex-col items-center gap-6 lg:flex-row lg:items-start lg:justify-center lg:gap-12">
      <div className="relative aspect-square w-[min(calc(100vw_-_48px),calc(100dvh_-_420px),480px)] min-w-[288px] shrink-0">
        <svg
          viewBox={`0 0 ${units} ${units}`}
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
          focusable="false"
        >
          <rect
            x={2}
            y={2}
            width={units - 4}
            height={units - 4}
            rx={24}
            fill="none"
            className="stroke-faint"
            strokeWidth={3}
          />
          <g fill="none" strokeLinecap="round">
            {swipes.map((s) => (
              <motion.path
                key={s.word}
                d={s.d}
                stroke="var(--accent)"
                strokeOpacity={0.28}
                strokeWidth={SWIPE}
                {...drawIn(reduce, flick(SWIPE_TIME))}
              />
            ))}
            {live && live.from !== live.to ? (
              <path
                d={capsule(live.from, live.to)}
                className="stroke-ink"
                strokeOpacity={0.1}
                strokeWidth={SWIPE}
              />
            ) : null}
          </g>
          {freshSwipe ? (
            <SwipeGlint key={`find:${fresh.n}`} swipe={freshSwipe} units={units} delay={GLINT_AT} />
          ) : null}
          {allFound
            ? swipes.map((s, i) => (
                <SwipeGlint
                  key={`all:${s.word}`}
                  swipe={s}
                  units={units}
                  delay={SOLVED_AT + i * SOLVED_GAP}
                />
              ))
            : null}
          {/* the first letter picked: a ring pressed on round it */}
          <AnimatePresence>
            {anchor !== null ? (
              <motion.circle
                key={anchor}
                cx={center(anchor)[0]}
                cy={center(anchor)[1]}
                r={CELL * 0.38}
                fill="none"
                stroke="var(--accent)"
                strokeWidth={5}
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ ...slap, opacity: { duration: 0.1 } }}
              />
            ) : null}
          </AnimatePresence>
          {/* a hint's ring breathes softly, so the eye finds it */}
          {hintCell !== null && !inFound.has(hintCell) ? (
            <motion.g
              key={hintCell}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 0.6, scale: 1 }}
              transition={{ ...slap, opacity: { duration: 0.24 } }}
            >
              <motion.circle
                cx={center(hintCell)[0]}
                cy={center(hintCell)[1]}
                r={CELL * 0.4}
                fill="none"
                className="stroke-ink"
                strokeWidth={4}
                strokeDasharray="10 8"
                animate={{ scale: [1, 1.08, 1] }}
                transition={breathe}
              />
            </motion.g>
          ) : null}
        </svg>

        <div
          role="grid"
          aria-label={copy.play.board}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            dragging.current = false;
            setDrag(null);
          }}
          className="absolute inset-0 grid touch-none select-none"
          style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}
        >
          {grid.map((letter, i) => {
            // a letter of the word just found hops, in a wave along the word
            const at = hops.get(i);
            return (
              <button
                key={i}
                ref={(el) => {
                  cellRefs.current[i] = el;
                }}
                type="button"
                role="gridcell"
                data-cell={i}
                tabIndex={i === focus ? 0 : -1}
                aria-label={copy.wordsearch.cell(
                  Math.floor(i / size),
                  i % size,
                  letter,
                  anchor === i,
                  hintCell === i,
                )}
                aria-pressed={anchor === i}
                aria-disabled={!editable}
                onFocus={() => setFocus(i)}
                onClick={(e) => {
                  // keyboard and screen readers; a mouse is handled on pointer up
                  if (e.detail === 0) pick(i, e.currentTarget);
                }}
                className={cx(
                  'grid place-items-center rounded-md font-mono uppercase outline-offset-[-3px]',
                  size >= 12 ? 'text-[14px] sm:text-[16px]' : 'text-[16px] sm:text-[19px]',
                  inFound.has(i) ? 'text-ink' : 'text-ink/80',
                  editable ? 'cursor-pointer' : 'cursor-default',
                )}
              >
                <motion.span
                  key={at === undefined ? 'still' : `hop:${fresh.n}`}
                  className="pointer-events-none block"
                  animate={at === undefined ? undefined : HOP}
                  transition={at === undefined ? undefined : hopTiming(at, HOP_AT)}
                >
                  {letter}
                </motion.span>
              </button>
            );
          })}
        </div>
      </div>

      <ul
        aria-label={copy.wordsearch.list}
        className="grid grid-cols-2 gap-x-8 gap-y-2 font-mono text-[14px] sm:grid-cols-3 lg:w-[220px] lg:grid-cols-1 lg:pt-2"
      >
        {words.map((w) => {
          const done = doneWords.has(w);
          return (
            <li
              key={w}
              aria-label={copy.wordsearch.word(w, done)}
              className={cx('transition-colors duration-300', done ? 'text-muted' : 'text-ink')}
            >
              {/* found, it pops once and a pencil strikes it off */}
              <motion.span
                className="relative inline-block"
                initial={false}
                animate={{ scale: done ? [1.22, 1] : 1 }}
                transition={slap}
              >
                {w}
                {done ? <Strike word={w} /> : null}
              </motion.span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * a pale streak that crosses a swipe once, from its first letter to its last, cut to
 * the swipe's own shape: the glint on the rock paper scissors winner, on a highlighter.
 * with reduced motion it isn't there at all.
 */
function SwipeGlint({ swipe, units, delay }: { swipe: Swipe; units: number; delay: number }) {
  const reduce = useReducedMotion();
  const cut = useSvgId('ws-glint-cut');
  const fade = useSvgId('ws-glint-fade');
  if (reduce) return null;
  const { d, from, to } = swipe;
  const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const angle = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
  // far enough past each end that the streak starts and leaves off the swipe
  const run = SWIPE / 2 + 60;
  return (
    <g pointerEvents="none">
      <defs>
        {/* white here only says where the streak may show */}
        <mask
          id={cut}
          maskUnits="userSpaceOnUse"
          x={-CELL}
          y={-CELL}
          width={units + CELL * 2}
          height={units + CELL * 2}
        >
          <path d={d} fill="none" stroke="#fff" strokeWidth={SWIPE} strokeLinecap="round" />
        </mask>
        <linearGradient id={fade} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="var(--sticker-edge)" stopOpacity={0} />
          <stop offset="0.5" stopColor="var(--sticker-edge)" stopOpacity={0.75} />
          <stop offset="1" stopColor="var(--sticker-edge)" stopOpacity={0} />
        </linearGradient>
      </defs>
      <g mask={`url(#${cut})`}>
        <g transform={`translate(${from[0]} ${from[1]}) rotate(${angle})`}>
          <motion.g
            initial={{ x: -run }}
            animate={{ x: span + run }}
            transition={{ duration: 0.75, delay, ease: [0.22, 1, 0.36, 1] }}
          >
            <rect
              x={-24}
              y={-SWIPE}
              width={48}
              height={SWIPE * 2}
              fill={`url(#${fade})`}
              transform="skewX(-22)"
            />
          </motion.g>
        </g>
      </g>
    </g>
  );
}

/** a quick pencil stroke through a word on the list, drawn as it's found */
function Strike({ word }: { word: string }) {
  const reduce = useReducedMotion();
  // the box is about as wide as the word in mono, so the stroke keeps its weight
  const width = word.length * 8.4;
  const d = useMemo(
    () =>
      penLine(seeded(seedOf(`ws:strike:${word}`)), [-2, 7], [word.length * 8.4 + 2, 6.2], {
        shake: 0.9,
        bow: 2.4,
        reach: 2,
      }),
    [word],
  );
  return (
    <svg
      viewBox={`0 0 ${width} 12`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute inset-x-0 top-1/2 h-3 w-full -translate-y-1/2 overflow-visible stroke-accent"
    >
      <motion.path
        d={d}
        fill="none"
        strokeWidth={1.8}
        strokeLinecap="round"
        {...drawIn(reduce, flick(0.32, 0.1))}
      />
    </svg>
  );
}
