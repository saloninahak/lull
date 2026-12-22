import { useEffect, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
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
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { reveal } from '../../lib/motion';
import { nudge } from '../../lib/nudge';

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
 * word sprint. the hints sit on top, big enough to read at a glance. below
 * them one field and one pill, then every guess as a bar that fills to how
 * close it is, closest first. the newest guess carries a small dot.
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
          {hints.map((h, i) => {
            // the hint a wrong guess just earned gets a quiet accent edge
            const newest = open && i === hints.length - 1 && i > 0;
            return (
              <motion.li
                key={h}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={reveal}
                className={cx(
                  'inline-flex h-10 items-center rounded-pill border bg-surface px-4 text-[15px] font-medium text-ink',
                  newest ? 'border-accent/60' : 'border-hairline',
                )}
              >
                {h}
              </motion.li>
            );
          })}
          {/* the hints still to come, as empty slots */}
          {Array.from({ length: Math.max(0, hintTotal - hints.length) }, (_, i) => (
            <li
              key={`locked-${i}`}
              aria-hidden="true"
              className="inline-flex h-10 w-14 items-center justify-center rounded-pill border border-dashed border-ink/20"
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
          <span className="display text-[26px] text-accent">{answer}</span>
        </p>
      ) : null}

      <p role="alert" className="-mt-2 min-h-5 text-center text-[14px] text-ink">
        {shown ? copy.wordsprint.bad[shown] : ''}
      </p>

      {guesses !== null ? (
        <div className="flex items-center gap-2" aria-hidden="true">
          {Array.from({ length: SPRINT_GUESSES }, (_, i) => (
            <span
              key={i}
              className={cx(
                'size-2 rounded-full border border-ink/30 transition-colors duration-200',
                i < mine.length && 'bg-ink/30',
              )}
            />
          ))}
        </div>
      ) : null}

      {mine.length > 0 ? (
        <ul aria-label={copy.wordsprint.guesses} className="flex w-full flex-col gap-2">
          {ranked.map(({ g, i }) => (
            <motion.li
              key={g.word}
              layout="position"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reveal}
              className="relative flex h-11 items-center justify-between gap-3 overflow-hidden rounded-md border border-hairline bg-surface px-4"
            >
              <motion.span
                aria-hidden="true"
                initial={{ width: 0 }}
                animate={{ width: `${g.score}%` }}
                transition={reveal}
                className={cx(
                  'absolute inset-y-0 left-0',
                  g.score === 100 ? 'bg-accent/35' : 'bg-accent/20',
                )}
              />
              <span className="relative flex min-w-0 items-center gap-2 text-[15px] text-ink">
                {i === latest && open ? (
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />
                ) : null}
                <span className="truncate">{g.word}</span>
              </span>
              <span className="relative shrink-0 font-mono text-[14px] font-medium tabular-nums text-ink">
                {g.score}%
              </span>
            </motion.li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
