import { AnimatePresence, motion } from 'motion/react';
import { slap } from '../lib/motion';
import { seeded, seedOf } from '../lib/pencil';

/**
 * the letter a round starts from, on a sticker tile: word chain, name place animal
 * thing. each new letter slaps down as the old one is peeled away, tilted a little,
 * and tilted the same way on every screen in the room. `turn` tells two rounds on the
 * same letter apart, so the tile still lands.
 */
export function LetterTile({ letter, turn }: { letter: string; turn: string | number }) {
  const key = `${turn}:${letter}`;
  const tilt = (seeded(seedOf(`tile:${key}`))() * 2 - 1) * 7;
  return (
    <div className="relative grid size-[100px] place-items-center">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={key}
          className="tile display grid size-[84px] place-items-center rounded-[24px] pb-2 text-[68px] text-accent"
          initial={{ opacity: 0, scale: 1.45, y: -20, rotate: tilt - 16 }}
          animate={{ opacity: 1, scale: 1, y: 0, rotate: tilt }}
          exit={{
            opacity: 0,
            scale: 0.8,
            y: 14,
            rotate: tilt + 14,
            transition: { duration: 0.18 },
          }}
          transition={{ ...slap, opacity: { duration: 0.12 } }}
        >
          {letter}
        </motion.span>
      </AnimatePresence>
    </div>
  );
}
