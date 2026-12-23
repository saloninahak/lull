import { useState } from 'react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import { drawerOf, type DrawView, type StrokeWidth } from '@lull/game-logic';
import { PillButton } from '../../components/PillButton';
import { Segmented } from '../../components/Segmented';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { lift, press, reveal, slap } from '../../lib/motion';
import { seeded, seedOf } from '../../lib/pencil';
import { ClockLine, OnlineFrame, useNames, type RoomGameProps } from '../rooms/OnlineFrame';
import { DrawCanvas } from './DrawCanvas';

const PENS: ReadonlyArray<{ value: StrokeWidth; label: string }> = ([1, 2, 3] as const).map(
  (value) => ({ value, label: copy.draw.pens[value]! }),
);

/**
 * a word card: dealt onto the page one after another, quick and with a little
 * overshoot, lifted when reached for, pressed when picked. like the rock paper
 * scissors cards.
 */
function dealt(i: number, tilt: number): Variants {
  const delay = 0.08 + i * 0.08;
  return {
    hidden: { opacity: 0, y: 18, scale: 1.3, rotate: tilt + 8 },
    show: {
      opacity: 1,
      y: 0,
      scale: 1,
      rotate: tilt,
      transition: { ...slap, delay, opacity: { duration: 0.14, delay } },
    },
    lift: { y: -5, scale: 1.05, rotate: tilt * 0.3, transition: lift },
    press: { y: 1, scale: 0.95, rotate: 0, transition: press },
  };
}

/** the deeper shadow under a card follows it: there when it lifts, less when it's pressed */
const LIFT_SHADOW: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 0 },
  lift: { opacity: 1, transition: reveal },
  press: { opacity: 0.4, transition: { duration: 0.08 } },
};

/**
 * pictionary: one person draws a word they picked from three. everyone
 * else says it out loud, and the drawer taps whoever got it first.
 */
export default function PictionaryRoom(props: RoomGameProps) {
  const { room, send, offset } = props;
  const match = room.match!;
  const view = match.view as DrawView;
  const nameOf = useNames(room);
  const [pen, setPen] = useState<StrokeWidth>(1);

  const drawer = drawerOf(view);
  const isDrawer = drawer === room.you;
  const knows = view.word !== null;
  const scoreOf = (id: string) => view.scores[view.players.indexOf(id)] ?? 0;
  const round = Math.floor(view.turn / view.players.length) + 1;

  const line =
    view.phase === 'choose'
      ? isDrawer
        ? copy.draw.pickWord
        : copy.draw.choosing(nameOf(drawer))
      : view.phase === 'reveal' && view.last
        ? `${copy.draw.gotIt(view.last.correct.map(nameOf))} ${copy.draw.wasWord(view.last.word)}`
        : isDrawer && view.word
          ? copy.draw.yourWord(view.word)
          : copy.draw.sayIt(nameOf(drawer));

  const send1 = (move: Record<string, unknown>) => send({ t: 'move', move });

  return (
    <OnlineFrame
      {...props}
      line={
        <ClockLine
          text={line}
          deadline={view.phase === 'done' ? null : view.deadline}
          offset={offset}
        />
      }
      score={(id) => scoreOf(id)}
      caption={(id) =>
        id === drawer && view.phase !== 'done'
          ? `${scoreOf(id)} · ${copy.draw.drawer}`
          : view.correct.includes(id) && view.phase === 'draw'
            ? `${scoreOf(id)} · ${copy.draw.got}`
            : String(scoreOf(id))
      }
      captionLabel={(id, name) => copy.room.score(name, scoreOf(id))}
    >
      <div className="flex w-full flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center lg:gap-10">
        <DrawCanvas
          key={view.turn}
          strokes={view.strokes}
          interactive={isDrawer && view.phase === 'draw'}
          pen={pen}
          corner={copy.draw.roundOf(round, view.rounds)}
          onPiece={({ pts, cont, w }) => send1({ type: 'stroke', w, pts, cont })}
        >
          {view.phase === 'choose' && isDrawer && view.choices ? (
            <WordCards words={view.choices} onPick={(i) => send1({ type: 'choose', index: i })} />
          ) : null}
        </DrawCanvas>

        <div className="flex min-h-[96px] w-full max-w-[520px] flex-col items-center gap-4 lg:w-[280px] lg:items-start lg:pt-3">
          {/* the word's shape, with letters showing as the clock runs down */}
          {view.phase === 'draw' && !knows ? (
            <p
              aria-label={copy.draw.shown(view.hint, view.shown)}
              className="flex h-7 items-end gap-1.5 font-mono text-[17px]"
            >
              {view.shown.map((ch, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className={cx(
                    'w-3 border-b-[1.5px] text-center leading-none transition-colors duration-200',
                    ch ? 'border-transparent text-ink' : 'border-ink/30',
                  )}
                >
                  {/* a letter turning up pops onto its blank */}
                  <AnimatePresence initial={false}>
                    {ch ? (
                      <motion.span
                        key={ch}
                        className="inline-block"
                        initial={{ opacity: 0, scale: 1.8, y: -6 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        transition={{ ...slap, opacity: { duration: 0.12 } }}
                      >
                        {ch}
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                </span>
              ))}
            </p>
          ) : null}
          {view.phase === 'draw' && isDrawer ? (
            <>
              <Segmented label={copy.draw.pen} options={PENS} value={pen} onChange={setPen} />
              <div className="flex gap-2 lg:-ml-5">
                <PillButton
                  variant="ghost"
                  disabled={view.strokes.length === 0}
                  onClick={() => send1({ type: 'undo' })}
                >
                  {copy.draw.undo}
                </PillButton>
                <PillButton
                  variant="ghost"
                  disabled={view.strokes.length === 0}
                  onClick={() => send1({ type: 'clear' })}
                >
                  {copy.draw.clear}
                </PillButton>
              </div>
              <AwardRow
                view={view}
                drawer={drawer}
                nameOf={nameOf}
                onAward={(to) => send1({ type: 'award', to })}
              />
            </>
          ) : null}
        </div>
      </div>
    </OnlineFrame>
  );
}

/** the drawer's three words, as cards laid on the page, each a little crooked */
function WordCards({
  words,
  onPick,
}: {
  words: readonly string[];
  onPick: (index: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label={copy.draw.pickWord}
      className="flex w-full flex-col items-center gap-3.5"
    >
      {words.map((w, i) => {
        const tilt = (seeded(seedOf(`draw:card:${w}`))() * 2 - 1) * 3.5;
        return (
          <motion.button
            key={w}
            type="button"
            onClick={() => onPick(i)}
            variants={dealt(i, tilt)}
            initial="hidden"
            animate="show"
            whileHover="lift"
            whileFocus="lift"
            whileTap="press"
            className="tile display relative w-[min(100%,224px)] cursor-pointer touch-manipulation rounded-sm px-5 pt-2.5 pb-3 text-[28px] text-ink select-none"
          >
            <motion.span
              aria-hidden="true"
              variants={LIFT_SHADOW}
              className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] shadow-lift"
            />
            {w}
          </motion.button>
        );
      })}
    </div>
  );
}

function AwardRow({
  view,
  drawer,
  nameOf,
  onAward,
}: {
  view: DrawView;
  drawer: string;
  nameOf: (id: string) => string;
  onAward: (to: string | null) => void;
}) {
  return (
    <div className="flex flex-col items-center gap-2 lg:items-start">
      <p className="text-[15px] font-medium text-ink">{copy.draw.whoSaid}</p>
      <div className="flex flex-wrap justify-center gap-2 lg:justify-start">
        {view.players
          .filter((id) => id !== drawer)
          .map((id) => (
            <PillButton key={id} variant="quiet" onClick={() => onAward(id)}>
              {nameOf(id)}
            </PillButton>
          ))}
        <PillButton variant="ghost" onClick={() => onAward(null)}>
          {copy.draw.nobody}
        </PillButton>
      </div>
    </div>
  );
}
