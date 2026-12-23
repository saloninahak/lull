import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'motion/react';
import {
  C4_COLS,
  C4_ROWS,
  landingRow,
  type Connect4State,
  type PlayerColor,
} from '@lull/game-logic';
import { Disc, PieceGlint, StickerShadow, useSvgId } from '../../components/pieces';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { drawIn, flick, HOP, hopTiming, stroke } from '../../lib/motion';
import { penRing, penStrike, seeded, seedOf } from '../../lib/pencil';
import { useRoving } from '../../lib/roving';
import { play } from '../../lib/sound';

/** the frame is drawn in fixed units: 100 per cell */
const CELL = 100;
const W = C4_COLS * CELL;
const H = C4_ROWS * CELL;
/** a hole in pencil, and the sticker that covers it */
const HOLE = 37;
const DISC = 41;
/** about how many units make a css pixel, at the board's usual size */
const UNIT = W / 400;

const COLUMNS = Array.from({ length: C4_COLS }, (_, c) => [c, 0] as const);

const center = (cell: number) =>
  [(cell % C4_COLS) * CELL + CELL / 2, Math.floor(cell / C4_COLS) * CELL + CELL / 2] as const;

/** the holes, drawn by hand: the same frame on every screen */
const HOLES = Array.from({ length: C4_COLS * C4_ROWS }, (_, i) => {
  const [x, y] = center(i);
  return penRing(seeded(seedOf(`c4:hole:${i}`)), x, y, HOLE);
});

/**
 * a drop, in seconds: the disc falls (longer to the bottom row), lands, bounces a
 * little and settles. `land` is when it first touches down, as a share of the whole.
 */
function drop(row: number) {
  const fall = 0.22 + row * 0.05;
  const total = fall + 0.2;
  return { total, land: fall / total, up: (fall + 0.09) / total };
}

type BoardProps = {
  state: Connect4State;
  /** the two players' colors, in seat order */
  colors: readonly [PlayerColor, PlayerColor];
  /** your seat, when it's your turn, so a hover shows where your disc would land */
  ghost: 0 | 1 | null;
  onColumn: (col: number, el: HTMLElement) => void;
};

/**
 * a tick when a disc lands, whoever dropped it, so a room hears the other player too.
 * a long pencil stroke when four in a row are struck through.
 */
function useBoardSounds(count: number, last: number | null, won: boolean) {
  const before = useRef(count);
  useEffect(() => {
    const prev = before.current;
    before.current = count;
    if (count <= prev || last === null) return;
    const { total, land } = drop(Math.floor(last / C4_COLS));
    const id = window.setTimeout(() => play('tick'), total * land * 1000);
    return () => window.clearTimeout(id);
  }, [count, last]);

  useEffect(() => {
    if (!won) return;
    const id = window.setTimeout(() => play('strike'), STRIKE_AT * 1000);
    return () => window.clearTimeout(id);
  }, [won]);
}

/** a win, in seconds from the last drop: the line is struck, then the four hop in turn */
const STRIKE_AT = 0.55;
const HOP_AT = STRIKE_AT + 0.4;

/**
 * a frame of holes drawn in pencil. a disc is a sticker: it falls in from the top
 * of its column, lands with a bounce and a little squash, and ticks. four in a row
 * are struck through in pencil, then hop one after another and catch the light, and
 * the rest step back. when the board is cleared the discs fall out of the bottom.
 */
export function Connect4Board({ state, colors, ghost, onColumn }: BoardProps) {
  const reduce = useReducedMotion();
  const shadow = useSvgId('c4-shadow');
  const frame = useSvgId('c4-frame');
  const { onKeyDown, itemProps } = useRoving(COLUMNS);
  const over = state.winner !== null || state.draw;
  const count = state.board.filter((s) => s !== null).length;
  const inLine = useMemo(() => state.winLine ?? [], [state.winLine]);
  // an emptied board drops everything out the bottom. a disc taken back lifts out the top.
  const leaving = count === 0 ? 'fall' : 'lift';

  // the disc just dropped, if one was. the discs already there when the board went up
  // (joining a room mid-game) and the ones a take back uncovers just sit.
  const [drops, setDrops] = useState<{ count: number; cell: number | null }>({
    count,
    cell: null,
  });
  if (drops.count !== count) setDrops({ count, cell: count > drops.count ? state.last : null });

  const winPath = useMemo(() => {
    if (inLine.length < 2) return null;
    const [x1, y1] = center(inLine[0]!);
    const [x2, y2] = center(inLine[inLine.length - 1]!);
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ext = (CELL * 0.34) / len;
    return penStrike(
      seedOf(`c4:strike:${inLine.join('-')}`),
      [x1 - (x2 - x1) * ext, y1 - (y2 - y1) * ext],
      [x2 + (x2 - x1) * ext, y2 + (y2 - y1) * ext],
    );
  }, [inLine]);

  useBoardSounds(count, state.last, winPath !== null && state.winner !== null);

  return (
    <div
      className="relative w-[min(calc(100vw_-_48px),calc((100dvh_-_400px)*7/6),480px)] min-w-[280px]"
      style={{ aspectRatio: `${C4_COLS} / ${C4_ROWS}` }}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
        focusable="false"
      >
        <StickerShadow id={shadow} unit={UNIT} />
        <defs>
          {/* discs come in through the top of the frame and leave through the bottom */}
          <clipPath id={frame}>
            <rect x={-CELL} y={-CELL * 0.08} width={W + CELL * 2} height={H + CELL * 0.2} />
          </clipPath>
        </defs>

        {/* the holes, drawing themselves one after another */}
        <g className="fill-none stroke-faint" strokeWidth={2.2} strokeLinecap="round">
          {HOLES.map((d, i) => (
            <motion.path
              key={i}
              d={d}
              {...drawIn(reduce, stroke(0.3, ((i % C4_COLS) + Math.floor(i / C4_COLS)) * 0.025))}
            />
          ))}
        </g>

        {/* discs */}
        <g clipPath={`url(#${frame})`}>
          <AnimatePresence custom={leaving}>
            {state.board.map((seat, i) => {
              if (seat === null) return null;
              const [x, y] = center(i);
              const row = Math.floor(i / C4_COLS);
              const order = inLine.indexOf(i);
              const won = state.winner !== null && order >= 0;
              const dim = state.winner !== null && order < 0;
              return (
                <DiscAt
                  key={i}
                  x={x}
                  y={y}
                  row={row}
                  fresh={i === drops.cell}
                  color={`var(--${colors[seat]})`}
                  hollow={seat === 1}
                  shadow={shadow}
                  dim={dim}
                  hopAt={won ? HOP_AT + order * 0.07 : null}
                />
              );
            })}
          </AnimatePresence>
        </g>

        {winPath ? (
          <motion.path
            d={winPath}
            fill="none"
            stroke="var(--text)"
            strokeOpacity={0.75}
            strokeWidth={6}
            strokeLinecap="round"
            {...drawIn(reduce, flick(0.4, STRIKE_AT))}
          />
        ) : null}
      </svg>

      <div
        role="group"
        aria-label={copy.play.board}
        onKeyDown={onKeyDown}
        className="absolute inset-0 grid"
        style={{ gridTemplateColumns: `repeat(${C4_COLS}, 1fr)` }}
      >
        {COLUMNS.map(([col]) => {
          const row = landingRow(state.board, col);
          const full = row < 0;
          const playable = !over && !full && ghost !== null;
          return (
            <button
              key={col}
              type="button"
              {...itemProps(col)}
              aria-label={copy.connect4.column(col, full)}
              aria-disabled={!playable}
              onClick={(e) => onColumn(col, e.currentTarget)}
              className={cx(
                'group relative rounded-md outline-offset-[-4px] select-none',
                playable ? 'cursor-pointer' : 'cursor-default',
              )}
            >
              {playable ? (
                <>
                  {/* the column lights up faintly, from the top down to where the disc would land */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-[12%] top-0 rounded-b-pill bg-ink opacity-0 transition-opacity duration-200 ease-soft group-hover:opacity-[0.03] group-focus-visible:opacity-[0.04]"
                    style={{ height: `${((row + 1) / C4_ROWS) * 100}%` }}
                  />
                  {/* your disc, held where it would land: it bobs while you decide, and dips when pressed */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 flex items-center justify-center opacity-0 transition-opacity duration-200 ease-soft group-hover:opacity-35 group-focus-visible:opacity-40 group-active:opacity-60"
                    style={{ top: `${(row / C4_ROWS) * 100}%`, height: `${100 / C4_ROWS}%` }}
                  >
                    <span
                      className="block aspect-square w-[74%] rounded-full motion-safe:group-hover:animate-[bob_1.9s_ease-in-out_infinite] motion-safe:group-active:scale-90"
                      style={{
                        backgroundColor: `var(--${colors[ghost]})`,
                        boxShadow: '0 0 0 3px var(--sticker-edge), 0 0 0 4px var(--sticker-rim)',
                      }}
                    />
                  </span>
                </>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type DiscAtProps = {
  x: number;
  y: number;
  row: number;
  /** just dropped: it falls in from above */
  fresh: boolean;
  color: string;
  hollow: boolean;
  shadow: string;
  /** steps back once someone else's four are struck */
  dim: boolean;
  /** in the winning four: when to hop */
  hopAt: number | null;
};

/** one disc in its hole: falling in, settling, hopping in a win, and leaving */
function DiscAt({ x, y, row, fresh, color, hollow, shadow, dim, hopAt }: DiscAtProps) {
  const { total, land, up } = drop(row);
  // how far above its hole the disc starts: just over the top of the frame
  const from = -(row + 1) * CELL;
  const bounce = 9 + row * 1.6;
  // decided once, as the disc is put down, so nothing later can make it fall again
  const [fall] = useState(() =>
    fresh
      ? {
          y: { y: [from, 0, -bounce, 0] },
          squash: { scaleY: [1, 1, 0.84, 1.04, 1], scaleX: [1, 1, 1.1, 0.98, 1] },
        }
      : null,
  );

  // each disc leaves in its own way: out the bottom, the low ones first, or back up the top
  const leave: Variants = {
    gone: (how: 'fall' | 'lift') =>
      how === 'fall'
        ? {
            y: H - row * CELL + CELL,
            opacity: 0,
            transition: {
              y: { duration: 0.42, ease: [0.5, 0, 0.9, 0.5], delay: (C4_ROWS - 1 - row) * 0.035 },
              opacity: { duration: 0.1, delay: 0.32 + (C4_ROWS - 1 - row) * 0.035 },
            },
          }
        : { y: from, opacity: 0, transition: { duration: 0.28, ease: 'easeIn' } },
  };

  return (
    <g transform={`translate(${x} ${y})`}>
      <motion.g
        variants={leave}
        exit="gone"
        initial={false}
        animate={{ opacity: dim ? 0.3 : 1 }}
        transition={{ duration: 0.3, delay: dim ? 0.4 : 0 }}
      >
        {/* the fall: in through the top, a touch down, a small bounce, still */}
        <motion.g
          initial={fall ? { y: from, opacity: 0 } : false}
          animate={fall ? { ...fall.y, opacity: 1 } : { y: 0, opacity: 1 }}
          transition={{
            y: { duration: total, times: [0, land, up, 1], ease: ['easeIn', 'easeOut', 'easeIn'] },
            opacity: { duration: 0.12 },
          }}
        >
          {/* the squash on landing, from the bottom of the disc */}
          <motion.g
            style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}
            initial={false}
            animate={fall ? fall.squash : { scaleY: 1, scaleX: 1 }}
            transition={{
              duration: total,
              times: [0, land, land + 0.06, up + 0.06, 1],
              ease: 'easeOut',
            }}
          >
            <motion.g
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              animate={hopAt !== null ? HOP : { y: 0, scale: 1 }}
              transition={hopAt !== null ? hopTiming(0, hopAt) : { duration: 0.2 }}
            >
              <Disc r={DISC} color={color} hollow={hollow} shadow={shadow} />
              {hopAt !== null ? (
                <PieceGlint clip={<circle r={DISC} />} size={DISC} delay={hopAt + 0.12} />
              ) : null}
            </motion.g>
          </motion.g>
        </motion.g>
      </motion.g>
    </g>
  );
}
