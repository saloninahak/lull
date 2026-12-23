import { createContext, useContext, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Scribble } from '../../components/Scribble';
import { reveal, slap } from '../../lib/motion';

/**
 * true while it is this player's turn in a room. the status line and the
 * clock line read it, so "your turn" can be the loudest thing on screen
 * without every game having to say so.
 */
export const MyTurn = createContext(false);

/**
 * the line that tells you what is going on. it is the one piece of text
 * people must not miss, so it is large and in full ink. on your own turn it
 * becomes a solid pill, the strongest mark on the screen.
 */
export function TurnText({ children, mine }: { children: ReactNode; mine: boolean }) {
  return mine ? (
    <span className="inline-flex max-w-full items-center rounded-lg bg-ink px-5 py-2.5 text-[18px] leading-snug font-medium tracking-[-0.01em] text-paper">
      {children}
    </span>
  ) : (
    <span className="inline-flex max-w-full items-center gap-2.5 text-[19px] leading-snug font-medium tracking-[-0.01em] text-ink">
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
      {children}
    </span>
  );
}

type StatusLineProps = {
  /** the line itself: "x's turn", or the result */
  text: string;
  /** a small muted line beneath, for results ("good game.") or what to do next */
  sub?: string;
  /** a result gets the serif, everything else stays one clear line */
  big?: boolean;
  /** a small drawing beside a result (a cat for a draw) */
  doodle?: ReactNode;
};

/**
 * one clear line about what is happening. results get the serif moment: they land
 * like a sticker, with a little overshoot, and then the pencil underlines them. a
 * new turn pops in, and "your turn" pops the most. fixed height, so nothing below
 * it ever jumps.
 */
export function StatusLine({ text, sub, big = false, doodle }: StatusLineProps) {
  const mine = useContext(MyTurn);
  const key = `${big ? 'big' : 'small'}:${mine ? 'mine' : 'theirs'}:${text}`;
  return (
    <div className="relative flex h-[84px] w-full items-center justify-center text-center">
      {/* screen readers hear a plain, polite announcement */}
      <p className="sr-only" aria-live="polite">
        {sub ? `${text}. ${sub}` : text}
      </p>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={key}
          aria-hidden="true"
          initial={
            big
              ? { opacity: 0, y: 10, scale: 0.6, rotate: -4 }
              : { opacity: 0, y: 3, scale: mine ? 0.82 : 0.96 }
          }
          animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
          // the old line gets out of the way at once, whatever it waited for coming in
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          transition={
            big
              ? { ...slap, delay: 0.35, opacity: { ...reveal, duration: 0.2, delay: 0.35 } }
              : { ...slap, opacity: reveal }
          }
          className="absolute inset-x-0 flex flex-col items-center"
        >
          {big ? (
            <>
              <span className="inline-flex items-center gap-3">
                <span className="relative inline-block">
                  <span className="display text-[40px]">{text}</span>
                  <Scribble seed={text} />
                </span>
                {doodle}
              </span>
              {sub ? <span className="meta mt-2">{sub}</span> : null}
            </>
          ) : (
            <>
              <TurnText mine={mine}>{text}</TurnText>
              {sub ? <span className="mt-1.5 text-[14px] text-muted">{sub}</span> : null}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
