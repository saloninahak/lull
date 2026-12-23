import { useEffect, useRef, useState, type FormEvent } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import {
  hasSprintVectors,
  SPRINT_GUESSES,
  SPRINT_WORD_MAX,
  SPRINT_WORD_MIN,
  sprintHasWord,
  sprintStem,
  type SprintGuess,
} from '@lull/game-logic';
import { PillButton } from '../../components/PillButton';
import { Shine } from '../../components/Shine';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { HOP, hopTiming, slap, softSettle } from '../../lib/motion';
import { nudge } from '../../lib/nudge';
import { seeded, seedOf } from '../../lib/pencil';
import { play } from '../../lib/sound';

/** an empty slot for a hint still to come, in px. a new hint grows out of it. */
const SLOT = 56;
/** a find, in seconds from the guess: the bar fills, then the row hops and catches the light */
const FOUND_AT = 0.55;
/** a row is wide, so it hops like HOP but swells less */
const ROW_HOP = { y: HOP.y, scale: [1, 1.03, 1] };
const ROW_REST = { y: 0, scale: 1 };
/** a guess dot filling: a small pop */
const DOT_POP = { opacity: 1, scale: [0.3, 1.6, 1] };

type BoardProps = {
  /** the hints you have earned so far */
  hints: readonly string[];
  /** how many there are in all, so the ones still to come show as empty */
  hintTotal: number;
  /** your guesses, or null when you are only watching */
  guesses: readonly SprintGuess[] | null;
  /** the word, once the round is over */
  answer: string | null;
  /** true while you can still guess */
  open: boolean;
  onGuess: (word: string) => void;
  /** on your own: the word list is still on its way */
  loading?: boolean;
  /** in a room: the server's last "no", counted so the same one twice still shows */
  refused?: { error: string; n: number } | null;
};

/**
 * what's wrong with a guess before it goes anywhere, or null. the rules still
 * judge it. the word list only lives on this pc when playing on your own; in a
 * room the server knows which words are real.
 */
function check(
  word: string,
  hints: readonly string[],
  guesses: readonly SprintGuess[],
): 'bad-word' | 'a-hint' | 'repeat' | 'unknown-word' | null {
  if (!/^[a-z]+$/.test(word) || word.length < SPRINT_WORD_MIN || word.length > SPRINT_WORD_MAX) {
    return 'bad-word';
  }
  const stem = sprintStem(word);
  if (hints.some((h) => sprintStem(h) === stem)) return 'a-hint';
  if (guesses.some((g) => sprintStem(g.word) === stem)) return 'repeat';
  if (hasSprintVectors() && !sprintHasWord(word)) return 'unknown-word';
  return null;
}

/**
 * a soft knock for each guess as its row lands (and its hint sticker is pressed on), and
 * a chime for the one that finds the word. only your own guesses: the others' stay theirs.
 */
function useBoardSounds(guesses: readonly SprintGuess[]) {
  const count = guesses.length;
  const found = guesses.some((g) => g.score === 100);
  const before = useRef({ count, found });
  useEffect(() => {
    const prev = before.current;
    before.current = { count, found };
    if (found && !prev.found) play('chime');
    else if (count > prev.count) play('stamp');
  }, [count, found]);
}

/**
 * word sprint. the hints sit on top, big enough to read at a glance. below
 * them one field and one pill, then every guess as a bar that fills to how
 * close it is, closest first. the newest guess carries a small dot.
 *
 * the hints are sticker tags, each pressed on a little crooked. a hint you earn grows
 * out of its empty slot. each guess lands as a row, its bar fills with a little give
 * and its number counts up, and the rows spring into their new order.
 */
export function WordSprintBoard({
  hints,
  hintTotal,
  guesses,
  answer,
  open,
  onGuess,
  loading = false,
  refused = null,
}: BoardProps) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // the last server "no" already dealt with (by typing or sending again).
  // refusals from before this screen opened start out as dealt with.
  const [dealt, setDealt] = useState(refused?.n ?? 0);
  const field = useRef<HTMLInputElement>(null);
  const mine = guesses ?? [];
  const latest = mine.length - 1;
  const ranked = mine.map((g, i) => ({ g, i })).sort((a, b) => b.g.score - a.g.score || a.i - b.i);
  useBoardSounds(mine);

  // the hints there when the board went up land one after another. the ones earned
  // after that each take over their slot; `from` is where the latest lot of them starts.
  const [first] = useState(hints.length);
  const [earned, setEarned] = useState({ count: hints.length, from: hints.length });
  if (earned.count !== hints.length) {
    setEarned({ count: hints.length, from: Math.min(earned.count, hints.length) });
  }

  // a phone keyboard that opens by itself would cover the hints
  const fine = typeof window !== 'undefined' && !window.matchMedia('(pointer: coarse)').matches;

  // a word the server turns down gets a plain reason and the quiet nudge
  const refusal =
    refused && refused.n !== dealt && refused.error in copy.wordsprint.bad ? refused : null;
  const shown = problem ?? refusal?.error ?? null;
  const nudged = useRef(refused?.n ?? 0);
  useEffect(() => {
    if (!refusal || refusal.n === nudged.current) return;
    nudged.current = refusal.n;
    nudge(field.current);
  }, [refusal]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const word = text.trim().toLowerCase();
    const wrong = word ? check(word, hints, mine) : 'bad-word';
    setDealt(refused?.n ?? 0);
    if (wrong) {
      setProblem(wrong);
      nudge(field.current);
      return;
    }
    setText('');
    setProblem(null);
    onGuess(word);
    field.current?.focus();
  };

  return (
    <div className="flex w-full max-w-[420px] flex-col items-center gap-5">
      <div className="flex flex-col items-center gap-2.5">
        <p className="meta">
          {hints.length < hintTotal
            ? copy.wordsprint.hintOf(hints.length, hintTotal)
            : copy.wordsprint.hints}
        </p>
        <ul aria-label={copy.wordsprint.hints} className="flex flex-wrap justify-center gap-2">
          {hints.map((h, i) => (
            <HintTag
              key={h}
              hint={h}
              // the hint a wrong guess just earned keeps a quiet accent edge
              newest={open && i === hints.length - 1 && i > 0}
              earned={i >= first}
              delay={i >= first ? Math.max(0, i - earned.from) * 0.1 : i * 0.07}
            />
          ))}
          {/* the hints still to come, as empty slots */}
          {Array.from({ length: Math.max(0, hintTotal - hints.length) }, (_, i) => (
            <li
              key={`locked-${i}`}
              aria-hidden="true"
              className="inline-flex h-10 items-center justify-center rounded-pill border border-dashed border-ink/20"
              style={{ width: SLOT }}
            />
          ))}
        </ul>
      </div>

      {open && guesses !== null ? (
        <form onSubmit={submit} className="flex w-full items-center gap-2">
          <label htmlFor="sprint-guess" className="sr-only">
            {copy.wordsprint.guessLabel}
          </label>
          <input
            ref={field}
            id="sprint-guess"
            value={text}
            onChange={(e) => {
              setText(e.target.value.replace(/[^a-z]/gi, ''));
              setProblem(null);
              setDealt(refused?.n ?? 0);
            }}
            placeholder={loading ? copy.wordsprint.loading : copy.wordsprint.placeholder}
            disabled={loading}
            maxLength={SPRINT_WORD_MAX}
            autoFocus={fine}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            className="h-11 min-w-0 flex-1 rounded-pill border border-hairline bg-surface px-4 text-[15px] text-ink placeholder:text-muted hover:border-ink/15 focus-visible:outline-offset-0 disabled:opacity-60"
          />
          <PillButton type="submit" disabled={!text || loading}>
            {copy.wordsprint.guess}
          </PillButton>
        </form>
      ) : answer !== null ? (
        <p className="text-[17px] text-ink">
          {copy.wordsprint.wasWord}{' '}
          <motion.span
            className="display inline-block text-[26px] text-accent"
            initial={{ opacity: 0, scale: 1.4, rotate: -5 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ ...slap, delay: 0.3, opacity: { duration: 0.12, delay: 0.3 } }}
          >
            {answer}
          </motion.span>
        </p>
      ) : null}

      <p role="alert" className="-mt-2 min-h-5 text-center text-[14px] text-ink">
        {shown ? copy.wordsprint.bad[shown] : ''}
      </p>

      {guesses !== null ? (
        <div className="flex items-center gap-2" aria-hidden="true">
          {Array.from({ length: SPRINT_GUESSES }, (_, i) => (
            <span key={i} className="relative size-2 rounded-full border border-ink/30">
              {i < mine.length ? (
                <motion.span
                  className="absolute -inset-px rounded-full bg-ink/30"
                  initial={{ opacity: 0, scale: 0.3 }}
                  animate={DOT_POP}
                  transition={{
                    duration: 0.4,
                    times: [0, 0.4, 1],
                    ease: ['easeOut', 'easeInOut'],
                    opacity: { duration: 0.1 },
                  }}
                />
              ) : null}
            </span>
          ))}
        </div>
      ) : null}

      {mine.length > 0 ? (
        <ul aria-label={copy.wordsprint.guesses} className="flex w-full flex-col gap-2">
          {ranked.map(({ g, i }) => (
            <GuessRow key={g.word} guess={g} newest={i === latest && open} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

type HintTagProps = {
  hint: string;
  newest: boolean;
  /** earned after the board went up: it grows out of the empty slot it was waiting in */
  earned: boolean;
  delay: number;
};

/** one hint, on a sticker tag pressed on a little crooked, the same way on every screen */
function HintTag({ hint, newest, earned, delay }: HintTagProps) {
  const tilt = (seeded(seedOf(`sprint:hint:${hint}`))() * 2 - 1) * 2.4;
  return (
    <motion.li
      initial={
        earned
          ? { opacity: 0, width: SLOT, scale: 1.18, rotate: tilt - 7 }
          : { opacity: 0, y: -10, scale: 1.35, rotate: tilt + 8 }
      }
      animate={
        earned
          ? { opacity: 1, width: 'auto', scale: 1, rotate: tilt }
          : { opacity: 1, y: 0, scale: 1, rotate: tilt }
      }
      transition={{ ...slap, delay, opacity: { duration: 0.12, delay } }}
      className={cx(
        'tile inline-flex h-10 items-center justify-center overflow-hidden rounded-pill border px-4 text-[15px] font-medium whitespace-nowrap text-ink',
        'transition-[border-color] duration-300 ease-soft',
        newest ? 'border-accent/60' : 'border-transparent',
      )}
    >
      {hint}
    </motion.li>
  );
}

/**
 * a guess, as a bar that fills to how close it is. it lands like a sticker, the bar
 * fills with a little give, and the number counts up to the score. the one that finds
 * the word hops and catches the light.
 */
function GuessRow({ guess, newest }: { guess: SprintGuess; newest: boolean }) {
  const found = guess.score === 100;
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: -10, scale: 1.04 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ ...slap, opacity: { duration: 0.12 }, layout: slap }}
    >
      <motion.div
        className="relative flex h-11 items-center justify-between gap-3 overflow-hidden rounded-md border border-hairline bg-surface px-4"
        animate={found ? ROW_HOP : ROW_REST}
        transition={found ? hopTiming(0, FOUND_AT) : { duration: 0.2 }}
      >
        <motion.span
          aria-hidden="true"
          className={cx('absolute inset-0', found ? 'bg-accent/35' : 'bg-accent/20')}
          style={{ originX: 0 }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: guess.score / 100 }}
          transition={{ ...softSettle, delay: 0.08 }}
        />
        {found ? <Shine delay={FOUND_AT + 0.1} /> : null}
        <span className="relative flex min-w-0 items-center gap-2 text-[15px] text-ink">
          {newest ? (
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />
          ) : null}
          <span className="truncate">{guess.word}</span>
        </span>
        <Score score={guess.score} />
      </motion.div>
    </motion.li>
  );
}

/**
 * the score, counting up from 0 as the bar fills. the count is drawn straight from a
 * motion value, so it never re-renders the row, and it always stops on the exact score.
 * screen readers get the real number at once.
 */
function Score({ score }: { score: number }) {
  const reduce = useReducedMotion();
  const count = useMotionValue(reduce ? score : 0);
  const text = useTransform(count, (v) => `${Math.round(v)}%`);
  useEffect(() => {
    if (reduce) {
      count.set(score);
      return;
    }
    const run = animate(count, score, { duration: 0.75, delay: 0.08, ease: [0.22, 1, 0.36, 1] });
    return () => run.stop();
  }, [count, score, reduce]);
  return (
    <span className="relative shrink-0 font-mono text-[14px] font-medium text-ink tabular-nums">
      <motion.span aria-hidden="true">{text}</motion.span>
      <span className="sr-only">{`${score}%`}</span>
    </span>
  );
}
