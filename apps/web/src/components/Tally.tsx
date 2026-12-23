import { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { drawIn, flick } from '../lib/motion';
import { penTally, tallyBox } from '../lib/pencil';

/** the tally's height on screen. it is always this tall, so a row never jumps when the first mark lands. */
const HEIGHT = 15;
/** the drawing is 17 units tall */
const SCALE = HEIGHT / 17;

/**
 * tally marks, the way a score is kept on the back of a notebook: four
 * strokes and one across them. a new win draws one more stroke and leaves
 * the others alone.
 */
export function Tally({ count }: { count: number }) {
  const reduce = useReducedMotion();
  const strokes = useMemo(() => penTally(count), [count]);
  const { x, width } = tallyBox(count);
  return (
    <svg
      viewBox={`${x} 0 ${width} 17`}
      width={Math.round(width * SCALE)}
      height={HEIGHT}
      aria-hidden="true"
      focusable="false"
      className="block overflow-visible stroke-current"
    >
      {strokes.map((d, i) => (
        <motion.path
          key={i}
          d={d}
          fill="none"
          strokeWidth={1.7}
          strokeLinecap="round"
          {...drawIn(reduce, flick(0.22))}
        />
      ))}
    </svg>
  );
}
