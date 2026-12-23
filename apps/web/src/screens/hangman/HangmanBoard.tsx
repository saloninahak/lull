import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion, type Transition } from 'motion/react';
import { MISSES } from '@lull/game-logic';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { drawIn, flick, HOP, hopTiming, reveal, slap, stroke } from '../../lib/motion';
import { penLine, penRing, seeded, seedOf, type LineOptions, type Pt } from '../../lib/pencil';
import { play } from '../../lib/sound';

const ALPHABET = [...'abcdefghijklmnopqrstuvwxyz'];

type Segment = readonly [Pt, Pt];

/** the gallows, in the order it goes up on paper: the base, the post, the beam, the rope */
const GALLOWS: readonly Segment[] = [
  [
    [16, 92],
    [52, 92],
  ],
  [
    [28, 92],
    [28, 12],
  ],
  [
    [28, 12],
    [70, 12],
  ],
  [
    [70, 12],
    [70, 25.5],
  ],
];
/** when each of those starts and how long it takes, in seconds: one stroke after another */
const GALLOWS_AT = [0.05, 0.27, 0.6, 0.84];
const GALLOWS_FOR = [0.2, 0.3, 0.22, 0.1];
const GALLOWS_DONE = 0.96;
/** the frame is drawn quickly but steadily. the rope barely wavers, so the head hangs from it. */
const FRAME: LineOptions = { shake: 0.6, bow: 1.4, reach: 1.4 };
const ROPE: LineOptions = { shake: 0.25, bow: 0.5 };

/** the figure: the head, then a stroke for each miss after it, in the order it's drawn on paper */
const HEAD = { x: 70, y: 34, r: 9 };
const LIMBS: readonly Segment[] = [
  [
    [70, 43],
    [70, 70],
  ], // body
  [
    [70, 50],
    [58, 61],
  ], // left arm
  [
    [70, 50],
    [82, 61],
  ], // right arm
  [
    [70, 70],
    [60, 86],
  ], // left leg
  [
    [70, 70],
    [80, 86],
  ], // right leg
];
const LIMB: LineOptions = { shake: 0.7, bow: 1.3, reach: 0.6 };
const PART_FOR = 0.28;

/** the face, once there's a head: two dots and a small mouth that can curl into a smile */
const EYES: readonly Pt[] = [
  [66.8, 32.3],
  [73.2, 32.3],
];
const MOUTH = 'M 67.2 37.5 Q 70 38.3 72.8 37.5';
const SMILE = 'M 66.5 36.3 Q 70 40.9 73.5 36.3';
const crossAt = ([x, y]: Pt, r = 1.4) =>
  `M ${x - r} ${y - r} L ${x + r} ${y + r} M ${x + r} ${y - r} L ${x - r} ${y + r}`;

/**
 * the end of a word, in seconds from the guess that ends it. found: the last letters land,
 * the mouth smiles and the figure hops. hanged: the last leg goes on, the eyes turn to x's
 * and the figure sways once from the rope. the rest of the word drops in quietly after.
 */
const SMILE_AT = 0.22;
const HOP_AT = 0.32;
const EYES_AT = PART_FOR + 0.04;
const SWAY_AT = PART_FOR + 0.1;
const ANSWER_AT = 0.55;
/** the same letter twice in a word lands twice, this far apart */
const LAND_GAP = 0.1;

const STILL = { rotate: 0, y: 0, scale: 1 };
const SWAY = { rotate: [0, 6, -4, 0] };
const SWAY_TIMING: Transition = {
  duration: 1.2,
  delay: SWAY_AT,
  times: [0, 0.3, 0.68, 1],
  ease: 'easeInOut',
};
/** a blank's line dips a little as its letter lands on it */
const PRESS = { scaleX: [1, 1.16, 1], y: [0, 1.5, 0] };
const FLAT = { scaleX: 1, y: 0 };

type BoardProps = {
  misses: number;
  /** the word as this player sees it: found letters, and null for blanks */
  mask: ReadonlyArray<string | null>;
  guessed: readonly string[];
  /** whether this player may guess right now */
  canGuess: boolean;
  /**
   * which word this is. a new one puts the gallows up again, and the pencil is seeded
   * from it, so every screen in a room draws the same gallows and the same figure.
   */
  round: string | number;
  onGuess: (letter: string, el: Element | null) => void;
};

/**
 * the pencil: a scratch for each stroke of the figure, and a small bright note when a
 * guess turns letters up. the board makes these itself, so a room hears everyone's guesses.
 */
function useBoardSounds(misses: number, found: number) {
  const before = useRef({ misses, found });
  useEffect(() => {
    const prev = before.current;
    before.current = { misses, found };
    if (found > prev.found) play('pip');
    if (misses > prev.misses) play('line');
  }, [misses, found]);
}

/**
 * the gallows, the word in blanks, and the letters. a letter can also be
 * typed on the keyboard while it's your go. used alone and in a room.
 *
 * everything is in pencil: the gallows draws itself at the start of each word, and
 * each miss draws a stroke of the figure in the accent. found letters slap into
 * their blanks like stickers, and the letters you missed get crossed out.
 */
export function HangmanBoard({ misses, mask, guessed, canGuess, round, onGuess }: BoardProps) {
  const reduce = useReducedMotion();
  // strokes already down when the board went up (joining a room mid-word) wait for the gallows
  const [drawnAtStart] = useState(misses);
  const found = mask.filter((l) => l !== null && guessed.includes(l)).length;
  const solved = mask.length > 0 && found === mask.length;
  const hanged = misses >= MISSES;
  useBoardSounds(misses, found);

  const gallows = useMemo(() => {
    const rand = seeded(seedOf(`hangman:gallows:${round}`));
    return GALLOWS.map(([a, b], i) => penLine(rand, a, b, i === GALLOWS.length - 1 ? ROPE : FRAME));
  }, [round]);
  const figure = useMemo(() => {
    const rand = seeded(seedOf(`hangman:figure:${round}`));
    return [
      penRing(rand, HEAD.x, HEAD.y, HEAD.r),
      ...LIMBS.map(([a, b]) => penLine(rand, a, b, LIMB)),
    ];
  }, [round]);
  const waitFor = (part: number) => (part < drawnAtStart ? GALLOWS_DONE + part * 0.16 : 0);

  // typing a letter guesses it, when it's your go
  const guessRef = useRef(onGuess);
  useEffect(() => {
    guessRef.current = onGuess;
  });
  useEffect(() => {
    if (!canGuess) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea')) return;
      const letter = e.key.toLowerCase();
      if (letter.length === 1 && ALPHABET.includes(letter)) {
        e.preventDefault();
        guessRef.current(letter, document.querySelector(`[data-letter="${letter}"]`));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canGuess]);

  return (
    <div className="flex w-full max-w-[620px] flex-col items-center">
      <svg
        viewBox="0 0 100 100"
        className="h-[min(150px,calc(100dvh_-_560px))] min-h-[96px] w-auto overflow-visible"
        aria-label={copy.hangman.misses(misses, MISSES)}
        role="img"
      >
        <g fill="none" className="stroke-faint" strokeWidth={1.5} strokeLinecap="round">
          {gallows.map((d, i) => (
            <motion.path
              key={`${round}:${i}`}
              d={d}
              {...drawIn(reduce, stroke(GALLOWS_FOR[i], GALLOWS_AT[i]))}
            />
          ))}
        </g>
        {/* the figure hangs from the top of its head: it sways from there, and hops from there */}
        <motion.g
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ transformOrigin: '50% 0%' }}
          animate={hanged ? SWAY : solved ? HOP : STILL}
          transition={hanged ? SWAY_TIMING : solved ? hopTiming(0, HOP_AT) : { duration: 0.2 }}
        >
          {figure.slice(0, misses).map((d, i) => (
            <motion.path
              key={`${round}:${i}`}
              d={d}
              {...drawIn(reduce, stroke(PART_FOR, waitFor(i)))}
            />
          ))}
          {misses > 0 ? (
            <Face
              solved={solved}
              hanged={hanged}
              at={waitFor(0) + PART_FOR + 0.02}
              reduce={reduce}
            />
          ) : null}
        </motion.g>
      </svg>

      <p className="sr-only" aria-live="polite">
        {mask.map((l) => l ?? 'blank').join(' ')}
      </p>
      <div aria-hidden="true" className="mt-6 flex flex-wrap justify-center gap-2.5">
        {mask.map((l, i) => {
          const hit = l !== null && guessed.includes(l);
          // the same letter more than once lands one after the other
          const nth = hit ? mask.slice(0, i).filter((x) => x === l).length : 0;
          // the letters nobody found drop in last, left to right
          const after = mask.slice(0, i).filter((x) => x !== null && !guessed.includes(x)).length;
          const lean = seeded(seedOf(`hangman:letter:${round}:${i}`))() * 2 - 1;
          return (
            <span key={i} className="flex w-7 flex-col items-center gap-1.5">
              <span className="flex h-8 items-end">
                {l ? (
                  <Letter
                    key={hit ? 'found' : 'answer'}
                    letter={l}
                    found={hit}
                    lean={lean}
                    delay={hit ? nth * LAND_GAP : ANSWER_AT + after * 0.05}
                  />
                ) : null}
              </span>
              <motion.span
                className="h-[1.5px] w-full rounded-full bg-ink/25"
                animate={hit ? PRESS : FLAT}
                transition={
                  hit
                    ? {
                        duration: 0.3,
                        delay: nth * LAND_GAP + 0.07,
                        times: [0, 0.35, 1],
                        ease: 'easeOut',
                      }
                    : { duration: 0.2 }
                }
              />
            </span>
          );
        })}
      </div>

      <div
        role="group"
        aria-label={copy.hangman.letters}
        className="mt-8 flex max-w-[600px] flex-wrap justify-center gap-1"
      >
        {ALPHABET.map((l) => {
          const used = guessed.includes(l);
          const hit = used && mask.includes(l);
          const open = canGuess && !used;
          return (
            <button
              key={l}
              type="button"
              data-letter={l}
              aria-label={copy.hangman.letter(l, !used ? 'open' : hit ? 'hit' : 'miss')}
              aria-disabled={!open}
              onClick={(e) => onGuess(l, e.currentTarget)}
              className={cx(
                'relative grid size-11 place-items-center rounded-full font-mono text-[15px] select-none',
                'transition-[background-color,color,translate,scale] duration-200 ease-soft',
                hit && 'text-ink',
                // a miss stays readable: crossed out in pencil, not faded away
                used && !hit && 'text-muted',
                !used &&
                  (open
                    ? 'cursor-pointer text-ink hover:bg-paper-soft motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 motion-safe:active:scale-90'
                    : 'cursor-default text-muted'),
              )}
            >
              {hit ? (
                <motion.span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full bg-accent/15"
                  initial={{ opacity: 0, scale: 0.3 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ ...slap, opacity: { duration: 0.12 } }}
                />
              ) : null}
              <span className="relative">{l}</span>
              {used && !hit ? (
                <CrossOut seed={seedOf(`hangman:miss:${round}:${l}`)} reduce={reduce} />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type LetterProps = {
  letter: string;
  /** found by a guess. otherwise it only shows because the word is over. */
  found: boolean;
  /** -1 to 1, seeded, so it leans the same way on every screen */
  lean: number;
  delay: number;
};

/**
 * a found letter slaps into its blank like a sticker: from above, bigger and tilted,
 * landing with a little overshoot. the rest of the word, shown at the end, just drops in
 * softly and stays muted, so it reads as the answer and not as something found.
 */
function Letter({ letter, found, lean, delay }: LetterProps) {
  return (
    <motion.span
      initial={
        found ? { opacity: 0, y: -22, scale: 1.7, rotate: lean * 16 } : { opacity: 0, y: -6 }
      }
      animate={{ opacity: 1, y: 0, scale: 1, rotate: found ? lean * 3 : 0 }}
      transition={
        found
          ? { ...slap, delay, opacity: { duration: 0.1, delay } }
          : { ...reveal, duration: 0.45, delay }
      }
      className={cx(
        'inline-block font-mono text-[24px] leading-none',
        found ? 'text-ink' : 'text-muted',
      )}
    >
      {letter}
    </motion.span>
  );
}

type FaceProps = {
  solved: boolean;
  hanged: boolean;
  /** when the head is finished, in seconds from when it went on */
  at: number;
  reduce: boolean | null;
};

/** two dots and a small mouth. a found word curls it into a smile; the last miss crosses the eyes out. */
function Face({ solved, hanged, at, reduce }: FaceProps) {
  const mouth = drawIn(reduce, stroke(0.16, at + 0.14));
  return (
    <g strokeWidth={1.2}>
      {EYES.map(([x, y], i) => (
        <motion.circle
          key={i}
          cx={x}
          cy={y}
          r={1.1}
          fill="var(--accent)"
          stroke="none"
          initial={{ opacity: 0, scale: 0 }}
          animate={{ opacity: hanged ? 0 : 1, scale: hanged ? 0.4 : 1 }}
          transition={
            hanged
              ? { duration: 0.1, delay: EYES_AT }
              : { ...slap, delay: at + i * 0.06, opacity: { duration: 0.1, delay: at + i * 0.06 } }
          }
        />
      ))}
      {hanged
        ? EYES.map((eye, i) => (
            <motion.path
              key={`x${i}`}
              d={crossAt(eye)}
              {...drawIn(reduce, flick(0.18, EYES_AT + i * 0.08))}
            />
          ))
        : null}
      <motion.path
        initial={{ ...mouth.initial, d: MOUTH }}
        animate={{ ...mouth.animate, d: solved ? SMILE : MOUTH }}
        transition={{
          ...mouth.transition,
          d: reduce
            ? { duration: 0 }
            : { duration: 0.34, delay: SMILE_AT, ease: [0.22, 1, 0.36, 1] },
        }}
      />
    </g>
  );
}

/** a missed letter, crossed out with one quick pencil stroke, the same on every screen */
function CrossOut({ seed, reduce }: { seed: number; reduce: boolean | null }) {
  const d = useMemo(
    () => penLine(seeded(seed), [13.5, 27.5], [30.5, 16.5], { shake: 1.2, bow: 2.2, reach: 1.5 }),
    [seed],
  );
  return (
    <svg
      viewBox="0 0 44 44"
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
    >
      <motion.path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        {...drawIn(reduce, flick(0.22, 0.04))}
      />
    </svg>
  );
}
