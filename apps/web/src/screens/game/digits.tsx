import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'motion/react';
import { cx } from '../../lib/cx';
import { drawIn, flick, HOP, hopTiming, slap } from '../../lib/motion';
import { penLine, seeded, seedOf } from '../../lib/pencil';
import { play } from '../../lib/sound';

/**
 * what sudoku and futoshiki share to feel alive: a digit stamped into its cell, a row
 * (or a column, or a box) that lights up and hops along once it is finished, the whole
 * grid hopping corner to corner once it is solved, and a number pad that lifts and
 * presses. the digits themselves stay crisp and still: only a change moves.
 */

/** a run of cells lighting up, each at its own moment, in seconds */
export type Wave = { n: number; all: boolean; at: ReadonlyMap<number, number> };

/** a wave starts once the digit that set it off has landed */
const AFTER = 0.14;

/**
 * finished units, from one change to the next. when the latest change finishes a unit,
 * its cells get a delay along it, and a chime plays. when it finishes the whole grid,
 * every cell gets one, corner to corner, and the screen's win cue is left to play alone.
 * nothing waves on the first look at a grid, or when a new puzzle comes in.
 */
export function useWaves(
  grid: readonly number[],
  puzzle: string,
  units: ReadonlyArray<readonly number[]>,
  finished: (unit: readonly number[]) => boolean,
  width: number,
): Wave | null {
  const key = `${puzzle}|${grid.join(',')}`;
  const doneNow = () => new Set(units.flatMap((u, i) => (finished(u) ? [i] : [])));
  const [track, setTrack] = useState(() => ({
    key,
    puzzle,
    done: doneNow(),
    wave: null as Wave | null,
  }));

  if (track.key !== key) {
    const done = doneNow();
    let wave = track.puzzle === puzzle ? track.wave : null;
    const n = (track.wave?.n ?? 0) + 1;
    if (track.puzzle === puzzle) {
      const fresh = [...done].filter((i) => !track.done.has(i));
      if (done.size === units.length && track.done.size < units.length) {
        const at = new Map(
          grid.map((_, c) => [c, ((c % width) + Math.floor(c / width)) * 0.035] as const),
        );
        wave = { n, all: true, at };
      } else if (fresh.length > 0) {
        const at = new Map<number, number>();
        for (const i of fresh) {
          units[i]!.forEach((c, j) => {
            const d = j * 0.05;
            if (!at.has(c) || at.get(c)! > d) at.set(c, d);
          });
        }
        wave = { n, all: false, at };
      }
    }
    setTrack({ key, puzzle, done, wave });
  }

  const wave = track.wave;
  useEffect(() => {
    if (wave && !wave.all) play('chime');
  }, [wave]);
  return wave;
}

const REST = { y: 0, scale: 1 };

/**
 * a cell's digit: stamped in when it is set (from a little bigger and higher, with a
 * small overshoot), shrinking away when it is rubbed out, and hopping when a wave runs
 * through its cell. `arrive` is for the digits a puzzle starts with: they pop on in a
 * quick wave when the grid goes up. `children` is the digit as it should look.
 */
export function CellDigit({
  digit,
  cell,
  wave,
  arrive,
  children,
}: {
  digit: number;
  cell: number;
  wave: Wave | null;
  arrive?: number;
  children: ReactNode;
}) {
  const delay = wave?.at.get(cell);
  const label = delay === undefined ? 'rest' : `hop${wave!.n}`;
  const variants: Variants = {
    rest: REST,
    [label]: delay === undefined ? REST : { ...HOP, transition: hopTiming(0, AFTER + delay) },
  };
  const face = (
    <AnimatePresence initial={false}>
      {digit ? (
        <motion.span
          key={digit}
          className="absolute inset-0 grid place-items-center"
          initial={{ opacity: 0, scale: 1.55, y: -5 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.5, transition: { duration: 0.14 } }}
          transition={{ ...slap, opacity: { duration: 0.08 } }}
        >
          {children}
        </motion.span>
      ) : null}
    </AnimatePresence>
  );
  return (
    <motion.span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      variants={variants}
      initial={false}
      animate={label}
    >
      {arrive !== undefined && digit ? (
        <motion.span
          className="absolute inset-0"
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ ...slap, delay: arrive, opacity: { duration: 0.1, delay: arrive } }}
        >
          {face}
        </motion.span>
      ) : (
        face
      )}
    </motion.span>
  );
}

/** the soft light that runs along a finished unit, one cell at a time */
export function CellFlash({
  cell,
  wave,
  className,
}: {
  cell: number;
  wave: Wave | null;
  className?: string;
}) {
  const delay = wave?.at.get(cell);
  if (delay === undefined) return null;
  return (
    <motion.span
      key={`flash-${wave!.n}`}
      aria-hidden="true"
      className={cx('pointer-events-none absolute inset-0 bg-accent', className)}
      initial={{ opacity: 0 }}
      animate={{ opacity: [0, wave!.all ? 0.2 : 0.28, 0] }}
      transition={{ duration: 0.8, delay: AFTER + delay, times: [0, 0.3, 1] }}
    />
  );
}

/** a pencil line through a digit on the pad that is all placed */
function Struck({ digit }: { digit: number }) {
  const reduce = useReducedMotion();
  const d = useMemo(
    () => penLine(seeded(seedOf(`pad:${digit}`)), [2, 13], [18, 7], { shake: 0.8, bow: 1.4 }),
    [digit],
  );
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute top-1/2 left-1/2 size-5 -translate-x-1/2 -translate-y-1/2 overflow-visible"
    >
      <motion.path
        d={d}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={1.8}
        strokeLinecap="round"
        {...drawIn(reduce, flick(0.3))}
      />
    </svg>
  );
}

/**
 * a digit on the number pad. it lifts a little when reached for and presses when
 * tapped, and pops when it has just been placed. once every one of it is on the grid
 * (with no repeats) a pencil line goes through it, so finished isn't only a paler color.
 */
export function PadDigit({
  digit,
  label,
  done,
  quiet,
  active,
  pop,
  onClick,
}: {
  digit: number;
  label: string;
  /** all of this digit are placed */
  done: boolean;
  /** notes are on, so a tap pencils a note in */
  quiet: boolean;
  /** the picked cell holds this digit */
  active: boolean;
  /** goes up each time this digit is placed from the pad */
  pop: number;
  onClick: (el: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(e) => onClick(e.currentTarget)}
      className={cx(
        'grid size-11 place-items-center rounded-full font-mono text-[16px] tabular-nums select-none',
        'transition-[background-color,color,translate,scale] duration-200 ease-soft hover:bg-paper-soft',
        'motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 motion-safe:active:scale-90',
        done || quiet ? 'text-muted' : 'text-ink',
        active && 'bg-accent/15',
      )}
    >
      <motion.span
        key={pop}
        className="relative inline-block"
        initial={pop > 0 ? { scale: 1.5 } : false}
        animate={{ scale: 1 }}
        transition={slap}
      >
        {digit}
        {done ? <Struck digit={digit} /> : null}
      </motion.span>
    </button>
  );
}

/** a pencilled note: small, and it pops in as it is jotted */
export function Note({ n }: { n: number }) {
  return (
    <motion.span
      className="inline-block"
      initial={{ opacity: 0, scale: 0.3 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ ...slap, opacity: { duration: 0.1 } }}
    >
      {n}
    </motion.span>
  );
}
