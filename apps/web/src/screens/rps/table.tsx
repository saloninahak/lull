import { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  usePresence,
  usePresenceData,
  useReducedMotion,
  type TargetAndTransition,
  type Transition,
} from 'motion/react';
import { RPS_REVEAL_MS, THROWS, type RpsView, type Throw } from '@lull/game-logic';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { settle, softSettle } from '../../lib/motion';
import { useRoving } from '../../lib/roving';
import { play } from '../../lib/sound';
import {
  HAND,
  LEAVE_S,
  riseFor,
  slap,
  Sticker,
  STILL,
  stickOn,
  THING,
  THING_TILT,
  TILT,
} from './stickers';

/**
 * the table rock paper scissors is played on, shared by the room and by the
 * game against the bot: the pick cards, the hands, the shake and the result.
 * the screens around it decide how a throw gets made and who is on the other side.
 */

const POINTS = THROWS.map((_, i) => [i, 0] as const);

/**
 * the reveal, in beats of server time from the moment the last hand went in:
 * three shakes ("rock", "paper", "scissors"), then the hands open ("shoot!"),
 * then a moment later the result is read out. every screen counts from the
 * same server moment, so the room shakes together.
 */
const BEAT_MS = 320;
const PUMPS = 3;
const SHOOT = PUMPS;
const SETTLED = PUMPS + 1;
const SETTLE_MS = 650;
const REVEAL_DONE_MS = PUMPS * BEAT_MS + SETTLE_MS;

/** how long the pick cards stay up after a throw, for them to go: their own leave, and a beat */
const LEAVE_MS = LEAVE_S * 1000 + 40;

/** -1 while throwing, 0..2 while shaking, SHOOT when the hands open, SETTLED after */
function useBeat(revealing: boolean, start: number, offset: number, still: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!revealing || still) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t + offset - start >= REVEAL_DONE_MS) window.clearInterval(id);
    }, 40);
    return () => window.clearInterval(id);
  }, [revealing, still, start, offset]);

  if (!revealing) return -1;
  if (still) return SETTLED;
  // `now` can be left over from before this reveal began; that reads as "not yet"
  const elapsed = now + offset - start;
  if (elapsed >= REVEAL_DONE_MS) return SETTLED;
  return Math.max(0, Math.min(SHOOT, Math.floor(elapsed / BEAT_MS)));
}

type Mode = 'thinking' | 'ready' | 'pump' | 'shown';
type Result = 'won' | 'lost' | 'wash' | null;
type Size = 'lg' | 'md' | 'sm';

const SIZE: Record<Size, string> = {
  lg: 'size-32 sm:size-44',
  md: 'size-24 sm:size-32',
  sm: 'size-16 sm:size-24',
};

type RoundInput = {
  view: RpsView;
  /** who is looking */
  you: string;
  /** server time minus ours. nothing to correct on your own. */
  offset: number;
  /** what you have thrown this round, as far as this screen knows */
  mine: Throw | null;
  nameOf: (id: string) => string;
  /** the line while you wait for the others to throw */
  waiting: string;
};

/**
 * where the round is: who has thrown, which beat of the shake it is, what
 * the line and the word under the hands say. it also plays the sounds.
 */
export function useRpsRound({ view, you, offset, mine, nameOf, waiting }: RoundInput) {
  const still = useReducedMotion() ?? false;
  const playing = view.players.includes(you);
  const last = view.last;
  const revealing = view.phase === 'reveal' && last !== null;
  const beat = useBeat(revealing, view.revealUntil - RPS_REVEAL_MS, offset, still);
  const opened = beat >= SHOOT;
  const settled = beat >= SETTLED;
  const picking = playing && !revealing && !mine;
  const final = view.winners !== null;

  const winners = last?.winners ?? [];
  const wonRound = playing && settled && winners.includes(you);
  // the point lands when the hands open, not before: no spoilers during the shake
  const scoreOf = (id: string) => {
    const score = view.scores[view.players.indexOf(id)] ?? 0;
    return revealing && !settled && winners.includes(id) ? score - 1 : score;
  };
  const thrown = (id: string) => (id === you ? mine !== null : view.throws[id] != null);

  // a tick for each shake, a pop on the throw, a chime when a round is yours.
  // the last round's win or loss is left to the screen's own sounds.
  useEffect(() => {
    if (beat < 0) return;
    if (beat < SHOOT) play('tick');
    else if (beat === SHOOT) play('pop');
    else if (wonRound && !final) play('chime');
  }, [beat, wonRound, final]);

  const line = revealing
    ? !settled
      ? copy.rps.chant
      : winners.length > 0
        ? copy.rps.takes(winners.map(nameOf))
        : copy.rps.wash
    : !playing
      ? copy.room.watchingRound
      : mine
        ? waiting
        : copy.rps.pick;

  // the word under the hands: the chant, then "shoot!", then why
  const shapes = last ? new Set(Object.values(last.throws)) : new Set<Throw>();
  const topShape = last && winners[0] ? last.throws[winners[0]] : undefined;
  const word = !revealing
    ? null
    : beat < SHOOT
      ? copy.rps.shout[beat]
      : beat === SHOOT
        ? copy.rps.shoot
        : topShape
          ? copy.rps.beats[topShape]
          : shapes.size === 1
            ? copy.rps.same
            : copy.rps.allThree;

  // you first, facing everyone else
  const order = playing ? [you, ...view.players.filter((id) => id !== you)] : view.players;
  const size: Size = order.length <= 2 ? 'lg' : order.length <= 4 ? 'md' : 'sm';

  return {
    still,
    playing,
    revealing,
    beat,
    opened,
    settled,
    picking,
    final,
    winners,
    last,
    line,
    word,
    order,
    size,
    /** keep the ending under wraps until the hands have opened and the result is read */
    hold: revealing && !settled,
    /** the small mono line under each player's dot: their score, and whether they have thrown */
    caption: (id: string) => {
      const ready = !revealing && thrown(id);
      return ready ? `${scoreOf(id)} · ${copy.rps.ready}` : String(scoreOf(id));
    },
    captionLabel: (id: string, name: string) => copy.room.score(name, scoreOf(id)),
    thrown,
  };
}

export type RpsRound = ReturnType<typeof useRpsRound>;

type StageProps = {
  you: string;
  mine: Throw | null;
  nameOf: (id: string) => string;
  round: RpsRound;
  /** make this throw. the screen decides what that means. */
  onThrow: (choice: Throw) => void;
};

/** the cards to pick from, then the hands: shaking, opening, and the result */
export function RpsStage({ you, mine, nameOf, round, onThrow }: StageProps) {
  const { onKeyDown, itemProps } = useRoving(POINTS);
  const { still, picking, revealing, opened, settled, beat, order, size, last, word, winners } =
    round;

  // the swap to an open hand shouldn't wait on the network
  useEffect(() => {
    for (const art of [...Object.values(HAND), ...Object.values(THING)]) {
      const img = new Image();
      img.src = art.src;
    }
  }, []);

  // 1, 2, 3 throw from the keyboard
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      const choice = THROWS[['1', '2', '3'].indexOf(e.key)];
      if (!choice) return;
      e.preventDefault();
      onThrow(choice);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picking, onThrow]);

  return (
    <div className="relative flex min-h-[300px] w-full max-w-[600px] flex-col items-center justify-center">
      {/* the cards hand over to the table: the one you took comes forward, the rest drop away */}
      <AnimatePresence mode="popLayout" custom={mine}>
        {picking ? (
          <div
            key="pick"
            role="group"
            aria-label={copy.rps.throw}
            onKeyDown={onKeyDown}
            className="grid w-full max-w-[480px] grid-cols-3 gap-3 sm:max-w-[660px] sm:gap-6"
          >
            <PickCards still={still} itemProps={itemProps} onThrow={onThrow} />
          </div>
        ) : (
          <motion.div key="table" className="flex flex-col items-center">
            <ul className="flex flex-wrap items-end justify-center gap-x-6 gap-y-5 sm:gap-x-10">
              {order.map((id, i) => {
                const shown = revealing && opened && last ? last.throws[id] : undefined;
                const mode: Mode = revealing
                  ? opened
                    ? 'shown'
                    : 'pump'
                  : round.thrown(id)
                    ? 'ready'
                    : 'thinking';
                const result: Result = !settled
                  ? null
                  : winners.length === 0
                    ? 'wash'
                    : winners.includes(id)
                      ? 'won'
                      : 'lost';
                const hand = (
                  <Hand
                    key={id}
                    name={nameOf(id)}
                    shape={shown ?? 'rock'}
                    mode={mode}
                    result={result}
                    mirror={i > 0}
                    size={size}
                    badge={id === you && !revealing ? mine : null}
                    still={still}
                  />
                );
                // two players face off across a quiet "vs"
                return order.length === 2 && i === 1
                  ? [
                      <li
                        key="vs"
                        aria-hidden="true"
                        className="self-center pb-8 font-serif text-[22px] text-faint italic"
                      >
                        vs
                      </li>,
                      hand,
                    ]
                  : hand;
              })}
            </ul>
            <div className="mt-5 grid h-12 place-items-center" aria-live="polite">
              <AnimatePresence mode="popLayout" initial={false}>
                {word ? (
                  <motion.span
                    key={word}
                    initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.7, y: 4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, transition: { duration: 0 } }}
                    transition={beat >= SETTLED ? softSettle : { duration: 0.14 }}
                    className={cx(
                      'display leading-none',
                      beat >= SETTLED ? 'text-[26px]' : 'text-[38px]',
                      beat === SHOOT && 'text-accent',
                    )}
                  >
                    {word}
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

type PickCardsProps = {
  still: boolean;
  itemProps: ReturnType<typeof useRoving>['itemProps'];
  onThrow: (choice: Throw) => void;
};

/**
 * the three cards. once a hand is thrown the group is on its way out and each card is
 * sent off: the one that was taken pops, the others drop away.
 *
 * the cards go by being sent to `took` and `dropped`, and the group is taken off the
 * page on a timer. neither waits on an `exit` animation finishing: the pointer is still
 * on the card you clicked when the table appears under it, and a hover ending in the
 * middle of an exit cancels it. the exit then never finishes, and the cards stay up,
 * invisible and in the way, for every round after.
 */
function PickCards({ still, itemProps, onThrow }: PickCardsProps) {
  const [present, safeToRemove] = usePresence();
  // the cards on screen were drawn before the throw, so which one was taken comes from the presence
  const took = usePresenceData() as Throw | null | undefined;

  // once the cards have had time to go, say so. the latest `safeToRemove` is kept in a
  // ref so a fresh one (the stage re-renders every few milliseconds during a reveal)
  // doesn't restart the wait. if the throw is turned down and the cards come back, the wait is dropped.
  const release = useRef(safeToRemove);
  useEffect(() => {
    release.current = safeToRemove;
  });
  useEffect(() => {
    if (present) return;
    const id = window.setTimeout(() => release.current?.(), LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [present]);

  return THROWS.map((t, i) => (
    <motion.button
      key={t}
      type="button"
      {...itemProps(i)}
      aria-label={copy.rps.pickLabel(copy.rps[t], copy.rps.beatsShort[t])}
      onClick={() => onThrow(t)}
      initial="hidden"
      animate={present || still ? 'show' : took === t ? 'took' : 'dropped'}
      whileHover={still ? undefined : 'lift'}
      whileFocus={still ? undefined : 'lift'}
      whileTap={still ? undefined : 'press'}
      className={cx(
        'group relative flex cursor-pointer touch-manipulation flex-col items-center rounded-md px-1 pt-3 pb-2 select-none',
        !present && 'pointer-events-none',
      )}
    >
      <span
        aria-hidden="true"
        className="absolute top-1 left-1 hidden font-mono text-[11px] text-faint sm:block"
      >
        {i + 1}
      </span>
      {/* the box is as tall as the tallest hand, and the hands sit on its floor, so the labels line up */}
      <motion.span
        variants={still ? STILL : riseFor(i, TILT[t])}
        className="relative block aspect-[97/100] w-[min(100%,150px)] sm:w-[min(100%,200px)]"
      >
        <span className="absolute inset-x-0 bottom-0 block">
          <Sticker art={HAND[t]} follow className="w-full" />
        </span>
        <motion.span
          variants={still ? STILL : stickOn(i, THING_TILT[t])}
          className="absolute -right-[7%] -bottom-[7%] block w-[46%]"
        >
          <Sticker art={THING[t]} follow className="w-full" />
        </motion.span>
      </motion.span>
      <span className="mt-4 text-[15px] text-ink">{copy.rps[t]}</span>
      <span className="meta mt-0.5">{copy.rps.beatsShort[t]}</span>
    </motion.button>
  ));
}

type HandProps = {
  name: string;
  /** what the hand shows. a closed fist is rock. */
  shape: Throw;
  mode: Mode;
  result: Result;
  /** the others face you */
  mirror: boolean;
  size: Size;
  /** a small reminder of your own pick while you wait */
  badge: Throw | null;
  still: boolean;
};

/** how a hand moves in each mode: [what it animates to, how] */
function movement(
  mode: Mode,
  result: Result,
  still: boolean,
): { animate: TargetAndTransition; transition: Transition } {
  const lost = result === 'lost';
  const won = result === 'won';
  if (still || mode === 'thinking') {
    return { animate: { y: 0, rotate: 0, scale: 1, scaleY: 1 }, transition: settle };
  }
  if (mode === 'shown') {
    return {
      animate: {
        y: lost ? 12 : 0,
        rotate: lost ? 8 : 0,
        scale: won ? 1.08 : lost ? 0.92 : 1,
        scaleY: 1,
      },
      transition: softSettle,
    };
  }
  if (mode === 'pump') {
    // up and back with a small thump, three times on the beat
    return {
      animate: { y: [0, -34, 0, 0], rotate: [0, -11, 0, 0], scaleY: [1, 1.015, 0.97, 1] },
      transition: {
        duration: BEAT_MS / 1000,
        repeat: PUMPS - 1,
        times: [0, 0.42, 0.72, 1],
        ease: ['easeOut', 'easeIn', 'easeOut'],
      },
    };
  }
  // ready: a fist held, breathing
  return {
    animate: { y: [0, -5, 0], rotate: [0, -1.5, 0], scale: 1, scaleY: 1 },
    transition: { duration: 1.9, repeat: Infinity, ease: 'easeInOut' },
  };
}

function Hand({ name, shape, mode, result, mirror, size, badge, still }: HandProps) {
  const label =
    mode === 'shown'
      ? `${name}: ${copy.rps[shape]}`
      : mode === 'thinking'
        ? `${name}: ${copy.rps.thinking}`
        : `${name}: ${copy.rps.ready}`;

  // coming to the table mid-shake (you threw last) shouldn't also play a landing
  const [landing] = useState(() => mode !== 'pump' && mode !== 'shown');
  const won = result === 'won';
  const lost = result === 'lost';
  // what sits on the corner: your pick while you wait, then what was thrown
  const thing = mode === 'shown' ? shape : badge;
  const move = movement(mode, result, still);

  return (
    <motion.li
      aria-label={label}
      className="flex flex-col items-center gap-2"
      animate={{
        opacity: lost ? 0.5 : mode === 'thinking' ? 0.5 : 1,
        filter: lost || mode === 'thinking' ? 'grayscale(0.75)' : 'grayscale(0)',
      }}
      transition={{ duration: 0.3 }}
    >
      <div className={cx('relative', SIZE[size])}>
        {won ? (
          <motion.span
            aria-hidden="true"
            className="absolute -inset-[14%] rounded-full"
            style={{
              background:
                'radial-gradient(closest-side, color-mix(in srgb, var(--accent) 30%, transparent), transparent)',
            }}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={softSettle}
          />
        ) : null}

        {/* mirrored outside the motion, so the shake mirrors too. the wrist is the hinge. */}
        <div className="size-full" style={mirror ? { transform: 'scaleX(-1)' } : undefined}>
          <motion.div
            className="size-full"
            style={{ transformOrigin: '18% 94%' }}
            animate={move.animate}
            transition={move.transition}
          >
            <AnimatePresence mode="popLayout" initial={landing}>
              <motion.div
                key={`${shape}:${mode === 'shown'}`}
                className="mx-auto h-full w-fit"
                initial={still ? { opacity: 0 } : { opacity: 0, scale: 1.32, y: -14, rotate: -9 }}
                animate={{ opacity: 1, scale: 1, y: 0, rotate: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.07 } }}
                transition={still ? { duration: 0.16 } : slap}
              >
                <Sticker art={HAND[shape]} glint={won ? true : undefined} className="h-full" />
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </div>

        {thing ? (
          <motion.span
            key={thing}
            aria-hidden="true"
            initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.3, rotate: -20 }}
            animate={{ opacity: 1, scale: 1, rotate: THING_TILT[thing] }}
            transition={
              still ? { duration: 0.16 } : { ...slap, delay: mode === 'shown' ? 0.12 : 0 }
            }
            className={cx(
              'pointer-events-none absolute -bottom-[7%] block w-[46%]',
              mirror ? '-left-[8%]' : '-right-[8%]',
            )}
          >
            <Sticker art={THING[thing]} className="w-full" />
          </motion.span>
        ) : null}

        {won ? (
          <motion.span
            aria-hidden="true"
            className="absolute -top-2 right-0 font-mono text-[15px] text-accent"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: -4 }}
            transition={softSettle}
          >
            +1
          </motion.span>
        ) : null}
      </div>

      <span className="meta">{name}</span>
      <span className="h-4 text-[12px] text-muted" aria-hidden="true">
        {mode === 'thinking' ? (
          <ThinkingDots still={still} />
        ) : mode === 'ready' && badge ? (
          copy.rps.yourPick(copy.rps[badge].toLowerCase())
        ) : mode === 'ready' ? (
          copy.rps.ready
        ) : null}
      </span>
    </motion.li>
  );
}

function ThinkingDots({ still }: { still: boolean }) {
  if (still) return <>{copy.rps.thinking}…</>;
  return (
    <span className="inline-flex items-center gap-1">
      {copy.rps.thinking}
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="inline-block size-1 rounded-full bg-muted"
          animate={{ opacity: [0.2, 1, 0.2] }}
          transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.18 }}
        />
      ))}
    </span>
  );
}
