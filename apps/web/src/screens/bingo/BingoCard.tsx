import { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { GOAL, LETTERS, LINES } from '@lull/game-logic';
import { PieceGlint } from '../../components/pieces';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { drawIn, flick, HOP, hopTiming, slap, stroke } from '../../lib/motion';
import { penBlob, penGrid, penLine, penStrike, seeded, seedOf } from '../../lib/pencil';
import { useRoving } from '../../lib/roving';
import { play } from '../../lib/sound';

/** the card is drawn in a fixed 300-unit space, 60 per cell */
const UNITS = 300;
const CELL = UNITS / 5;
/** stroke widths in card units: the grid is about 1.2px on a phone, a struck line about 2.8px */
const GRID_W = 1.1;
const STRIKE_W = 2.6;

/**
 * a call, in seconds from when it lands: the number is daubed, then a line it finishes
 * is struck through, its five numbers hop one after another and catch the light, and
 * the next letter of b-i-n-g-o is crossed off.
 */
const STRIKE_AT = 0.28;
const STRIKE_TIME = 0.4;
const HOP_AT = STRIKE_AT + 0.3;
const LETTER_AT = HOP_AT + 0.34;

const POINTS = Array.from({ length: 25 }, (_, i) => [i % 5, Math.floor(i / 5)] as const);

/** a blot's radius in its own 100-unit box */
const BLOT_R = 34;

/** each number's blot, pressed on at its own slant: the same on every card and every screen */
const BLOTS = Array.from({ length: 26 }, (_, n) => ({
  d: penBlob(seedOf(`bingo:blot:${n}`), 0, 0, BLOT_R),
  tilt: (seeded(seedOf(`bingo:slant:${n}`))() * 2 - 1) * 24,
}));

/** the stroke through each letter of b-i-n-g-o, in the letter's 24 by 28 box */
const LETTER_STRIKES = LETTERS.map((l) =>
  penLine(seeded(seedOf(`bingo:letter:${l}`)), [2, 16.5], [22, 12.5], {
    shake: 0.7,
    bow: 1.2,
    reach: 1.5,
  }),
);

const REST = { y: 0, scale: 1 };
/** a letter crossed off pops, once */
const POP = { scale: [1, 1.45, 1] };

/** a line through the middle of five cells, in pencil, reaching a little past each end */
function strikePath(line: number, round: number): string {
  const cells = LINES[line]!;
  const center = (i: number) => [((i % 5) + 0.5) * CELL, (Math.floor(i / 5) + 0.5) * CELL];
  const [x1, y1] = center(cells[0]!) as [number, number];
  const [x2, y2] = center(cells[4]!) as [number, number];
  const ext = 0.3 / 4;
  return penStrike(
    seedOf(`bingo:strike:${round}:${line}`),
    [x1 - (x2 - x1) * ext, y1 - (y2 - y1) * ext],
    [x2 + (x2 - x1) * ext, y2 + (y2 - y1) * ext],
  );
}

/**
 * the card's own sounds, so everyone hears each call land on their card, whoever made
 * it: a dauber pressed on for the number, and a long pencil stroke when it finishes a line.
 */
function useCardSounds(count: number, lined: boolean) {
  const before = useRef(count);
  useEffect(() => {
    const prev = before.current;
    before.current = count;
    if (count <= prev) return;
    play('stamp');
    if (!lined) return;
    const id = window.setTimeout(() => play('strike'), STRIKE_AT * 1000);
    return () => window.clearTimeout(id);
  }, [count, lined]);
}

/** the size every bingo surface shares, so the cover sits exactly over the card */
export const CARD_SIZE = 'w-[min(calc(100vw_-_48px),calc(100dvh_-_540px),400px)] min-w-[264px]';

type BingoCardProps = {
  card: readonly number[];
  called: readonly number[];
  /** completed lines, in the order they were made */
  lines: readonly number[];
  /** lines the last call completed, which are struck through now */
  newLines: readonly number[];
  /** the number just called, whose blot is pressed on */
  lastNumber: number | null;
  /** the game's round, so each new card is drawn by a slightly different hand */
  round: number;
  interactive: boolean;
  onNumber: (n: number, el: HTMLElement) => void;
};

/**
 * a notebook card: b-i-n-g-o across the top, 1 to 25 in a grid drawn in pencil as the
 * card goes up. a called number gets a green dauber blot pressed on, a full line is
 * struck through in pencil and its numbers hop and catch the light, and each line
 * crosses off the next letter.
 */
export function BingoCard({
  card,
  called,
  lines,
  newLines,
  lastNumber,
  round,
  interactive,
  onNumber,
}: BingoCardProps) {
  const reduce = useReducedMotion();
  const crossed = useMemo(() => new Set(called), [called]);
  const { onKeyDown, itemProps } = useRoving(POINTS);
  const letters = Math.min(lines.length, GOAL);
  const freshFrom = letters - Math.min(newLines.length, letters);

  const grid = useMemo(() => penGrid(5, UNITS, seedOf(`bingo:grid:${round}`)), [round]);
  const gridGap = Math.min(0.14, 0.7 / grid.length);

  // each cell of a line just made, by where it sits along the line, so the hop runs down it
  const hops = useMemo(() => {
    const at = new Map<number, number>();
    for (const l of newLines) {
      LINES[l]!.forEach((cell, k) => {
        if (!at.has(cell)) at.set(cell, k);
      });
    }
    return at;
  }, [newLines]);

  useCardSounds(called.length, newLines.length > 0);

  return (
    <div className="flex flex-col items-center">
      {/* the letters, crossed off one per line */}
      <div
        className={cx('grid grid-cols-5', CARD_SIZE)}
        aria-label={copy.bingo.letters(letters)}
        role="img"
      >
        {LETTERS.map((letter, i) => {
          const done = i < letters;
          const fresh = done && i >= freshFrom;
          return (
            <span
              key={letter}
              aria-hidden="true"
              className="relative mx-auto mb-2 flex h-7 w-6 items-center justify-center font-mono text-[13px] tracking-[0.04em]"
            >
              <motion.span
                className={cx(
                  'inline-block transition-colors duration-300',
                  done ? 'text-ink' : 'text-muted',
                )}
                initial={false}
                animate={fresh ? POP : REST}
                transition={
                  fresh
                    ? { duration: 0.42, delay: LETTER_AT, times: [0, 0.35, 1], ease: 'easeOut' }
                    : { duration: 0.2 }
                }
              >
                {letter}
              </motion.span>
              {done ? (
                <svg
                  viewBox="0 0 24 28"
                  className="pointer-events-none absolute inset-0 size-full overflow-visible"
                  aria-hidden="true"
                  focusable="false"
                >
                  {fresh ? (
                    <motion.path
                      d={LETTER_STRIKES[i]}
                      fill="none"
                      stroke="var(--green)"
                      strokeWidth={1.6}
                      strokeLinecap="round"
                      {...drawIn(reduce, flick(0.26, LETTER_AT))}
                    />
                  ) : (
                    <path
                      d={LETTER_STRIKES[i]}
                      fill="none"
                      stroke="var(--green)"
                      strokeWidth={1.6}
                      strokeLinecap="round"
                    />
                  )}
                </svg>
              ) : null}
            </span>
          );
        })}
      </div>

      <div className={cx('relative aspect-square', CARD_SIZE)}>
        {/* the grid, drawn in pencil as the card goes up */}
        <svg
          viewBox={`0 0 ${UNITS} ${UNITS}`}
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
          focusable="false"
        >
          <g fill="none" strokeLinecap="round" className="stroke-faint">
            {grid.map((d, i) => (
              <motion.path
                key={d}
                d={d}
                strokeWidth={GRID_W}
                {...drawIn(reduce, stroke(0.28, i * gridGap))}
              />
            ))}
          </g>
        </svg>

        <div
          role="group"
          aria-label={copy.bingo.card}
          onKeyDown={onKeyDown}
          className="absolute inset-0 grid grid-cols-5"
        >
          {card.map((n, i) => {
            const isCrossed = crossed.has(n);
            const hop = hops.get(i) ?? null;
            return (
              <button
                key={n}
                type="button"
                {...itemProps(i)}
                aria-label={copy.bingo.cell(n, isCrossed)}
                aria-disabled={!interactive || isCrossed}
                onClick={(e) => interactive && onNumber(n, e.currentTarget)}
                className={cx(
                  'relative grid place-items-center rounded-md outline-offset-[-8px] select-none',
                  interactive && !isCrossed ? 'cursor-pointer' : 'cursor-default',
                  interactive && !isCrossed && 'transition-colors duration-200 hover:bg-ink/[0.03]',
                )}
              >
                {/* the number and its blot hop together when their line is made */}
                <motion.span
                  className="relative grid size-full place-items-center"
                  animate={hop === null ? REST : HOP}
                  transition={hop === null ? { duration: 0.2 } : hopTiming(hop, HOP_AT)}
                >
                  {isCrossed ? (
                    <Blot
                      n={n}
                      fresh={n === lastNumber}
                      glintAt={hop === null ? null : HOP_AT + hop * 0.07 + 0.12}
                    />
                  ) : null}
                  <span className="relative font-mono text-[17px] tracking-[0.01em] tabular-nums">
                    {n}
                  </span>
                </motion.span>
              </button>
            );
          })}
        </div>

        {/* full lines, struck through in pencil over the blots */}
        <svg
          viewBox={`0 0 ${UNITS} ${UNITS}`}
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
          focusable="false"
        >
          <g
            fill="none"
            strokeLinecap="round"
            stroke="var(--green)"
            strokeWidth={STRIKE_W}
            strokeOpacity={0.7}
          >
            {lines.map((l) =>
              newLines.includes(l) ? (
                <motion.path
                  key={l}
                  d={strikePath(l, round)}
                  {...drawIn(reduce, flick(STRIKE_TIME, STRIKE_AT))}
                />
              ) : (
                <path key={l} d={strikePath(l, round)} />
              ),
            )}
          </g>
        </svg>
      </div>
    </div>
  );
}

type BlotProps = {
  n: number;
  /** just called: pressed on now, from a little above the card */
  fresh: boolean;
  /** when its line is made: when the light crosses it */
  glintAt: number | null;
};

/** the blot a dauber leaves: a lumpy round of green, slapped on at a slant. the number stays on top. */
function Blot({ n, fresh, glintAt }: BlotProps) {
  const blot = BLOTS[n]!;
  return (
    <motion.svg
      viewBox="-50 -50 100 100"
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute top-[6%] left-[6%] size-[88%] overflow-visible"
      initial={fresh ? { opacity: 0, scale: 1.7, rotate: blot.tilt - 30 } : false}
      animate={{ opacity: 1, scale: 1, rotate: blot.tilt }}
      transition={{ ...slap, opacity: { duration: 0.1 } }}
    >
      <path
        d={blot.d}
        fill="var(--green)"
        fillOpacity={0.26}
        stroke="var(--green)"
        strokeOpacity={0.3}
        strokeWidth={2}
      />
      {glintAt !== null ? (
        <PieceGlint clip={<path d={blot.d} />} size={BLOT_R} delay={glintAt} />
      ) : null}
    </motion.svg>
  );
}

/** the number just called: a bingo ball, its number in the serif, that rolls in and comes to rest */
export function CalledNumber({ number, sub }: { number: number; sub: string }) {
  // where it comes to rest, a little turned, the same on every screen
  const tilt = (seeded(seedOf(`bingo:ball:${number}`))() * 2 - 1) * 9;
  return (
    <div className="relative flex h-[76px] w-full flex-col items-center justify-center">
      <p className="sr-only" aria-live="polite">
        {`${number}, ${sub}`}
      </p>
      <span aria-hidden="true" className="relative block size-[54px]">
        <AnimatePresence mode="popLayout" initial={false}>
          {/* a ball rolls: it turns about as far as it travels */}
          <motion.span
            key={number}
            className="tile display absolute inset-0 grid place-items-center rounded-full pb-0.5 text-[30px] text-ink tabular-nums"
            initial={{ opacity: 0, x: -64, rotate: tilt - 136 }}
            animate={{ opacity: 1, x: 0, rotate: tilt }}
            exit={{
              opacity: 0,
              x: 64,
              rotate: tilt + 136,
              transition: { duration: 0.24, ease: 'easeIn' },
            }}
            transition={{ ...slap, opacity: { duration: 0.12 } }}
          >
            <span className="pointer-events-none absolute inset-[5px] rounded-full border border-green/40" />
            <span className="relative">{number}</span>
          </motion.span>
        </AnimatePresence>
      </span>
      <span aria-hidden="true" className="meta mt-1">
        {sub}
      </span>
    </div>
  );
}

/** five tiny letters under a player's dot, the crossed ones in ink */
export function LetterCaption({ lines }: { lines: number }) {
  return (
    <span className="flex gap-[1px]">
      {LETTERS.map((l, i) => (
        <span key={l} className={i < lines ? 'text-ink' : 'text-muted opacity-60'}>
          {l}
        </span>
      ))}
    </span>
  );
}
