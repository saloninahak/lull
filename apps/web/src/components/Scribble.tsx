import { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { drawIn, flick } from '../lib/motion';
import { penUnderline, seedOf } from '../lib/pencil';

/**
 * a quick pencil underline that draws itself under a result: along, then back
 * a little lower. it sits under whatever it is placed in (a `relative`
 * wrapper) and stretches to its width. the same words always get the same lines.
 */
export function Scribble({ seed, delay = 0.7 }: { seed: string; delay?: number }) {
  const reduce = useReducedMotion();
  const [along, back] = useMemo(() => penUnderline(seedOf(seed)), [seed]);
  return (
    <svg
      viewBox="0 0 200 12"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute -bottom-1 left-[-4%] h-2.5 w-[108%] overflow-visible stroke-accent"
    >
      <motion.path
        d={along}
        fill="none"
        strokeWidth={1.7}
        strokeLinecap="round"
        {...drawIn(reduce, flick(0.4, delay))}
      />
      <motion.path
        d={back}
        fill="none"
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeOpacity={0.55}
        {...drawIn(reduce, flick(0.3, delay + 0.3))}
      />
    </svg>
  );
}
