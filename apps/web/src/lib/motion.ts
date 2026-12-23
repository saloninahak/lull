import type { Transition } from 'motion/react';

/** the shared feel (readme 3.5). keep every screen on these. */

/** settles: a piece landing, a box filling */
export const settle: Transition = { type: 'spring', stiffness: 260, damping: 28 };

/** a settle with a touch more give, for the box fill's tiny overshoot */
export const softSettle: Transition = { type: 'spring', stiffness: 260, damping: 18 };

/** reveals and hovers */
export const reveal: Transition = { duration: 0.24, ease: [0.22, 1, 0.36, 1] };

/** pencil strokes: lines and marks drawing themselves */
export const stroke = (duration = 0.2, delay = 0): Transition => ({
  duration,
  delay,
  ease: [0.33, 0, 0.2, 1],
});

/** a quick stroke that eases out like a hand lifting off the page: the line through a win */
export const flick = (duration = 0.4, delay = 0): Transition => ({
  duration,
  delay,
  ease: [0.16, 0.84, 0.3, 1],
});

/**
 * a sticker landing: quick, with a little overshoot, like a thumb pressing it on.
 * the rock paper scissors stickers land on this, and so does every piece and tile.
 */
export const slap: Transition = { type: 'spring', stiffness: 430, damping: 25, mass: 0.85 };

/** reaching for something: it lifts toward you */
export const lift: Transition = { type: 'spring', stiffness: 420, damping: 22 };

/** a firm press */
export const press: Transition = { type: 'spring', stiffness: 600, damping: 30 };

/** something held, breathing slowly while it waits: the rps fist, whoever's turn it is */
export const breathe: Transition = { duration: 1.9, repeat: Infinity, ease: 'easeInOut' };

/**
 * a happy little hop, once: a piece in a win, a cell in a finished row. `i` staggers
 * a row of them so the hop runs along it. use the keyframes for `y` and `scale`, and
 * `hopTiming` as their transition.
 */
export const HOP = { y: [0, -7, 0], scale: [1, 1.14, 1] };

export const hopTiming = (i = 0, delay = 0): Transition => ({
  duration: 0.46,
  delay: delay + i * 0.07,
  times: [0, 0.38, 1],
  ease: ['easeOut', 'easeIn'],
});

/**
 * a path that draws itself, or simply fades in when reduced motion is on.
 * use as {...drawIn(reduce, transition)} on a motion svg element.
 */
export function drawIn(reduce: boolean | null, transition: Transition) {
  if (reduce) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 0.18 },
    };
  }
  return {
    initial: { pathLength: 0, opacity: 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: { ...transition, opacity: { duration: 0.01, delay: transition.delay ?? 0 } },
  };
}
