import { motion } from 'motion/react';
import { cx } from '../lib/cx';
import { slap } from '../lib/motion';

/**
 * a small "+1" in the accent that rises and fades, the way a point lands on the rock
 * paper scissors winner. place it inside a `relative` box and remount it (a new key)
 * for each point. decorative: the score itself carries the meaning.
 */
export function PlusOne({ text = '+1', className }: { text?: string; className?: string }) {
  return (
    <motion.span
      aria-hidden="true"
      className={cx(
        'pointer-events-none absolute font-mono text-[13px] font-medium whitespace-nowrap text-accent',
        className,
      )}
      initial={{ opacity: 0, y: 6, scale: 0.7 }}
      animate={{ opacity: [0, 1, 1, 0], y: -16, scale: 1 }}
      transition={{
        y: { duration: 1.1, ease: [0.22, 1, 0.36, 1] },
        scale: slap,
        opacity: { duration: 1.25, times: [0, 0.12, 0.65, 1] },
      }}
    >
      {text}
    </motion.span>
  );
}
