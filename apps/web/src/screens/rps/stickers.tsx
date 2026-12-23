import { motion, useReducedMotion, type Transition, type Variants } from 'motion/react';
import type { Throw } from '@lull/game-logic';
// the pictures are real photos, cut out and given a die-cut border (see assets/rps/LICENSE)
import paperHand from '../../assets/rps/paper-hand.webp';
import paperThing from '../../assets/rps/paper.webp';
import rockHand from '../../assets/rps/rock-hand.webp';
import rockThing from '../../assets/rps/rock.webp';
import scissorsHand from '../../assets/rps/scissors-hand.webp';
import scissorsThing from '../../assets/rps/scissors.webp';
import { cx } from '../../lib/cx';

/** a sticker's file, and its width over its height, so a glint can be cut to its shape */
export type Art = { src: string; ratio: number };

export const HAND: Record<Throw, Art> = {
  rock: { src: rockHand, ratio: 550 / 560 },
  paper: { src: paperHand, ratio: 552 / 560 },
  scissors: { src: scissorsHand, ratio: 543 / 560 },
};
export const THING: Record<Throw, Art> = {
  rock: { src: rockThing, ratio: 380 / 264 },
  paper: { src: paperThing, ratio: 380 / 370 },
  scissors: { src: scissorsThing, ratio: 400 / 233 },
};

/** how far each sticker sits off the straight, like it was pressed on by hand */
export const TILT: Record<Throw, number> = { rock: -4, paper: 3, scissors: -2 };
export const THING_TILT: Record<Throw, number> = { rock: 8, paper: -7, scissors: 11 };

/** a sticker landing: quick, with a little overshoot, like a thumb pressing it on */
export const slap: Transition = { type: 'spring', stiffness: 430, damping: 25, mass: 0.85 };
const quick: Transition = { duration: 0.22, ease: [0.22, 1, 0.36, 1] };

/** the second shadow and the glint follow the card they sit in: it lifts, they respond */
const shadowFollows: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 0 },
  lift: { opacity: 0.3, y: 10, scale: 1.04, transition: quick },
  press: { opacity: 0.12, y: 2, scale: 0.98, transition: { duration: 0.08 } },
};
const glintFollows: Variants = {
  hidden: { x: '-140%' },
  show: { x: '-140%', transition: { duration: 0 } },
  lift: { x: '340%', transition: { duration: 0.8, ease: [0.22, 1, 0.36, 1] } },
};
const GLINT = 'linear-gradient(90deg, transparent, rgb(255 255 255 / 0.6) 50%, transparent)';

/** a pale streak that crosses a sticker once, cut to the sticker's own shape */
function Glint({ art, now }: { art: Art; now?: boolean }) {
  const mask = `url(${art.src})`;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{
        maskImage: mask,
        WebkitMaskImage: mask,
        maskSize: '100% 100%',
        WebkitMaskSize: '100% 100%',
      }}
    >
      <motion.span
        variants={glintFollows}
        // with no `now`, it follows the card around it
        initial={now === undefined ? undefined : 'hidden'}
        animate={now === undefined ? undefined : now ? 'lift' : 'show'}
        className="absolute inset-y-0 left-0 w-[45%] skew-x-[-18deg]"
        style={{ background: GLINT }}
      />
    </span>
  );
}

type StickerProps = {
  art: Art;
  className?: string;
  /** follow the card it sits in: a second shadow and a glint when it is reached for */
  follow?: boolean;
  /** cross it with a glint, once, as soon as this is set */
  glint?: true;
};

/** one photo sticker. its shadow is drawn here, so it follows the shape. */
export function Sticker({ art, className, follow = false, glint }: StickerProps) {
  const still = useReducedMotion() ?? false;
  return (
    <span className={cx('relative block', className)} style={{ aspectRatio: art.ratio }}>
      {follow && !still ? (
        <motion.img
          variants={shadowFollows}
          src={art.src}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="sticker-shadow pointer-events-none absolute inset-0 size-full object-contain select-none"
        />
      ) : null}
      <img
        src={art.src}
        alt=""
        draggable={false}
        className="sticker relative block size-full object-contain select-none"
      />
      {!still && follow ? <Glint art={art} /> : null}
      {!still && !follow && glint ? <Glint art={art} now /> : null}
    </span>
  );
}

/** with reduced motion the cards just appear and go: no travel, no scale */
export const STILL: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.18 } },
};

/** how long the pick cards take to go once a hand is thrown, in seconds */
export const LEAVE_S = 0.16;

/**
 * the pick cards: land one after another, lift when reached for, press when tapped.
 *
 * going is `took` and `dropped`, states the card is sent to, and not an `exit`. a hover
 * that ends part way through an exit (the pointer is still over the card you clicked
 * when the table appears under it) cancels the exit. it then never finishes, and the
 * cards stay up, invisible and in the way, for every round after.
 */
export function riseFor(i: number, tilt: number): Variants {
  return {
    hidden: { opacity: 0, y: 30, scale: 1.3, rotate: tilt + 9 },
    show: {
      opacity: 1,
      y: 0,
      scale: 1,
      rotate: tilt,
      transition: { ...slap, delay: 0.04 + i * 0.075 },
    },
    lift: {
      y: -9,
      scale: 1.07,
      rotate: tilt * 0.3,
      transition: { type: 'spring', stiffness: 420, damping: 22 },
    },
    press: {
      y: 1,
      scale: 0.94,
      rotate: 0,
      transition: { type: 'spring', stiffness: 600, damping: 30 },
    },
    // the one you took pops a little as it goes, the others drop away
    took: { opacity: 0, y: -8, scale: 1.1, rotate: 0, transition: { duration: LEAVE_S } },
    dropped: { opacity: 0, y: 14, scale: 0.9, transition: { duration: LEAVE_S } },
  };
}

/** the small sticker on a card's corner pops on a beat after the big one */
export function stickOn(i: number, tilt: number): Variants {
  const away = { opacity: 0, scale: 0.5, transition: { duration: LEAVE_S - 0.02 } };
  return {
    hidden: { opacity: 0, scale: 0.3, rotate: tilt - 24 },
    show: {
      opacity: 1,
      scale: 1,
      rotate: tilt,
      transition: { ...slap, delay: 0.2 + i * 0.075 },
    },
    lift: {
      scale: 1.12,
      rotate: tilt + 5,
      transition: { type: 'spring', stiffness: 420, damping: 20 },
    },
    press: { scale: 0.9, transition: { duration: 0.08 } },
    took: away,
    dropped: away,
  };
}
