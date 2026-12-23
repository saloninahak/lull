import { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { Mark, TicTacToeState } from '@lull/game-logic';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { drawIn, flick, stroke } from '../../lib/motion';
import { penCircle, penCross, penGrid, penStrike, seedOf } from '../../lib/pencil';
import { useRoving } from '../../lib/roving';
import { play } from '../../lib/sound';

/** the board is drawn in a fixed 300-unit space, whatever its size on screen */
const UNITS = 300;
/** stroke widths in board units, about 1.5px and 3.3px on a phone */
const GRID_W = 1.1;
const WIN_W = 3.2;

/** a win, in seconds from the last mark: the line is struck, then the marks in it settle */
const STRIKE_DELAY = 0.45;
const STRIKE_TIME = 0.42;
const SETTLE_AT = STRIKE_DELAY + STRIKE_TIME + 0.05;

const MARK_COLOR: Record<Mark, string> = { x: 'var(--blue)', o: 'var(--graphite)' };

type BoardProps = {
  state: TicTacToeState;
  /** changes on every fresh game, so the grid draws itself again */
  round: number;
  /** in a room, only on your own turn. the hover preview follows it. */
  interactive?: boolean;
  onCell: (cell: number, el: HTMLElement) => void;
};

/**
 * the pencil: a scratch for each mark that appears (whoever drew it), a long
 * one for the line through a win, a soft rub when the board is cleared.
 * the board makes these itself, so a room hears the other player draw too.
 */
function useBoardSounds(board: ReadonlyArray<Mark | null>, struck: boolean) {
  const before = useRef(board);
  useEffect(() => {
    const prev = before.current;
    before.current = board;
    if (prev === board) return;
    let placed: Mark | null = null;
    let cleared = false;
    for (let i = 0; i < board.length; i++) {
      const now = board[i] ?? null;
      if (now && !prev[i]) placed = now;
      if (!now && prev[i]) cleared = true;
    }
    if (placed) play(placed === 'x' ? 'cross' : 'ring');
    else if (cleared) play('erase');
  }, [board]);

  useEffect(() => {
    if (!struck) return;
    const id = window.setTimeout(() => play('strike'), STRIKE_DELAY * 1000);
    return () => window.clearTimeout(id);
  }, [struck]);
}

/**
 * a hash drawn in pencil, with marks drawn by hand (readme 7.1). the lines run a little
 * short or long and the marks lean and loop like they were drawn without looking, but
 * the same game always draws the same way, on every screen.
 */
export function TicTacToeBoard({ state, round, interactive = true, onCell }: BoardProps) {
  const n = state.size;
  const cell = UNITS / n;
  const over = state.winner !== null || state.draw || !interactive;
  const reduce = useReducedMotion();

  const points = useMemo(
    () => Array.from({ length: n * n }, (_, i) => [i % n, Math.floor(i / n)] as const),
    [n],
  );
  const { onKeyDown, itemProps } = useRoving(points);

  const grid = useMemo(() => penGrid(n, UNITS, seedOf(`grid:${round}:${n}`)), [n, round]);
  const gridGap = Math.min(0.14, 0.7 / grid.length);

  const winPath = useMemo(() => {
    const line = state.winLine;
    if (!line || line.length < 2) return null;
    const center = (i: number) => [((i % n) + 0.5) * cell, (Math.floor(i / n) + 0.5) * cell];
    const [x1, y1] = center(line[0]!) as [number, number];
    const [x2, y2] = center(line[line.length - 1]!) as [number, number];
    // start a little before the first mark and run a little past the last
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ext = (cell * 0.3) / len;
    return penStrike(
      seedOf(`strike:${round}:${line.join('-')}`),
      [x1 - (x2 - x1) * ext, y1 - (y2 - y1) * ext],
      [x2 + (x2 - x1) * ext, y2 + (y2 - y1) * ext],
    );
  }, [state.winLine, n, cell, round]);

  useBoardSounds(state.board, winPath !== null && state.winner !== null);

  return (
    <div className="relative aspect-square w-[min(calc(100vw_-_48px),calc(100dvh_-_440px),420px)] min-w-[264px]">
      <svg
        viewBox={`0 0 ${UNITS} ${UNITS}`}
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
        focusable="false"
      >
        <g key={round} fill="none" strokeLinecap="round" className="stroke-faint">
          {grid.map((d, i) => (
            <motion.path
              key={d}
              d={d}
              strokeWidth={GRID_W}
              {...drawIn(reduce, stroke(0.28, i * gridGap))}
            />
          ))}
        </g>
        {winPath && state.winner ? (
          <motion.path
            d={winPath}
            fill="none"
            stroke={MARK_COLOR[state.winner]}
            strokeWidth={WIN_W}
            strokeLinecap="round"
            {...drawIn(reduce, flick(STRIKE_TIME, STRIKE_DELAY))}
          />
        ) : null}
      </svg>

      <div
        role="group"
        aria-label={copy.play.board}
        onKeyDown={onKeyDown}
        className="absolute inset-0 grid"
        style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}
      >
        {state.board.map((mark, i) => {
          const playable = !over && mark === null;
          const order = state.winLine?.indexOf(i) ?? -1;
          const inWin = order >= 0;
          const won = state.winner !== null;
          return (
            <button
              key={i}
              type="button"
              {...itemProps(i)}
              aria-label={copy.tictactoe.cell(Math.floor(i / n), i % n, mark)}
              aria-disabled={!playable}
              onClick={(e) => onCell(i, e.currentTarget)}
              className={cx(
                'group relative rounded-md outline-offset-[-10px] select-none',
                'transition-colors duration-200 ease-soft',
                playable ? 'cursor-pointer hover:bg-ink/[0.03]' : 'cursor-default',
              )}
            >
              <AnimatePresence>
                {mark ? (
                  <MarkGlyph
                    key={mark}
                    mark={mark}
                    size={n}
                    seed={seedOf(`${round}:${i}:${mark}`)}
                    at={i}
                    dim={won && !inWin}
                    settle={won && inWin ? SETTLE_AT + order * 0.09 : null}
                    reduce={reduce}
                  />
                ) : null}
              </AnimatePresence>
              {playable ? (
                <GhostGlyph
                  mark={state.turn}
                  size={n}
                  seed={seedOf(`${round}:${i}:${state.turn}`)}
                />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* marks ----------------------------------------------------------------------- */

const glyphClass = 'pointer-events-none absolute inset-0 size-full';
const markWidth = (size: number) => (size === 3 ? 3.4 : 4.6);

/** the strokes of a mark, in the order a hand makes them */
const pathsOf = (mark: Mark, seed: number): string[] =>
  mark === 'x' ? penCross(seed) : [penCircle(seed)];

function MarkGlyph({
  mark,
  size,
  seed,
  at,
  dim,
  settle,
  reduce,
}: {
  mark: Mark;
  size: number;
  seed: number;
  /** the cell, so a board wiped clean is rubbed out one cell after another */
  at: number;
  dim: boolean;
  /** when this mark is part of a win, how long to wait before it settles */
  settle: number | null;
  reduce: boolean | null;
}) {
  const paths = useMemo(() => pathsOf(mark, seed), [mark, seed]);
  return (
    <motion.svg
      viewBox="0 0 100 100"
      className={glyphClass}
      aria-hidden="true"
      focusable="false"
      initial={{ opacity: 1, scale: 1 }}
      // after a win the marks outside the line step back, and the ones in it settle in turn
      animate={{ opacity: dim ? 0.28 : 1, scale: settle === null || reduce ? 1 : [1, 1.12, 1] }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0.16 } }
          : { opacity: 0, scale: 0.94, transition: { duration: 0.26, delay: at * 0.02 } }
      }
      transition={{
        opacity: { duration: 0.3, delay: dim ? STRIKE_DELAY + STRIKE_TIME : 0 },
        scale: { duration: 0.55, delay: settle ?? 0, times: [0, 0.4, 1], ease: 'easeOut' },
      }}
    >
      {paths.map((d, i) => (
        <motion.path
          key={d}
          d={d}
          fill="none"
          stroke={MARK_COLOR[mark]}
          strokeWidth={markWidth(size)}
          strokeLinecap="round"
          {...drawIn(reduce, stroke(mark === 'x' ? 0.15 : 0.3, i * 0.11))}
        />
      ))}
    </motion.svg>
  );
}

/**
 * a faint preview of the next mark, on hover or keyboard focus, drawn exactly as
 * it will be, so the pencil goes over its own outline. pressing darkens it.
 */
function GhostGlyph({ mark, size, seed }: { mark: Mark; size: number; seed: number }) {
  const paths = useMemo(() => pathsOf(mark, seed), [mark, seed]);
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      className={cx(
        glyphClass,
        'opacity-0 transition-[opacity,scale] duration-200 ease-soft',
        'group-hover:opacity-20 group-focus-visible:opacity-25',
        'group-active:opacity-50 motion-safe:group-active:scale-[0.94]',
      )}
    >
      {paths.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke={MARK_COLOR[mark]}
          strokeWidth={markWidth(size)}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
