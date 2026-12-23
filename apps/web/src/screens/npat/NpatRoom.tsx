import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CATEGORIES, onLetter, POINTS_UNIQUE, struck, type NpatView } from '@lull/game-logic';
import { LetterTile } from '../../components/LetterTile';
import { PillButton } from '../../components/PillButton';
import { Shine } from '../../components/Shine';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { drawIn, flick, slap } from '../../lib/motion';
import { nudge } from '../../lib/nudge';
import { penLine, seeded, seedOf } from '../../lib/pencil';
import type { Send } from '../../lib/rooms';
import { ClockLine, OnlineFrame, useNames, type RoomGameProps } from '../rooms/OnlineFrame';

/** an answer goes to the server this long after you stop typing in it */
const SEND_AFTER_MS = 250;

/** reading out: the answers arrive a row at a time, each row a cell at a time */
const ROW_GAP = 0.1;
const CELL_GAP = 0.05;

/** the stop button pops once when it's yours to press */
const INVITE = { scale: [1, 1.12, 1] };
const AT_REST = { scale: 1 };

/**
 * name, place, animal, thing. one big letter, four quiet fields and a
 * clock. then everyone's answers side by side, to be read out and, when
 * the room agrees, struck.
 */
export default function NpatRoom(props: RoomGameProps) {
  const { room, send, offset } = props;
  const match = room.match!;
  const view = match.view as NpatView;
  const nameOf = useNames(room);
  const playing = view.players.includes(room.you);
  const scoreOf = (id: string) => view.scores[view.players.indexOf(id)] ?? 0;
  const writing = view.phase === 'write';

  const lineText = writing
    ? view.stoppedBy
      ? view.stoppedBy === room.you
        ? copy.npat.youStopped
        : copy.npat.stopped(nameOf(view.stoppedBy))
      : copy.npat.roundOf(view.round, view.rounds)
    : view.phase === 'check'
      ? copy.npat.reading
      : '';

  const mine = view.last?.points[room.you];
  const below =
    writing && view.last && mine ? (
      <p className="meta">
        {copy.npat.lastRound(
          view.last.letter,
          mine.reduce((x, y) => x + y, 0),
        )}
      </p>
    ) : undefined;

  return (
    <OnlineFrame
      {...props}
      line={
        view.phase === 'done' ? undefined : (
          <ClockLine text={lineText} deadline={view.deadline} offset={offset} />
        )
      }
      below={below}
      score={(id) => scoreOf(id)}
      caption={(id) => (writing ? copy.npat.filled(view.filled[id] ?? 0) : String(scoreOf(id)))}
      captionLabel={(id, name) =>
        writing
          ? copy.npat.filledLabel(name, view.filled[id] ?? 0)
          : copy.room.score(name, scoreOf(id))
      }
    >
      <div className="flex w-full flex-col items-center">
        {view.phase === 'done' ? (
          <p className="meta mt-2">{copy.npat.lastLetter(view.letter)}</p>
        ) : (
          <>
            <p className="meta">{copy.npat.startsWith}</p>
            <div className="relative mt-1 flex h-[100px] items-center justify-center">
              <LetterTile letter={view.letter} turn={view.round} />
            </div>
          </>
        )}

        {writing ? (
          playing ? (
            <WriteForm key={view.round} view={view} me={room.you} send={send} />
          ) : (
            <p className="meta mt-6">{copy.room.watchingRound}</p>
          )
        ) : (
          <ReadOut view={view} me={room.you} nameOf={nameOf} send={send} playing={playing} />
        )}
      </div>
    </OnlineFrame>
  );
}

/* writing ------------------------------------------------------------------- */

function WriteForm({ view, me, send }: { view: NpatView; me: string; send: Send }) {
  const [drafts, setDrafts] = useState<string[]>(() => view.answers[me] ?? ['', '', '', '']);
  const timers = useRef<Array<number | undefined>>([]);
  const fields = useRef<Array<HTMLInputElement | null>>([]);
  const latest = useRef(drafts);
  useEffect(() => {
    latest.current = drafts;
  });

  const push = (field: number) => {
    window.clearTimeout(timers.current[field]);
    timers.current[field] = undefined;
    send({ t: 'move', move: { type: 'answer', field, text: latest.current[field] ?? '' } });
  };

  // when the round ends, writing ends with it: nothing waiting is sent late
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, []);

  const change = (field: number, text: string) => {
    setDrafts((d) => d.map((v, i) => (i === field ? text : v)));
    window.clearTimeout(timers.current[field]);
    timers.current[field] = window.setTimeout(() => push(field), SEND_AFTER_MS);
  };

  const canStop = !view.stoppedBy && drafts.every((d) => onLetter(d, view.letter));

  const stop = (el: Element) => {
    if (!canStop) return nudge(el);
    // every answer first, so the server has all four before the stop
    CATEGORIES.forEach((_, i) => push(i));
    send({ t: 'move', move: { type: 'stop' } });
  };

  const onKey = (i: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    push(i);
    fields.current[i + 1]?.focus();
  };

  return (
    <div className="mt-6 flex w-full max-w-[560px] flex-col items-center gap-6">
      <div role="group" aria-label={copy.npat.answers} className="grid w-full gap-3 sm:grid-cols-2">
        {CATEGORIES.map((category, i) => {
          const text = drafts[i] ?? '';
          const good = onLetter(text, view.letter);
          return (
            <label key={category} className="flex flex-col gap-1.5">
              <span className="meta flex items-center gap-2 pl-4">
                {copy.npat.category[category]}
                <span aria-hidden="true" className="relative size-4">
                  <AnimatePresence initial={false}>
                    {good ? (
                      <CheckStamp key="good" seed={`npat:check:${view.round}:${category}`} />
                    ) : null}
                  </AnimatePresence>
                </span>
              </span>
              <input
                ref={(el) => {
                  fields.current[i] = el;
                }}
                value={text}
                onChange={(e) => change(i, e.target.value)}
                onBlur={() => push(i)}
                onKeyDown={onKey(i)}
                placeholder={copy.npat.placeholder(view.letter)}
                maxLength={30}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                autoFocus={i === 0}
                enterKeyHint={i === CATEGORIES.length - 1 ? 'done' : 'next'}
                className={cx(
                  'h-11 w-full rounded-pill border border-hairline bg-surface px-4 text-[15px] text-ink',
                  'placeholder:text-muted transition-colors duration-200 ease-soft',
                  'hover:border-ink/15 focus-visible:outline-offset-0',
                )}
              />
            </label>
          );
        })}
      </div>
      <div className="flex flex-col items-center gap-2">
        {/* the moment all four are in, stop pops once, to invite the tap */}
        <motion.span
          className="inline-flex"
          initial={false}
          animate={canStop ? INVITE : AT_REST}
          transition={
            canStop
              ? { duration: 0.42, times: [0, 0.38, 1], ease: ['easeOut', 'easeInOut'] }
              : { duration: 0.2 }
          }
        >
          <PillButton
            aria-disabled={!canStop}
            className={cx('min-w-32', !canStop && 'opacity-40')}
            onClick={(e) => stop(e.currentTarget)}
          >
            {copy.npat.stop}
          </PillButton>
        </motion.span>
        {!view.stoppedBy && !canStop ? <p className="meta">{copy.npat.stopHint}</p> : null}
      </div>
    </div>
  );
}

/* reading out --------------------------------------------------------------- */

function ReadOut({
  view,
  me,
  nameOf,
  send,
  playing,
}: {
  view: NpatView;
  me: string;
  nameOf: (id: string) => string;
  send: Send;
  playing: boolean;
}) {
  const points = view.points ?? view.last?.points ?? {};
  const checking = view.phase === 'check';
  const iAmReady = view.ready.includes(me);

  return (
    <div className="mt-6 flex w-full flex-col items-center gap-6">
      <div className="w-full max-w-[820px] overflow-x-auto">
        <table aria-label={copy.npat.table} className="w-full border-collapse text-left">
          <thead>
            <tr>
              <th className="meta py-2 pr-4 font-normal">
                <span className="sr-only">{copy.play.players}</span>
              </th>
              {CATEGORIES.map((c) => (
                <th key={c} scope="col" className="meta px-2 py-2 font-normal">
                  {copy.npat.category[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.players.map((p, r) => (
              <tr key={p} className="border-t border-hairline">
                <th scope="row" className="py-1.5 pr-4 text-[14px] font-medium whitespace-nowrap">
                  {nameOf(p)}
                </th>
                {CATEGORIES.map((c, f) => {
                  const text = view.answers[p]?.[f] ?? '';
                  const out = struck(view, p, f);
                  const pts = out ? 0 : (points[p]?.[f] ?? 0);
                  const flagged = (view.flags[`${p}:${f}`] ?? []).includes(me);
                  const canFlag = checking && playing && p !== me && text.trim() !== '';
                  return (
                    <td key={c} className="px-1 py-1.5">
                      <AnswerCell
                        label={copy.npat.cell(
                          nameOf(p),
                          copy.npat.category[c] ?? c,
                          text,
                          pts,
                          flagged,
                          out,
                        )}
                        text={text}
                        pts={pts}
                        out={out}
                        flagged={flagged}
                        canFlag={canFlag}
                        arrive={r * ROW_GAP + f * CELL_GAP}
                        seed={`npat:strike:${view.round}:${p}:${f}`}
                        onFlag={() =>
                          send({ t: 'move', move: { type: 'flag', player: p, field: f } })
                        }
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {checking && playing ? (
        iAmReady ? (
          <p className="meta">{copy.npat.waiting(view.ready.length, view.players.length)}</p>
        ) : (
          <PillButton variant="quiet" onClick={() => send({ t: 'move', move: { type: 'ready' } })}>
            {copy.npat.ready}
          </PillButton>
        )
      ) : null}
    </div>
  );
}

type AnswerCellProps = {
  /** what a screen reader hears: who, which, what, and what it scores */
  label: string;
  text: string;
  pts: number;
  out: boolean;
  flagged: boolean;
  canFlag: boolean;
  /** when it lands, in seconds after the table goes up */
  arrive: number;
  /** for the strike, so it's drawn the same on every screen */
  seed: string;
  onFlag: () => void;
};

/**
 * one answer in the read-out. it drops in on its turn and its points pop on after it.
 * once it has landed, anything that changes (struck, its points) shows straight away.
 */
function AnswerCell({
  label,
  text,
  pts,
  out,
  flagged,
  canFlag,
  arrive,
  seed,
  onFlag,
}: AnswerCellProps) {
  const [landed, setLanded] = useState(false);
  const blank = !text.trim();
  return (
    <motion.button
      type="button"
      aria-pressed={canFlag ? flagged : undefined}
      aria-disabled={!canFlag}
      aria-label={label}
      title={canFlag ? copy.npat.flag : undefined}
      onClick={(e) => {
        if (!canFlag) return nudge(e.currentTarget);
        onFlag();
      }}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...slap, delay: arrive, opacity: { duration: 0.16, delay: arrive } }}
      onAnimationComplete={() => setLanded(true)}
      className={cx(
        'flex h-11 w-full min-w-[120px] items-center justify-between gap-3 rounded-md px-3 text-left',
        'transition-colors duration-200 ease-soft',
        flagged ? 'bg-ink/[0.07]' : canFlag ? 'hover:bg-paper-soft' : '',
        canFlag ? 'cursor-pointer' : 'cursor-default',
      )}
    >
      <span
        className={cx('relative min-w-0 text-[14px]', blank || out ? 'text-muted' : 'text-ink')}
      >
        <span className="block truncate">{text.trim() || '—'}</span>
        {out ? <StruckThrough seed={seed} delay={landed ? 0 : arrive + 0.2} /> : null}
      </span>
      <Points key={pts} pts={pts} delay={landed ? 0 : arrive + 0.14} />
    </motion.button>
  );
}

/** what an answer scores. it pops on, and pops again when it changes. a 10 catches the light. */
function Points({ pts, delay }: { pts: number; delay: number }) {
  const unique = pts === POINTS_UNIQUE;
  return (
    <motion.span
      className={cx(
        'relative shrink-0 rounded-pill px-1.5 font-mono text-[12px] tabular-nums',
        unique ? 'bg-accent/15 text-accent' : pts ? 'text-ink' : 'text-muted',
      )}
      initial={{ opacity: 0, scale: 1.6 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ ...slap, delay, opacity: { duration: 0.12, delay } }}
    >
      {copy.npat.points(pts)}
      {unique ? <Shine delay={delay + 0.22} /> : null}
    </motion.span>
  );
}

/** the pencil line through an answer the room struck out */
function StruckThrough({ seed, delay }: { seed: string; delay: number }) {
  const reduce = useReducedMotion();
  const d = useMemo(
    () => penLine(seeded(seedOf(seed)), [-3, 11], [103, 9.5], { shake: 1.2, bow: 1.6, reach: 2 }),
    [seed],
  );
  // stretched to the answer's width: the line keeps its height, only its length changes
  return (
    <svg
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
    >
      <motion.path
        d={d}
        fill="none"
        stroke="var(--text)"
        strokeOpacity={0.7}
        strokeWidth={1.6}
        strokeLinecap="round"
        {...drawIn(reduce, flick(0.3, delay))}
      />
    </svg>
  );
}

/** the little stamp beside a field's name once its answer starts with the letter */
function CheckStamp({ seed }: { seed: string }) {
  const tilt = (seeded(seedOf(seed))() * 2 - 1) * 12;
  return (
    <motion.span
      className="pointer-events-none absolute inset-0 grid place-items-center rounded-full bg-accent/15 text-accent"
      initial={{ opacity: 0, scale: 1.9, rotate: tilt - 30 }}
      animate={{ opacity: 1, scale: 1, rotate: tilt }}
      exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.14 } }}
      transition={{ ...slap, opacity: { duration: 0.1 } }}
    >
      <svg
        viewBox="0 0 16 16"
        className="size-[11px]"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M3.5 8.6 6.6 11.4 12.5 4.8" />
      </svg>
    </motion.span>
  );
}
