import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CHAIN_WORD_MAX, CHAIN_WORD_MIN, cleanWord, type WordChainState } from '@lull/game-logic';
import { LetterTile } from '../../components/LetterTile';
import { PillButton } from '../../components/PillButton';
import { TextField } from '../../components/TextField';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { drawIn, slap, stroke } from '../../lib/motion';
import { nudge } from '../../lib/nudge';
import { penLine, seeded, seedOf } from '../../lib/pencil';
import { play } from '../../lib/sound';
import { ClockLine, OnlineFrame, useNames, type RoomGameProps } from '../rooms/OnlineFrame';

/**
 * the chain stays on one line, so a new word can come in from the right and push the
 * rest along: as many of the newest words as fit across a phone, six at most.
 */
const CHAIN_MAX = 6;
const CHAIN_PX = 316;
/** geist mono is 0.6em a letter, at 13px */
const LETTER_PX = 7.8;
/** a tag's padding and border */
const TAG_PX = 18;
/** the pencil link before a tag, with the gaps either side of it */
const LINK_PX = 20;

/** where the part of the chain that fits on the line starts */
function chainStart(words: WordChainState['words']): number {
  let used = 0;
  let from = words.length;
  while (from > 0 && words.length - from < CHAIN_MAX) {
    const i = from - 1;
    const cost = words[i]!.word.length * LETTER_PX + TAG_PX + (i > 0 ? LINK_PX : 0);
    // the newest word is always there, however long
    if (from < words.length && used + cost > CHAIN_PX) break;
    used += cost;
    from = i;
  }
  return from;
}

/** the first link on the line trails off toward the words before it */
const TRAIL: CSSProperties = {
  maskImage: 'linear-gradient(to right, transparent, black)',
  WebkitMaskImage: 'linear-gradient(to right, transparent, black)',
};

/** what's wrong with a word before it goes anywhere, or null */
function check(state: WordChainState, word: string): string | null {
  if (word.length < CHAIN_WORD_MIN || word.length > CHAIN_WORD_MAX || !/^[a-z]+$/.test(word)) {
    return 'bad-word';
  }
  if (word[0] !== state.letter) return 'wrong-letter';
  if (state.words.some((w) => w.word === word)) return 'used';
  return null;
}

/**
 * word chain. one big letter to start from, a quiet clock, and the chain
 * so far underneath. there's no dictionary: the room keeps itself honest.
 */
export default function WordChainRoom(props: RoomGameProps) {
  const { room, send, offset, refusal } = props;
  const match = room.match!;
  const state = match.view as WordChainState;
  const nameOf = useNames(room);
  const [word, setWord] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // refusals from before this screen, or already read, stay quiet
  const [seen, setSeen] = useState(refusal?.n ?? 0);
  const input = useRef<HTMLInputElement>(null);
  const fromServer =
    refusal && refusal.n !== seen && refusal.error in copy.wordchain.bad ? refusal.error : null;
  const shown = problem ?? fromServer;

  const playing = state.alive.includes(room.you);
  const myTurn = !match.status.over && state.turn === room.you;

  // the field is ready the moment it's your go
  useEffect(() => {
    if (myTurn) input.current?.focus();
  }, [myTurn]);

  // a word set down on the chain, whoever said it, so the whole room hears it land
  const count = state.words.length;
  const before = useRef(count);
  useEffect(() => {
    const prev = before.current;
    before.current = count;
    if (count > prev) play('stamp');
  }, [count]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!myTurn) return nudge(input.current);
    const clean = cleanWord(word);
    const wrong = check(state, clean);
    if (wrong) {
      setProblem(wrong);
      nudge(input.current);
      return;
    }
    send({ t: 'move', move: { type: 'word', word: clean } });
    setWord('');
    setProblem(null);
    setSeen(refusal?.n ?? 0);
  };

  const lineText = myTurn
    ? copy.room.yourTurn
    : !room.match!.players.includes(room.you)
      ? copy.room.watchingRound
      : !playing
        ? copy.wordchain.youreOut
        : copy.room.thinking(nameOf(state.turn));

  const start = chainStart(state.words);
  const recent = state.words.slice(start);
  const outOf = (id: string) => state.out.some((o) => o.id === id);

  return (
    <OnlineFrame
      {...props}
      line={<ClockLine text={lineText} deadline={state.deadline} offset={offset} />}
      below={<p className="meta">{copy.wordchain.wordCount(state.words.length)}</p>}
      score={(id) => state.words.filter((w) => w.by === id).length}
      caption={(id) =>
        outOf(id) ? copy.wordchain.out : String(state.words.filter((w) => w.by === id).length)
      }
      captionLabel={(id, name) =>
        outOf(id)
          ? `${name}, ${copy.wordchain.out}`
          : copy.wordchain.saidBy(name, state.words.filter((w) => w.by === id).length)
      }
    >
      <div className="flex w-full max-w-[360px] flex-col items-center">
        <p className="meta">{copy.wordchain.startsWith}</p>
        <div
          className="relative mt-2 flex h-[100px] items-center justify-center"
          aria-live="polite"
        >
          <LetterTile letter={state.letter} turn={state.words.length} />
        </div>

        {/* the chain: each word a small paper tag, joined to the one before in pencil */}
        <ol
          aria-label={copy.wordchain.chain}
          className="mt-5 flex min-h-8 max-w-full items-center justify-center font-mono text-[13px]"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {recent.map((w, i) => {
              const at = start + i;
              const newest = at === state.words.length - 1;
              const tilt = (seeded(seedOf(`chain:${at}:${w.word}`))() * 2 - 1) * 3.5;
              return (
                <motion.li
                  key={`${at}-${w.word}`}
                  layout
                  // the new word lands from the right; the rest move along to make room
                  initial={{ opacity: 0, x: 44, rotate: 12, scale: 1.2 }}
                  animate={{ opacity: 1, x: 0, rotate: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -16, scale: 0.9, transition: { duration: 0.18 } }}
                  transition={{ ...slap, opacity: { duration: 0.14 } }}
                  className="flex shrink-0 items-center"
                  title={nameOf(w.by)}
                >
                  {at > 0 ? <ChainLink at={at} fresh={newest} trail={i === 0} /> : null}
                  <span
                    className={cx(
                      'block rounded-sm border border-hairline bg-surface px-2 py-0.5 shadow-calm',
                      newest ? 'text-ink' : 'text-muted',
                    )}
                    style={{ rotate: `${tilt}deg` }}
                  >
                    {w.word.slice(0, -1)}
                    <span className={newest ? 'text-accent' : undefined}>{w.word.slice(-1)}</span>
                  </span>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>

        {playing ? (
          <form onSubmit={submit} className="mt-8 flex w-full flex-col items-stretch gap-3">
            <TextField
              ref={input}
              label={copy.wordchain.yourWord}
              placeholder={myTurn ? copy.wordchain.placeholder(state.letter) : copy.wordchain.wait}
              value={word}
              onChange={(e) => {
                setWord(e.target.value);
                setProblem(null);
                setSeen(refusal?.n ?? 0);
              }}
              maxLength={CHAIN_WORD_MAX}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="send"
              disabled={!myTurn}
              hint={shown ? copy.wordchain.bad[shown] : undefined}
            />
            <PillButton type="submit" disabled={!myTurn || !word.trim()}>
              {copy.wordchain.send}
            </PillButton>
          </form>
        ) : null}
      </div>
    </OnlineFrame>
  );
}

/**
 * the short pencil line joining a word to the one before. the newest draws itself
 * once its tag has landed. the first on the line trails off to the words before it.
 */
function ChainLink({ at, fresh, trail }: { at: number; fresh: boolean; trail: boolean }) {
  const reduce = useReducedMotion();
  const d = useMemo(
    () =>
      penLine(seeded(seedOf(`chain:link:${at}`)), [1.5, 6.5], [14.5, 5.5], {
        shake: 0.6,
        bow: 1.4,
      }),
    [at],
  );
  const line = { d, fill: 'none', strokeWidth: 1.4, strokeLinecap: 'round' as const };
  return (
    <svg
      viewBox="0 0 16 12"
      aria-hidden="true"
      focusable="false"
      className="mx-0.5 h-3 w-4 shrink-0 overflow-visible stroke-faint"
      style={trail ? TRAIL : undefined}
    >
      {fresh ? (
        <motion.path {...line} {...drawIn(reduce, stroke(0.2, 0.18))} />
      ) : (
        <path {...line} />
      )}
    </svg>
  );
}
