import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { WordWheelView } from '@lull/game-logic';
import { GhostIconButton } from '../../components/GhostIconButton';
import { ShuffleIcon } from '../../components/icons';
import { PieceGlint } from '../../components/pieces';
import { PlusOne } from '../../components/PlusOne';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { HOP, hopTiming, reveal, settle, slap, softSettle } from '../../lib/motion';
import { nudge } from '../../lib/nudge';
import { seeded, seedOf } from '../../lib/pencil';
import { nearestInDirection } from '../../lib/roving';
import { play } from '../../lib/sound';

type BoardProps = {
  view: WordWheelView;
  editable: boolean;
  /** a word spelled on the wheel. `el` is where to nudge if it's turned down. */
  onWord: (word: string, el: HTMLElement | null) => void;
};

/** the wheel's box, the ring the letters sit on, and each letter's circle, in px */
const WHEEL = 264;
const RING = 92;
const LETTER = 56;
/** how close a drag has to come to a letter's middle to pick it */
const REACH = LETTER / 2 - 3;
/** grid squares, in svg units */
const CELL = 100;

/** a word landing in the grid: each letter this long after the one before */
const LAND_GAP = 0.07;
/** a full grid, in seconds from the last word: its letters land, then the squares hop in turn */
const HOP_AT = 0.8;
/** HOP, in grid units: a square is 100 of them, so this is about 5px on screen */
const SQUARE_HOP = { y: [0, -14, 0], scale: HOP.scale };
const SQUARE_REST = { y: 0, scale: 1 };

/** where spot k of n sits on the ring, starting at the top */
function spot(k: number, n: number): [number, number] {
  const t = ((-90 + (k * 360) / n) * Math.PI) / 180;
  return [WHEEL / 2 + RING * Math.cos(t), WHEEL / 2 + RING * Math.sin(t)];
}

function mixed(order: readonly number[]): number[] {
  for (;;) {
    const next = order.slice();
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j]!, next[i]!];
    }
    if (order.length < 2 || next.some((v, k) => v !== order[k])) return next;
  }
}

/** how far each letter's sticker sits off the straight. seeded by the wheel, so every screen agrees. */
function tiltsFor(letters: string): number[] {
  const rand = seeded(seedOf(`wheel:${letters}`));
  return [...letters].map(() => (rand() * 2 - 1) * 6);
}

/**
 * a chime when a word drops into the grid, a small bright note when a letter turns up some
 * other way (an extra word, a hint). the board makes them, so a race sounds the same alone.
 */
function useBoardSounds(found: number, extras: number, hints: number) {
  const before = useRef({ found, extras, hints });
  useEffect(() => {
    const prev = before.current;
    before.current = { found, extras, hints };
    if (found > prev.found) play('chime');
    else if (extras > prev.extras || hints > prev.hints) play('pip');
  }, [found, extras, hints]);
}

/**
 * word wheel: the crossword on one side, the wheel on the other. drag across
 * the letters and let go to send the word; a line in the accent follows
 * you. or click letters one by one, or type them, and press enter.
 *
 * the letters are round stickers: they slap onto the wheel when it comes up, lift
 * when picked, and wobble a little on their way round in a shuffle. a word that
 * fits slaps into the grid letter by letter and catches the light.
 */
export function WordWheelBoard({ view, editable, onWord }: BoardProps) {
  const reduce = useReducedMotion();
  const n = view.letters.length;
  const letterKey = view.letters.join('');
  const tilts = useMemo(() => tiltsFor(letterKey), [letterKey]);
  /**
   * which letter sits in each spot, where each sat before the last shuffle, and how
   * many shuffles there have been. the shuffle only changes this.
   */
  const [wheel, setWheel] = useState(() => {
    const start = view.letters.map((_, i) => i);
    return { order: start, before: start, shuffles: 0 };
  });
  const order = wheel.order;
  /** the letters picked so far, in order, as indexes into the wheel */
  const [path, setPath] = useState<number[]>([]);
  const pathRef = useRef<number[]>([]);
  /** a press on the wheel: whether it has moved to another letter yet */
  const press = useRef<{ moved: boolean; onLast: boolean } | null>(null);
  const [pointer, setPointer] = useState<[number, number] | null>(null);
  const [focus, setFocus] = useState(0);
  /** the last word sent, and how many extra words there were before it */
  const [sent, setSent] = useState<{ word: string; extras: number } | null>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  const wordRef = useRef<HTMLDivElement>(null);
  const letterRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const pos = (i: number) => spot(order.indexOf(i), n);
  const word = path.map((i) => view.letters[i]).join('');
  const extras = view.extra?.length ?? 0;

  useBoardSounds(view.found?.length ?? 0, extras, view.hinted.length);

  // each new extra word floats a small +1 off the line under the wheel
  const [bump, setBump] = useState({ extras, n: 0 });
  if (bump.extras !== extras) {
    setBump({ extras, n: extras > bump.extras ? bump.n + 1 : bump.n });
  }

  const update = (p: number[]) => {
    pathRef.current = p;
    setPath(p);
  };

  const send = () => {
    const p = pathRef.current;
    update([]);
    if (p.length === 0) return;
    const w = p.map((i) => view.letters[i]).join('');
    if (w.length < 3) return nudge(wordRef.current);
    setSent({ word: w, extras });
    onWord(w, wordRef.current);
  };

  const local = (e: PointerEvent): [number, number] => {
    const r = wheelRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const letterAt = ([x, y]: [number, number]) => {
    for (let i = 0; i < n; i++) {
      const [px, py] = pos(i);
      if (Math.hypot(px - x, py - y) <= REACH) return i;
    }
    return null;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!editable || e.button !== 0) return;
    const xy = local(e);
    const i = letterAt(xy);
    if (i === null) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    // a word started by clicks carries on from where it is
    const p = pathRef.current;
    let onLast = false;
    if (p.length === 0) update([i]);
    else if (p[p.length - 1] === i) onLast = true;
    else if (!p.includes(i)) update([...p, i]);
    press.current = { moved: false, onLast };
    setPointer(xy);
    setSent(null);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const pr = press.current;
    if (!pr) return;
    const xy = local(e);
    setPointer(xy);
    const i = letterAt(xy);
    const p = pathRef.current;
    if (i === null || i === p[p.length - 1]) return;
    pr.moved = true;
    // back over the letter before takes the last one off, like pulling a line back
    if (p.length >= 2 && p[p.length - 2] === i) update(p.slice(0, -1));
    else if (!p.includes(i)) update([...p, i]);
  };

  const onPointerUp = () => {
    const pr = press.current;
    press.current = null;
    setPointer(null);
    if (!pr) return;
    // a swipe sends the word. a click leaves the letter picked, and a click
    // on the last letter again takes it off.
    if (pr.moved) return send();
    if (pr.onLast) update(pathRef.current.slice(0, -1));
  };

  const onPointerCancel = () => {
    press.current = null;
    setPointer(null);
    update([]);
  };

  /** space or enter on a letter, from the keyboard or a screen reader */
  const tap = (i: number, el: HTMLElement) => {
    if (!editable) return nudge(el);
    const p = pathRef.current;
    setSent(null);
    if (p[p.length - 1] === i) update(p.slice(0, -1));
    else if (!p.includes(i)) update([...p, i]);
    else nudge(el);
  };

  const shuffleLetters = () => {
    update([]);
    setWheel({ order: mixed(order), before: order, shuffles: wheel.shuffles + 1 });
  };

  const onWheelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!e.key.startsWith('Arrow')) return;
    const i = Number((e.target as HTMLElement).dataset.letter);
    if (!Number.isInteger(i)) return;
    e.preventDefault();
    const next = nearestInDirection(
      view.letters.map((_, k) => pos(k)),
      i,
      e.key,
    );
    setFocus(next);
    letterRefs.current[next]?.focus();
  };

  // typing spells too: letters pick the first free one on the wheel,
  // backspace takes one off, enter sends, escape lets go
  const typed = useRef<(e: globalThis.KeyboardEvent) => void>(() => {});
  useEffect(() => {
    typed.current = (e) => {
      if (!editable || press.current || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea') || document.querySelector('dialog[open]')) return;
      const p = pathRef.current;
      const key = e.key.toLowerCase();
      if (e.key.length === 1 && /^[a-z]$/.test(key)) {
        e.preventDefault();
        setSent(null);
        const i = view.letters.findIndex((l, k) => l === key && !p.includes(k));
        if (i < 0) return nudge(wordRef.current);
        update([...p, i]);
      } else if (e.key === 'Backspace' && p.length) {
        e.preventDefault();
        update(p.slice(0, -1));
      } else if (e.key === 'Escape' && p.length) {
        update([]);
      } else if (e.key === 'Enter' && p.length) {
        // enter on some other button is that button's
        if (target?.closest('button, a') && !target.closest('[data-wheel], [data-word]')) return;
        e.preventDefault();
        send();
      }
    };
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => typed.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const justExtra =
    sent !== null && view.extra !== null && extras > sent.extras && view.extra.includes(sent.word);
  const sentLanded = sent !== null && (view.found?.includes(sent.word) ?? false);
  const line = [...path.map(pos), ...(pointer ? [pointer] : [])];

  return (
    <div className="flex w-full flex-col items-center gap-8 lg:flex-row lg:items-center lg:justify-center lg:gap-20">
      <Grid view={view} reduce={reduce} />

      <div className="flex flex-col items-center gap-3">
        <div ref={wordRef} data-word="" className="flex h-12 items-center justify-center">
          {word ? (
            <motion.button
              type="button"
              onClick={send}
              aria-label={copy.wordwheel.send(word)}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ ...slap, opacity: { duration: 0.1 } }}
              className="h-11 rounded-pill border border-hairline bg-surface px-5 font-mono text-[22px] tracking-[0.2em] text-ink uppercase transition-colors duration-200 ease-soft hover:bg-paper-soft"
            >
              {/* each letter pops in as it's picked */}
              {path.map((i, k) => (
                <motion.span
                  key={`${k}:${i}`}
                  className="inline-block"
                  initial={{ opacity: 0, scale: 1.7, y: -5 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ ...slap, opacity: { duration: 0.1 } }}
                >
                  {view.letters[i]}
                </motion.span>
              ))}
            </motion.button>
          ) : sent ? (
            <span
              className={cx(
                'font-mono text-[22px] tracking-[0.2em] uppercase',
                sentLanded ? 'text-ink' : 'text-muted',
              )}
            >
              {sent.word}
            </span>
          ) : (
            <span className="meta">{editable ? copy.wordwheel.start : ''}</span>
          )}
        </div>

        <div
          ref={wheelRef}
          data-wheel=""
          role="group"
          aria-label={copy.wordwheel.wheel}
          onKeyDown={onWheelKey}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          className="relative shrink-0 touch-none select-none"
          style={{ width: WHEEL, height: WHEEL }}
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-hairline bg-surface shadow-calm"
          />
          <svg
            viewBox={`0 0 ${WHEEL} ${WHEEL}`}
            className="pointer-events-none absolute inset-0 size-full"
            aria-hidden="true"
            focusable="false"
          >
            {line.length > 1 ? (
              <polyline
                points={line.map(([x, y]) => `${x},${y}`).join(' ')}
                fill="none"
                stroke="var(--accent)"
                strokeOpacity={0.45}
                strokeWidth={8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
          </svg>
          {view.letters.map((l, i) => {
            const [x, y] = pos(i);
            const picked = path.includes(i);
            const tilt = tilts[i] ?? 0;
            const at = order.indexOf(i);
            const moved = wheel.shuffles > 0 && wheel.before.indexOf(i) !== at;
            // the wobble leans the way the letter travels. its size changes by a hair from
            // one shuffle to the next, so the same wobble twice in a row still plays.
            const ahead = (at - wheel.before.indexOf(i) + n) % n <= n / 2 ? 1 : -1;
            const wobble = ahead * (wheel.shuffles % 2 ? 9 : 8);
            const land = 0.06 + i * 0.06;
            return (
              <motion.button
                key={i}
                ref={(el: HTMLButtonElement | null) => {
                  letterRefs.current[i] = el;
                }}
                type="button"
                data-letter={i}
                tabIndex={i === focus ? 0 : -1}
                aria-label={copy.wordwheel.letter(l, picked)}
                aria-pressed={picked}
                aria-disabled={!editable}
                onFocus={() => setFocus(i)}
                onClick={(e) => {
                  // keyboard and screen readers. a mouse is handled by the wheel.
                  if (e.detail === 0) tap(i, e.currentTarget);
                }}
                initial={false}
                // picked, it lifts toward you. the shuffle carries it round with a little overshoot.
                animate={{ x: x - LETTER / 2, y: y - LETTER / 2, scale: picked ? 1.12 : 1 }}
                transition={{ x: slap, y: slap, scale: picked ? slap : settle }}
                className={cx(
                  'group absolute top-0 left-0 rounded-full',
                  editable ? 'cursor-pointer' : 'cursor-default',
                )}
                style={{ width: LETTER, height: LETTER }}
              >
                {/* the sticker itself: it slaps on when the wheel comes up, tilted a little */}
                <motion.span
                  className={cx(
                    'tile relative grid size-full place-items-center rounded-full font-mono text-[22px] text-ink uppercase',
                    'transition-colors duration-150 ease-soft',
                    !picked && editable && 'group-hover:bg-paper-soft',
                  )}
                  initial={{ opacity: 0, scale: 1.5, rotate: tilt - 16 }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    rotate: moved ? [tilt, tilt + wobble, tilt] : tilt,
                  }}
                  transition={
                    moved
                      ? { rotate: { duration: 0.5, times: [0, 0.4, 1], ease: 'easeInOut' } }
                      : { ...slap, delay: land, opacity: { duration: 0.12, delay: land } }
                  }
                >
                  <span
                    aria-hidden="true"
                    className={cx(
                      'pointer-events-none absolute inset-0 rounded-full bg-accent/20',
                      'transition-opacity duration-150 ease-soft',
                      picked ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <span className="relative">{l}</span>
                </motion.span>
              </motion.button>
            );
          })}
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <GhostIconButton
              label={copy.wordwheel.shuffle}
              className="pointer-events-auto"
              disabled={!editable}
              onClick={shuffleLetters}
            >
              <ShuffleIcon />
            </GhostIconButton>
          </div>
        </div>

        <p className="meta h-5 text-center" aria-live="polite">
          <span className="relative">
            {justExtra && sent
              ? copy.wordwheel.extra(sent.word, extras)
              : copy.wordwheel.extras(extras)}
            {bump.n > 0 ? <PlusOne key={bump.n} className="-top-2 left-full ml-1" /> : null}
          </span>
        </p>
      </div>
    </div>
  );
}

/**
 * the crossword. squares stay blank until their letter is yours. a word that fits
 * slaps in letter by letter, its squares fill and a glint runs along it. a full
 * grid hops, square by square, in reading order.
 */
function Grid({ view, reduce }: { view: WordWheelView; reduce: boolean | null }) {
  const { width, height, slots, shown } = view;
  const px = Math.min(46, Math.floor(400 / Math.max(width, height)));
  // on a phone the squares are smaller, so the grid and the wheel both fit
  const phone = Math.min(32, Math.floor(260 / Math.max(width, height)));
  const open = [...new Set(slots.flatMap((s) => s.cells))];
  const done = new Set(slots.filter((s) => s.done).flatMap((s) => s.cells));
  const hinted = new Set(view.hinted);
  const solved = slots.length > 0 && slots.every((s) => s.done);

  // the word that went in last: its letters land in its own order, then it catches the light
  const latest = view.found?.[view.found.length - 1] ?? null;
  const landed =
    latest === null
      ? undefined
      : slots.find((s) => s.done && s.cells.map((c) => shown[c] ?? '').join('') === latest);
  const step = new Map<number, number>();
  landed?.cells.forEach((c, i) => step.set(c, i));
  const glintAt = (landed?.cells.length ?? 0) * LAND_GAP + 0.18;

  // reading order, for the hop and for the letters a lost race shows at the end
  const reading = [...open].sort((a, b) => a - b);
  const rank = new Map(reading.map((c, i) => [c, i]));
  const theirs = reading.filter((c) => shown[c] && !done.has(c) && !hinted.has(c));
  const quiet = new Map(theirs.map((c, i) => [c, i]));
  // a big grid's wave runs a little quicker, so it never drags on
  const wave = Math.min(1, 14 / Math.max(1, reading.length));

  return (
    <div className="flex shrink-0 flex-col items-center">
      <svg
        role="img"
        aria-label={copy.wordwheel.grid(slots.filter((s) => s.done).length, slots.length)}
        viewBox={`0 0 ${width * CELL} ${height * CELL}`}
        className="h-auto w-[min(var(--grid-phone),calc(100vw-48px))] overflow-visible sm:w-[min(var(--grid),calc(100vw-48px))]"
        style={
          {
            '--grid': `${width * px}px`,
            '--grid-phone': `${width * phone}px`,
          } as CSSProperties
        }
      >
        {open.map((c) => {
          const x = (c % width) * CELL;
          const y = Math.floor(c / width) * CELL;
          const ch = shown[c];
          // yours: found or hinted. the rest only show because someone else filled the grid.
          const mine = done.has(c) || hinted.has(c);
          const at = step.get(c);
          const land = at === undefined ? 0 : at * LAND_GAP;
          return (
            <motion.g
              key={c}
              // the glint runs wide of the square, so the hop is centred on the square itself
              style={{
                transformBox: 'view-box',
                transformOrigin: `${x + CELL / 2}px ${y + CELL / 2}px`,
              }}
              animate={solved ? SQUARE_HOP : SQUARE_REST}
              transition={solved ? hopTiming((rank.get(c) ?? 0) * wave, HOP_AT) : { duration: 0.2 }}
            >
              <rect
                x={x + 5}
                y={y + 5}
                width={CELL - 10}
                height={CELL - 10}
                rx={16}
                className="fill-surface stroke-hairline"
                strokeWidth={2}
              />
              {done.has(c) ? (
                <motion.rect
                  x={x + 5}
                  y={y + 5}
                  width={CELL - 10}
                  height={CELL - 10}
                  rx={16}
                  className="fill-accent"
                  fillOpacity={0.18}
                  initial={{ opacity: 0, scale: 0.55 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{
                    ...softSettle,
                    delay: land + 0.1,
                    opacity: { duration: 0.18, delay: land + 0.1 },
                  }}
                />
              ) : null}
              {ch ? (
                <motion.g
                  initial={mine ? { opacity: 0, y: -30, scale: 1.6 } : { opacity: 0, y: -12 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={
                    mine
                      ? { ...slap, delay: land, opacity: { duration: 0.1, delay: land } }
                      : { ...reveal, duration: 0.45, delay: 0.3 + (quiet.get(c) ?? 0) * 0.03 }
                  }
                >
                  <text
                    data-shown=""
                    x={x + CELL / 2}
                    y={y + CELL / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={48}
                    className={cx(
                      'font-mono',
                      // letters that show only because the race is over stay quiet
                      mine ? 'fill-ink' : 'fill-muted',
                    )}
                  >
                    {ch.toUpperCase()}
                  </text>
                </motion.g>
              ) : null}
              {at !== undefined && !reduce ? (
                <g key={`glint:${latest}`} transform={`translate(${x + CELL / 2} ${y + CELL / 2})`}>
                  <PieceGlint
                    clip={<rect x={-45} y={-45} width={90} height={90} rx={16} />}
                    size={45}
                    delay={glintAt + at * 0.06}
                  />
                </g>
              ) : null}
            </motion.g>
          );
        })}
      </svg>
      <ul aria-label={copy.wordwheel.slots} className="sr-only">
        {slots.map((s, k) => {
          const label = copy.wordwheel.slot(
            s.cells.map((c) => shown[c] ?? null),
            s.across,
            s.done,
          );
          return (
            <li key={k} aria-label={label}>
              {label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
