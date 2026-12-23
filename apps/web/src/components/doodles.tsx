import { motion, useReducedMotion } from 'motion/react';
import { drawIn, stroke } from '../lib/motion';
import { penLine, penRing, seeded, seedOf } from '../lib/pencil';

/**
 * small drawings made of the same pencil strokes as the boards. they sit beside a
 * result and draw themselves a moment after it, once. decorative: the words carry
 * the meaning.
 */

/** a cat's face: ears, closed eyes, a nose, whiskers. made once, the same on every screen. */
const CAT: string[] = (() => {
  const rand = seeded(seedOf('doodle:cat'));
  const o = { shake: 0.45, bow: 1.1 };
  return [
    penRing(rand, 24, 25, 12.5),
    // ears
    penLine(rand, [13.5, 17], [13, 6.5], o),
    penLine(rand, [13, 6.5], [21, 12.5], o),
    penLine(rand, [34.5, 17], [35, 6.5], o),
    penLine(rand, [35, 6.5], [27, 12.5], o),
    // closed, content eyes
    'M 17.5 23 q 2 2.2 4 0',
    'M 26.5 23 q 2 2.2 4 0',
    // nose and mouth
    'M 23 27.4 h 2 l -1 1.4 z',
    'M 24 29 q -2 2.4 -4.4 1',
    'M 24 29 q 2 2.4 4.4 1',
    // whiskers
    penLine(rand, [13, 27], [3.5, 25], o),
    penLine(rand, [13, 30], [3.5, 31], o),
    penLine(rand, [35, 27], [44.5, 25], o),
    penLine(rand, [35, 30], [44.5, 31], o),
  ];
})();

/** for a draw: "cat's game", as it is called on the back of a notebook */
export function CatDoodle({ delay = 0.9 }: { delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <svg
      viewBox="0 0 48 38"
      aria-hidden="true"
      focusable="false"
      className="h-9 w-auto shrink-0 overflow-visible stroke-muted"
      fill="none"
    >
      {CAT.map((d, i) => (
        <motion.path
          key={i}
          d={d}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          {...drawIn(reduce, stroke(0.2, delay + i * 0.05))}
        />
      ))}
    </svg>
  );
}
