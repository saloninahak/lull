import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  boxCount,
  dangerBoxes,
  edgeAt,
  edgeCount,
  type DotsState,
  type PlayerColor,
} from '@lull/game-logic';
import { Patch, PieceGlint, StickerShadow, useSvgId } from '../../components/pieces';
import { copy } from '../../copy';
import { drawIn, HOP, hopTiming, slap, stroke } from '../../lib/motion';
import { penLine, seeded, seedOf } from '../../lib/pencil';
import { isKeyboardFocus, useRoving } from '../../lib/roving';
import { play } from '../../lib/sound';

/** spacing between dots in board units */
const S = 60;

/** a line by hand, scaled to the spacing: the ends land a touch off the dots and it bows a hair */
const PEN = { shake: S * 0.014, bow: S * 0.035, reach: S * 0.01 };

/**
 * a move, in seconds from the moment its line appears: the line draws itself and its two
 * dots pop as it lands. a box it closed is pressed on as a sticker, its owner's initial is
 * stamped on it, and a small +1 rises off it.
 */
const LINE_TIME = 0.22;
const POP_AT = 0.17;
const STICK_AT = 0.16;
const STAMP_AT = STICK_AT + 0.16;
const PLUS_AT = STICK_AT + 0.08;

/** the end, in seconds from the last line: the winner's boxes hop, a wave across the board */
const HOP_AT = 0.8;
/** only the first few of them catch the light, to stay light on a phone */
const GLINTS = 8;

/** how far a box's sticker sits off the straight, at most, in degrees */
const TILT = 3;
/** how crooked a box's sticker sits, the way a hand left it. the same on every screen. */
const tiltOf = (round: number, box: number) =>
  (seeded(seedOf(`dots:box:${round}:${box}`))() * 2 - 1) * TILT;

/**
 * the initial is inked a shade darker than its player's color, so it reads on the pale
 * sticker. the sticker stays pale in the dark theme too, so there it is inked darker still.
 */
const STAMP_INK =
  'fill-[color-mix(in_srgb,var(--stamp)_74%,var(--text))] dark:fill-[color-mix(in_srgb,var(--stamp)_55%,var(--bg))]';

type Seat = { name: string; color: PlayerColor };

type BoardProps = {
  state: DotsState;
  seats: readonly Seat[];
  round: number;
  /** in a room, only on your own turn. the ghost line follows it. */
  interactive?: boolean;
  onEdge: (edge: number, el: Element | null) => void;
};

type Geometry = {
  /** the two dots an edge joins */
  ends: Array<readonly [number, number, number, number]>;
  /** the same two dots, by index */
  dots: Array<readonly [number, number]>;
  /** the diamond each edge owns for taps: its two dots and the two box centers */
  hit: string[];
  /** a smaller diamond, drawn as the keyboard focus ring */
  ring: string[];
  /** edge midpoints in dot units, for arrow-key focus */
  mids: Array<readonly [number, number]>;
};

/** a diamond around (mx, my): `along` toward the dots, `across` toward the boxes */
function diamond(kind: 'h' | 'v', mx: number, my: number, along: number, across: number) {
  return kind === 'h'
    ? `${mx - along},${my} ${mx},${my - across} ${mx + along},${my} ${mx},${my + across}`
    : `${mx},${my - along} ${mx - across},${my} ${mx},${my + along} ${mx + across},${my}`;
}

function geometry(size: number): Geometry {
  const ends: Geometry['ends'] = [];
  const dots: Geometry['dots'] = [];
  const hit: string[] = [];
  const ring: string[] = [];
  const mids: Geometry['mids'] = [];
  for (let e = 0; e < edgeCount(size); e++) {
    const { kind, row, col } = edgeAt(size, e);
    const x1 = col * S;
    const y1 = row * S;
    const x2 = kind === 'h' ? x1 + S : x1;
    const y2 = kind === 'h' ? y1 : y1 + S;
    ends.push([x1, y1, x2, y2]);
    const first = row * size + col;
    dots.push([first, kind === 'h' ? first + 1 : first + size]);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    hit.push(diamond(kind, mx, my, S / 2, S / 2));
    ring.push(diamond(kind, mx, my, S * 0.4, S * 0.22));
    mids.push([mx / S, my / S]);
  }
  return { ends, dots, hit, ring, mids };
}

/**
 * the pencil: a scratch for each line that appears, whoever drew it, so a room hears the
 * others too. when the line closed a box, the sticker going on a beat later.
 */
function useBoardSounds(count: number, claimed: number) {
  const before = useRef(count);
  useEffect(() => {
    const prev = before.current;
    before.current = count;
    if (count <= prev) return;
    play('line');
    if (claimed === 0) return;
    const id = window.setTimeout(() => play('stamp'), (STICK_AT + 0.06) * 1000);
    return () => window.clearTimeout(id);
  }, [count, claimed]);
}

/**
 * small dots and pencil lines (readme 7.2). each edge owns a diamond-shaped tap area that
 * is much larger than its visible line (readme 5.4). a line draws itself and its dots pop
 * as it lands. a closed box is a sticker, pressed on a little crooked and stamped with its
 * owner's initial, and at the end the winner's boxes hop across the board.
 */
export function DotsBoard({ state, seats, round, interactive = true, onEdge }: BoardProps) {
  const { size } = state;
  const reduce = useReducedMotion();
  const shadow = useSvgId('dots-shadow');
  const geo = useMemo(() => geometry(size), [size]);
  const { onKeyDown, itemProps } = useRoving(geo.mids);
  const lineRefs = useRef<Array<SVGPathElement | null>>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);

  const over = state.boxes.every((b) => b !== null);
  const danger = new Set(dangerBoxes(state));
  const mover = seats[state.turn];

  // units per css pixel, so strokes stay about the same width at every size
  const W = size * S;
  const k = W / 340;
  // thin pencil lines, small dots
  const lineW = 1.9 * k;
  const dotR = 3.2 * k;
  // a claimed box's sticker sits a little inside its four lines
  const side = S - 15 * k;

  // every line drawn by hand, the same on every screen in a room. the ghost is the same
  // stroke, so the pencil goes over its own outline.
  const paths = useMemo(
    () =>
      geo.ends.map(([x1, y1, x2, y2], e) =>
        penLine(seeded(seedOf(`dots:edge:${round}:${e}`)), [x1, y1], [x2, y2], PEN),
      ),
    [geo, round],
  );

  const color = (seat: number) => `var(--${seats[seat]?.color ?? 'graphite'})`;
  const lastEdge = state.last?.edge ?? null;

  // the line just drawn, if one was. the lines already there when the board went up
  // (joining a room mid-game) and the ones an undo uncovers just sit.
  const count = state.edges.filter((o) => o !== null).length;
  const [drawn, setDrawn] = useState<{ count: number; edge: number | null }>({
    count,
    edge: null,
  });
  if (drawn.count !== count) setDrawn({ count, edge: count > drawn.count ? lastEdge : null });
  const fresh = drawn.edge;
  const claimedNow = new Set(fresh !== null ? (state.last?.claimed ?? []) : []);
  const popping = fresh !== null ? geo.dots[fresh] : undefined;

  useBoardSounds(count, state.last?.claimed.length ?? 0);

  // at the end whoever has the most boxes wins, and theirs hop. everyone level is a draw.
  const top = Math.max(...state.scores);
  const leaders = state.scores.flatMap((s, i) => (s === top ? [i] : []));
  const winners = over && leaders.length < state.players.length ? leaders : [];
  const winning = state.boxes.flatMap((o, b) => (o !== null && winners.includes(o) ? [b] : []));

  const press = (e: number) => onEdge(e, lineRefs.current[e] ?? null);

  const onItemKey = (e: number) => (ev: KeyboardEvent) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      press(e);
    }
  };

  const ghost = over || !interactive ? null : (focused ?? hover);
  const ghostPath = ghost !== null && state.edges[ghost] === null ? paths[ghost] : undefined;

  return (
    <svg
      viewBox={`${-S / 2} ${-S / 2} ${W} ${W}`}
      className="aspect-square w-[min(calc(100vw_-_48px),calc(100dvh_-_440px),420px)] min-w-[264px] touch-manipulation overflow-visible select-none"
      role="group"
      aria-label={copy.play.board}
    >
      <StickerShadow id={shadow} unit={k} />

      {/* boxes: a barely-there tint at three sides, a sticker once claimed */}
      <g aria-hidden="true" className="pointer-events-none">
        {Array.from({ length: boxCount(size) }, (_, b) => {
          const row = Math.floor(b / (size - 1));
          const col = b % (size - 1);
          const x = col * S;
          const y = row * S;
          const owner = state.boxes[b];
          const inset = 5 * k;
          const order = winning.indexOf(b);
          return (
            <g key={b}>
              <rect
                x={x + inset}
                y={y + inset}
                width={S - inset * 2}
                height={S - inset * 2}
                rx={4 * k}
                className="fill-ink transition-opacity duration-500 ease-soft"
                style={{ opacity: owner === null && danger.has(b) ? 0.04 : 0 }}
              />
              {owner !== null && owner !== undefined ? (
                <BoxSticker
                  key={`${round}-${b}`}
                  x={x + S / 2}
                  y={y + S / 2}
                  side={side}
                  k={k}
                  color={color(owner)}
                  mark={seats[owner]?.name ?? ''}
                  tilt={tiltOf(round, b)}
                  shadow={shadow}
                  fresh={claimedNow.has(b)}
                  // the wave runs corner to corner, so the boxes along a diagonal hop together
                  wave={order >= 0 ? row + col : null}
                  glint={order >= 0 && order < GLINTS}
                />
              ) : null}
            </g>
          );
        })}
      </g>

      {/* drawn lines. the newest one keeps its player's color. */}
      <g fill="none" strokeLinecap="round" aria-hidden="true" className="pointer-events-none">
        {state.edges.map((owner, e) => {
          if (owner === null) return null;
          const isLast = e === lastEdge;
          return (
            <motion.path
              key={`${round}-${e}`}
              ref={(el: SVGPathElement | null) => {
                lineRefs.current[e] = el;
              }}
              d={paths[e]}
              strokeWidth={lineW}
              style={{ stroke: isLast ? color(owner) : 'var(--text)', transition: 'stroke 0.4s' }}
              {...drawIn(reduce, stroke(LINE_TIME))}
            />
          );
        })}
      </g>

      {/* the faint ghost of the line you are about to draw, exactly as it will be drawn */}
      {ghostPath && mover ? (
        <path
          aria-hidden="true"
          className="pointer-events-none"
          d={ghostPath}
          fill="none"
          strokeWidth={lineW}
          strokeLinecap="round"
          style={{ stroke: `var(--${mover.color})` }}
          opacity={focused !== null ? 0.5 : 0.3}
        />
      ) : null}

      {/* dots on top of the lines. the two a new line joins give one small pop as it lands. */}
      <g className="pointer-events-none fill-ink" aria-hidden="true">
        {Array.from({ length: size * size }, (_, i) => {
          const cx = (i % size) * S;
          const cy = Math.floor(i / size) * S;
          return popping?.includes(i) ? (
            <g key={`pop-${round}-${fresh}-${i}`} transform={`translate(${cx} ${cy})`}>
              <motion.circle
                r={dotR}
                animate={{ scale: [1, 1.6, 1] }}
                transition={{ duration: 0.32, delay: POP_AT, times: [0, 0.35, 1], ease: 'easeOut' }}
              />
            </g>
          ) : (
            <circle key={i} cx={cx} cy={cy} r={dotR} />
          );
        })}
      </g>

      {/* a small +1 rises off each box just taken, in its new owner's color */}
      <g aria-hidden="true" className="pointer-events-none font-mono" fontSize={S * 0.2}>
        {[...claimedNow].map((b) => {
          const owner = state.boxes[b];
          if (owner === null || owner === undefined) return null;
          const x = (b % (size - 1)) * S + S / 2;
          const y = Math.floor(b / (size - 1)) * S + S / 2;
          return (
            <g key={`plus-${round}-${count}-${b}`} transform={`translate(${x} ${y - S * 0.1})`}>
              <motion.text
                textAnchor="middle"
                dominantBaseline="central"
                fontWeight={500}
                fill={color(owner)}
                initial={{ opacity: 0, y: 0, scale: 0.7 }}
                animate={{ opacity: [0, 1, 1, 0], y: -S * 0.42, scale: 1 }}
                transition={{
                  y: { duration: 1.1, delay: PLUS_AT, ease: [0.22, 1, 0.36, 1] },
                  scale: { ...slap, delay: PLUS_AT },
                  opacity: { duration: 1.25, delay: PLUS_AT, times: [0, 0.12, 0.65, 1] },
                }}
              >
                +1
              </motion.text>
            </g>
          );
        })}
      </g>

      {/* tap areas, one diamond per edge */}
      <g onKeyDown={onKeyDown}>
        {geo.hit.map((points, e) => {
          const owner = state.edges[e] ?? null;
          const { kind, row, col } = edgeAt(size, e);
          const roving = itemProps(e);
          return (
            <polygon
              key={e}
              points={points}
              role="button"
              aria-label={copy.dots.edge(
                kind,
                row,
                col,
                owner === null ? null : (seats[owner]?.name ?? null),
              )}
              aria-disabled={over || owner !== null}
              tabIndex={roving.tabIndex}
              ref={roving.ref}
              fill="transparent"
              className={owner === null && !over ? 'cursor-pointer outline-none' : 'outline-none'}
              onClick={() => press(e)}
              onKeyDown={onItemKey(e)}
              onPointerEnter={(ev) => ev.pointerType === 'mouse' && setHover(e)}
              onPointerLeave={() => setHover((h) => (h === e ? null : h))}
              onFocus={(ev) => {
                roving.onFocus();
                if (isKeyboardFocus(ev.currentTarget)) setFocused(e);
              }}
              onBlur={() => setFocused((f) => (f === e ? null : f))}
            />
          );
        })}
      </g>

      {/* keyboard focus, in the accent */}
      {focused !== null ? (
        <polygon
          aria-hidden="true"
          points={geo.ring[focused]}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={1.75 * k}
          strokeLinejoin="round"
          className="pointer-events-none"
        />
      ) : null}
    </svg>
  );
}

type StickerProps = {
  /** the box's center */
  x: number;
  y: number;
  side: number;
  /** units per css pixel */
  k: number;
  color: string;
  /** printed on it like a stamp: its owner's initial */
  mark: string;
  tilt: number;
  shadow: string;
  /** just taken: it is pressed on, then stamped */
  fresh: boolean;
  /** in the winner's wave at the end: how far along it, or null */
  wave: number | null;
  /** catches the light as it hops */
  glint: boolean;
};

/**
 * a claimed box: a sticker in a soft tint of its owner's color, pressed on a little
 * crooked with a small overshoot, then stamped with their initial. at the end the
 * winner's hop, and the first few catch the light.
 */
function BoxSticker({
  x,
  y,
  side,
  k,
  color,
  mark,
  tilt,
  shadow,
  fresh,
  wave,
  glint,
}: StickerProps) {
  const half = side / 2;
  const rx = 6 * k;
  const hop = wave !== null ? hopTiming(wave, HOP_AT) : null;
  const still = { duration: 0.2 };
  return (
    <g transform={`translate(${x} ${y})`} style={{ '--stamp': color } as CSSProperties}>
      {/* the hop carries the glint with it. only the sticker inside it grows, so it grows from its middle. */}
      <motion.g animate={{ y: hop ? HOP.y : 0 }} transition={hop ?? still}>
        {/* pressed on: it comes down from a little above the page, turning into its tilt */}
        <motion.g
          initial={fresh ? { opacity: 0, scale: 1.4, rotate: tilt - 9 } : false}
          animate={{ opacity: 1, scale: 1, rotate: tilt }}
          transition={{ ...slap, delay: STICK_AT, opacity: { duration: 0.1, delay: STICK_AT } }}
        >
          <motion.g animate={{ scale: hop ? HOP.scale : 1 }} transition={hop ?? still}>
            <Patch
              w={side}
              h={side}
              rx={rx}
              color={color}
              tint={0.24}
              edge={3.2 * k}
              shadow={shadow}
            >
              <motion.text
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={Array.from(mark).length > 1 ? S * 0.22 : S * 0.38}
                fontWeight={500}
                className={`font-mono ${STAMP_INK}`}
                initial={fresh ? { opacity: 0, scale: 1.35 } : false}
                animate={{ opacity: 0.92, scale: 1 }}
                transition={{
                  ...slap,
                  delay: STAMP_AT,
                  opacity: { duration: 0.08, delay: STAMP_AT },
                }}
              >
                {mark}
              </motion.text>
            </Patch>
          </motion.g>
        </motion.g>
        {glint && wave !== null ? (
          <PieceGlint
            clip={
              <rect
                x={-half}
                y={-half}
                width={side}
                height={side}
                rx={rx}
                transform={`rotate(${tilt})`}
              />
            }
            size={half}
            delay={HOP_AT + wave * 0.07 + 0.12}
          />
        ) : null}
      </motion.g>
    </g>
  );
}
