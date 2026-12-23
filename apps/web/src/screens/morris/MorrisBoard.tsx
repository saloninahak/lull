import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'motion/react';
import { MILLS, POINTS, type MorrisState, type PlayerColor } from '@lull/game-logic';
import { Disc, PieceGlint, StickerShadow, useSvgId } from '../../components/pieces';
import { copy } from '../../copy';
import { breathe, drawIn, flick, HOP, hopTiming, settle, slap, stroke } from '../../lib/motion';
import { penLine, seeded, seedOf } from '../../lib/pencil';
import { isKeyboardFocus, useRoving } from '../../lib/roving';
import { play } from '../../lib/sound';

/** spacing of the 7x7 grid the 24 points sit on, in board units */
const G = 50;
const W = 6 * G + 60;
/** units per css pixel at a typical phone size, to keep strokes even */
const k = W / 340;
/** a piece: the sticker, its white border included */
const PIECE = 16 * k;

const at = (p: number) => {
  const [x, y] = POINTS[p]!;
  return [x * G, y * G] as const;
};

/** standard morris names: columns a to g, rows 1 to 7 from the bottom */
const spotName = (p: number) => {
  const [x, y] = POINTS[p]!;
  return `${'abcdefg'[x]}${7 - y}`;
};

/**
 * the board in the order a hand draws it: the three squares from the outside in, one
 * side at a time, then the four lines that join them at the middles. each is a pencil
 * stroke, a touch off where it was aimed, the same on every screen.
 */
const BOARD: string[] = (() => {
  const rand = seeded(seedOf('morris:board'));
  const opts = { shake: 1.1, bow: 2.2, reach: 1.6 };
  const out: string[] = [];
  for (const ring of [0, 1, 2]) {
    const a = ring * G;
    const b = (6 - ring) * G;
    const corners: Array<readonly [number, number]> = [
      [a, a],
      [b, a],
      [b, b],
      [a, b],
    ];
    corners.forEach((from, i) => out.push(penLine(rand, from, corners[(i + 1) % 4]!, opts)));
  }
  out.push(penLine(rand, [3 * G, 0], [3 * G, 2 * G], opts));
  out.push(penLine(rand, [3 * G, 4 * G], [3 * G, 6 * G], opts));
  out.push(penLine(rand, [0, 3 * G], [2 * G, 3 * G], opts));
  out.push(penLine(rand, [4 * G, 3 * G], [6 * G, 3 * G], opts));
  return out;
})();

type Seat = { name: string; color: PlayerColor };

type BoardProps = {
  state: MorrisState;
  seats: readonly [Seat, Seat];
  round: number;
  selected: number | null;
  targets: ReadonlySet<number>;
  removable: ReadonlySet<number>;
  inert: boolean;
  onPoint: (p: number, el: Element) => void;
  onCancel: () => void;
};

const roving = POINTS.map(([x, y]) => [x, y] as const);

/**
 * how a piece leaves: instantly when it slid away (it is already on its new point),
 * and peeled off when it is taken: it lifts and turns, then shrinks away.
 */
const pieceVariants: Variants = {
  gone: (how: 'moved' | 'removed') =>
    how === 'moved'
      ? { opacity: 0, transition: { duration: 0 } }
      : {
          opacity: [1, 1, 0],
          scale: [1, 1.22, 0.4],
          rotate: [0, 12, 18],
          y: [0, -7 * k, -4 * k],
          transition: { duration: 0.42, times: [0, 0.4, 1], ease: 'easeOut' },
        },
};

/** a mill, in seconds from the move that made it: the line is drawn, then its pieces hop */
const MILL_LINE_AT = 0.2;
const MILL_HOP_AT = 0.45;
/** the end: the winner's pieces hop across the board */
const WIN_HOP_AT = 0.5;

/**
 * the pencil: a wooden tick for a piece put down or slid along, a chime for a mill, and a
 * soft rub as a piece is taken off. the board makes them, so a room hears the other player.
 */
function useBoardSounds(state: MorrisState) {
  const before = useRef(state.last);
  useEffect(() => {
    const prev = before.current;
    before.current = state.last;
    const last = state.last;
    if (!last || last === prev) return;
    if (last.kind === 'remove') return play('erase');
    play(last.mills.length > 0 ? 'chime' : 'tick');
  }, [state.last]);
}

/**
 * three squares joined at the middles, drawn in pencil (readme 7.4). pieces are stickers:
 * they slap down when placed, lift and set down again when they move, and are peeled off
 * when taken. the piece you pick up stays lifted and breathes, the points it can go to
 * breathe too, and a piece you may take has a ring that does. a mill is drawn through
 * in its player's color and its three pieces hop and catch the light.
 */
export function MorrisBoard({
  state,
  seats,
  round,
  selected,
  targets,
  removable,
  inert,
  onPoint,
  onCancel,
}: BoardProps) {
  const reduce = useReducedMotion();
  const shadow = useSvgId('morris-shadow');
  const { onKeyDown, itemProps } = useRoving(roving);
  const [focused, setFocused] = useState<number | null>(null);
  useBoardSounds(state);

  const last = state.last;
  // only what the latest move did animates. a board joined mid-game, or stepped back by an
  // undo, just sits.
  const [seen, setSeen] = useState(last);
  const [fresh, setFresh] = useState(false);
  if (seen !== last) {
    setSeen(last);
    setFresh(last !== null);
  }
  const live = fresh ? last : null;

  const newMills = live && live.kind !== 'remove' ? live.mills : [];
  const newMillKeys = new Set(newMills.map((m) => `${m.join('-')}:${live!.seat}`));
  // a piece in a new mill: when it hops, in turn along the mill
  const millHop = new Map<number, number>();
  newMills.forEach((m) => m.forEach((p, i) => millHop.set(p, MILL_HOP_AT + i * 0.07)));

  // every mill standing right now gets a faint line; a new one draws in
  const standing = useMemo(
    () =>
      MILLS.flatMap((m) => {
        const owner = state.board[m[0]];
        if (owner === null || owner === undefined) return [];
        return m.every((p) => state.board[p] === owner)
          ? [{ key: `${m.join('-')}:${owner}`, mill: m, owner }]
          : [];
      }),
    [state.board],
  );
  const millPaths = useMemo(
    () =>
      new Map(
        standing.map(({ key, mill }) => {
          const [x1, y1] = at(mill[0]);
          const [x2, y2] = at(mill[2]);
          const opts = { shake: 1, bow: 2.4, reach: 3 };
          return [key, penLine(seeded(seedOf(`morris:mill:${key}`)), [x1, y1], [x2, y2], opts)];
        }),
      ),
    [standing],
  );

  // the end: whoever is left with pieces on the board wins, and theirs hop in a wave
  const winning =
    state.winner === null ? [] : state.board.flatMap((o, p) => (o === state.winner ? [p] : []));

  const exitHow = last?.kind === 'move' ? 'moved' : 'removed';

  const onItemKey = (p: number) => (ev: KeyboardEvent) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      onPoint(p, ev.currentTarget);
    }
    if (ev.key === 'Escape') onCancel();
  };

  return (
    <svg
      viewBox={`-30 -30 ${W} ${W}`}
      className="aspect-square w-[min(calc(100vw_-_48px),calc(100dvh_-_440px),420px)] min-w-[264px] touch-manipulation overflow-visible select-none"
      role="group"
      aria-label={copy.play.board}
    >
      <StickerShadow id={shadow} unit={k} />

      <g
        key={round}
        aria-hidden="true"
        fill="none"
        className="stroke-faint"
        strokeWidth={1.4 * k}
        strokeLinecap="round"
      >
        {BOARD.map((d, i) => (
          <motion.path key={d} d={d} {...drawIn(reduce, stroke(0.16, i * 0.04))} />
        ))}
      </g>

      {/* standing mills, drawn through in pencil */}
      <g aria-hidden="true" fill="none" strokeLinecap="round">
        {standing.map(({ key, owner }) => {
          const isNew = newMillKeys.has(key);
          return (
            <motion.path
              key={`${round}-${key}`}
              d={millPaths.get(key)}
              stroke={`var(--${seats[owner].color})`}
              strokeWidth={2.6 * k}
              initial={isNew ? (reduce ? { opacity: 0 } : { pathLength: 0, opacity: 0 }) : false}
              animate={{ pathLength: 1, opacity: isNew ? [0, 0.9, 0.45] : 0.45 }}
              transition={{
                pathLength: flick(0.36, MILL_LINE_AT),
                opacity: { duration: 0.7, delay: MILL_LINE_AT, times: [0, 0.4, 1] },
              }}
            />
          );
        })}
      </g>

      {/* the points themselves */}
      <g aria-hidden="true" className="fill-muted">
        {POINTS.map((_, p) => {
          const [x, y] = at(p);
          return <circle key={p} cx={x} cy={y} r={3 * k} />;
        })}
      </g>

      {/* where the selected piece may go: soft dots that breathe, inviting the tap */}
      <g aria-hidden="true" className="pointer-events-none">
        <AnimatePresence>
          {[...targets].map((p) => {
            const [x, y] = at(p);
            return (
              <g key={p} transform={`translate(${x} ${y})`}>
                <motion.circle
                  r={7 * k}
                  fill="var(--accent)"
                  initial={{ opacity: 0, scale: 0.4 }}
                  animate={{ opacity: 0.4, scale: reduce ? 1 : [1, 1.18, 1] }}
                  exit={{ opacity: 0, transition: { duration: 0.14 } }}
                  transition={{ opacity: { duration: 0.18 }, scale: breathe }}
                />
              </g>
            );
          })}
        </AnimatePresence>
      </g>

      {/* pieces */}
      <g aria-hidden="true" className="pointer-events-none">
        <AnimatePresence custom={exitHow}>
          {state.board.map((owner, p) => {
            if (owner === null) return null;
            const [x, y] = at(p);
            const placed = live?.kind === 'place' && live.to === p;
            const moved = live?.kind === 'move' && live.to === p;
            const from = moved ? at(live.from) : null;
            const wave = winning.indexOf(p);
            const hopAt = wave >= 0 ? WIN_HOP_AT + wave * 0.07 : (millHop.get(p) ?? null);
            return (
              <g key={`${round}-${p}`} transform={`translate(${x} ${y})`}>
                <motion.g
                  custom={exitHow}
                  variants={pieceVariants}
                  exit="gone"
                  style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                >
                  <PieceAt
                    color={seats[owner].color}
                    hollow={owner === 1}
                    placed={placed}
                    from={from ? [from[0] - x, from[1] - y] : null}
                    lifted={selected === p}
                    hopAt={hopAt}
                    glint={millHop.has(p) || (wave >= 0 && wave < 9)}
                    shadow={shadow}
                  />
                </motion.g>
              </g>
            );
          })}
        </AnimatePresence>
      </g>

      {/* rings: selected, removable, keyboard focus */}
      <g aria-hidden="true" fill="none" className="pointer-events-none">
        {selected !== null ? (
          <Ring p={selected} r={22 * k} className="stroke-ink" opacity={0.45} width={1.5 * k} />
        ) : null}
        {[...removable].map((p) => {
          const [x, y] = at(p);
          return (
            <g key={p} transform={`translate(${x} ${y})`}>
              <motion.circle
                r={22 * k}
                stroke="var(--accent)"
                strokeWidth={1.6 * k}
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.75, scale: reduce ? 1 : [1, 1.1, 1] }}
                transition={{ opacity: { duration: 0.2 }, scale: breathe }}
              />
            </g>
          );
        })}
        {focused !== null ? (
          <Ring p={focused} r={26 * k} stroke="var(--accent)" opacity={1} width={2 * k} />
        ) : null}
      </g>

      {/* tap areas, about 45px wide on a phone */}
      <g onKeyDown={onKeyDown}>
        {POINTS.map((_, p) => {
          const [x, y] = at(p);
          const owner = state.board[p];
          const item = itemProps(p);
          const hint =
            selected === p
              ? copy.morris.hints.selected
              : targets.has(p)
                ? copy.morris.hints.target
                : removable.has(p)
                  ? copy.morris.hints.removable
                  : null;
          return (
            <circle
              key={p}
              cx={x}
              cy={y}
              r={24}
              role="button"
              aria-label={copy.morris.point(
                spotName(p),
                owner === null || owner === undefined ? null : seats[owner].name,
                hint,
              )}
              aria-disabled={inert}
              tabIndex={item.tabIndex}
              ref={item.ref}
              fill="transparent"
              className={inert ? 'outline-none' : 'cursor-pointer outline-none'}
              onClick={(ev) => onPoint(p, ev.currentTarget)}
              onKeyDown={onItemKey(p)}
              onFocus={(ev) => {
                item.onFocus();
                if (isKeyboardFocus(ev.currentTarget)) setFocused(p);
              }}
              onBlur={() => setFocused((f) => (f === p ? null : f))}
            />
          );
        })}
      </g>
    </svg>
  );
}

type PieceProps = {
  color: PlayerColor;
  /** the second player's has a hollow center, so color is not the only signal */
  hollow: boolean;
  /** just put down: it slaps on from a little above */
  placed: boolean;
  /** just slid here: where it came from, relative to here */
  from: readonly [number, number] | null;
  /** picked up, waiting to be moved */
  lifted: boolean;
  /** in a new mill or the winner's wave: when to hop */
  hopAt: number | null;
  glint: boolean;
  shadow: string;
};

const REST = { scale: 1, y: 0 };
const HELD = { scale: [1.14, 1.2, 1.14], y: -3 * k };

/** one piece on its point: put down, slid along, held, hopping */
function PieceAt({ color, hollow, placed, from, lifted, hopAt, glint, shadow }: PieceProps) {
  // decided as the piece arrives, so a later render never sets it moving again
  const [arrive] = useState(() =>
    placed
      ? { initial: { opacity: 0, scale: 1.35, y: -9 * k }, scale: 1 }
      : from
        ? { initial: { x: from[0], y: from[1], scale: 1.16 }, scale: 1 }
        : null,
  );
  return (
    <motion.g
      initial={arrive ? arrive.initial : false}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      transition={{ ...slap, opacity: { duration: 0.12 } }}
    >
      <motion.g
        animate={hopAt !== null ? HOP : lifted ? HELD : REST}
        transition={hopAt !== null ? hopTiming(0, hopAt) : lifted ? breathe : settle}
      >
        <Disc r={PIECE} color={`var(--${color})`} hollow={hollow} shadow={shadow} />
        {glint && hopAt !== null ? (
          <PieceGlint clip={<circle r={PIECE} />} size={PIECE} delay={hopAt + 0.1} />
        ) : null}
      </motion.g>
    </motion.g>
  );
}

function Ring({
  p,
  r,
  width,
  opacity,
  stroke: color,
  className,
}: {
  p: number;
  r: number;
  width: number;
  opacity: number;
  stroke?: string;
  className?: string;
}) {
  const [x, y] = at(p);
  return (
    <circle
      cx={x}
      cy={y}
      r={r}
      stroke={color}
      strokeWidth={width}
      opacity={opacity}
      className={className}
    />
  );
}
