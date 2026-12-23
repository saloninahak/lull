import { motion, useReducedMotion } from 'motion/react';

const GLINT = 'linear-gradient(90deg, transparent, rgb(255 255 255 / 0.6) 50%, transparent)';

/**
 * a pale streak that crosses a tile once, like the glint on the rock paper scissors
 * winner. it fills the nearest `relative` parent and is cut to its rounded corners.
 * decorative, and with reduced motion it is not there at all.
 */
export function Shine({ delay = 0 }: { delay?: number }) {
  const reduce = useReducedMotion();
  if (reduce) return null;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
    >
      <motion.span
        className="absolute inset-y-0 left-0 w-[45%] skew-x-[-18deg]"
        style={{ background: GLINT }}
        initial={{ x: '-140%' }}
        animate={{ x: '340%' }}
        transition={{ duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] }}
      />
    </span>
  );
}
