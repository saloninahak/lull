import { useId, useState, type ReactNode } from 'react';
import { motion, type Transition } from 'motion/react';
import type { PlayerColor, PlayerShape } from '@lull/game-logic';
import { copy } from '../copy';
import { breathe, settle, slap, softSettle } from '../lib/motion';
import { cx } from '../lib/cx';
import { AvatarDot } from './AvatarDot';
import { PlusOne } from './PlusOne';
import { Shine } from './Shine';

export type SeatView = {
  id: string;
  name: string;
  color: PlayerColor;
  shape: PlayerShape;
  /** tiny mono line under the dot: a score, piece counts */
  caption?: ReactNode;
  /** what a screen reader hears for the caption */
  captionLabel?: string;
  /** a running score. each time it goes up, the caption pops and a small +1 rises from it. */
  score?: number;
  /** dropped, with their seat held (readme 5.3) */
  away?: boolean;
};

type PlayerRowProps = {
  seats: readonly SeatView[];
  /** smaller dots and tighter spacing, so up to eight fit on a phone */
  compact?: boolean;
  /** whose turn it is. the soft ring eases over to them. */
  active?: string;
  /** when the game is over, everyone else dims */
  winners?: readonly string[];
};

/** the soft light behind a winner, the same as behind the rock paper scissors winner */
const GLOW =
  'radial-gradient(closest-side, color-mix(in srgb, var(--accent) 34%, transparent), transparent)';

/** how a dot moves: a hop for the winner, a slow breath for whoever is up, still otherwise */
const WIN_HOP = { scale: [1, 1.32, 1], y: [0, -7, 0] };
const WIN_HOP_TIMING: Transition = {
  duration: 0.6,
  delay: 0.3,
  times: [0, 0.4, 1],
  ease: 'easeOut',
};
const BREATH = { scale: [1, 1.07, 1], y: 0 };
const STILL = { scale: 1, y: 0 };

/**
 * the players as small dots. the turn ring springs between them, and whoever is up
 * breathes a little while they think, like a fist held before a throw (readme 3.5).
 * at the end the winner hops, catches the light and gets a soft glow.
 */
export function PlayerRow({ seats, active, winners, compact = false }: PlayerRowProps) {
  const id = useId();
  const over = winners !== undefined && winners.length > 0;
  return (
    <ul
      aria-label={copy.play.players}
      className={cx('flex items-start justify-center', compact ? 'gap-2.5' : 'gap-7')}
    >
      {seats.map((s) => {
        const isActive = s.id === active;
        const won = over && winners.includes(s.id);
        const dim = over && !won;
        const round = s.shape === 'circle' ? 'rounded-full' : 'rounded-[30%]';
        return (
          <li key={s.id} className="flex flex-col items-center gap-2">
            <span className="relative grid place-items-center">
              {won ? (
                <motion.span
                  aria-hidden="true"
                  className="absolute -inset-[70%] rounded-full"
                  style={{ background: GLOW }}
                  initial={{ opacity: 0, scale: 0.5 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ ...softSettle, delay: 0.3 }}
                />
              ) : null}
              {isActive ? (
                <motion.span
                  layoutId={`${id}-ring`}
                  transition={slap}
                  aria-hidden="true"
                  className={cx(
                    'absolute -inset-[6px] border-2 border-ink',
                    s.shape === 'circle' ? 'rounded-full' : 'rounded-[34%]',
                  )}
                />
              ) : null}
              <motion.span
                className={cx('relative grid place-items-center', round)}
                animate={won ? WIN_HOP : isActive ? BREATH : STILL}
                transition={won ? WIN_HOP_TIMING : isActive ? breathe : settle}
              >
                <AvatarDot
                  name={s.name}
                  color={s.color}
                  shape={s.shape}
                  size={compact ? 'sm' : 'md'}
                  away={dim || s.away === true}
                />
                {won ? <Shine delay={0.55} /> : null}
              </motion.span>
              {isActive ? <span className="sr-only">{copy.play.turn(s.name)}</span> : null}
            </span>
            {s.caption !== undefined ? <Caption seat={s} dim={dim} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** the line under a dot. when the score in it goes up, it pops and a +1 (or +2) floats off it. */
function Caption({ seat, dim }: { seat: SeatView; dim: boolean }) {
  const [last, setLast] = useState(seat.score);
  const [bump, setBump] = useState({ n: 0, by: 0 });
  if (seat.score !== last) {
    if (seat.score !== undefined && last !== undefined && seat.score > last) {
      setBump({ n: bump.n + 1, by: seat.score - last });
    }
    setLast(seat.score);
  }
  const bumps = bump.n;
  return (
    <span className="relative">
      <motion.span
        key={bumps}
        aria-label={seat.captionLabel}
        initial={bumps > 0 ? { scale: 1.5 } : false}
        animate={{ scale: 1 }}
        transition={slap}
        className={cx(
          'block font-mono text-[11px] tracking-[0.02em] whitespace-nowrap text-muted tabular-nums',
          'transition-opacity duration-200 ease-soft',
          dim && 'opacity-50',
        )}
      >
        {seat.caption}
      </motion.span>
      {bumps > 0 ? (
        <PlusOne key={`plus-${bumps}`} text={`+${bump.by}`} className="-top-2 left-full ml-1" />
      ) : null}
    </span>
  );
}
