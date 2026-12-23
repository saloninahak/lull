import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  closesTriangle,
  SIM_EDGES,
  SIM_POINTS,
  simEdge,
  type PlayerColor,
  type SimSeat,
  type SimState,
} from '@lull/game-logic';
import { Disc, StickerShadow, useSvgId } from '../../components/pieces';
import { copy } from '../../copy';
import { cx } from '../../lib/cx';
import { breathe, drawIn, HOP, hopTiming, settle, slap, stroke } from '../../lib/motion';
import { penHatch, penLine, seeded, seedOf } from '../../lib/pencil';
import { isKeyboardFocus, useRoving } from '../../lib/roving';
import { play } from '../../lib/sound';

/** six dots on a circle, in a 300-unit square */
const UNITS = 300;
const R = 112;
const C = UNITS / 2;
const POINTS = Array.from({ length: SIM_POINTS }, (_, i) => {
  const a = ((-90 + i * 60) * Math.PI) / 180;
  return [C + R * Math.cos(a), C + R * Math.sin(a)] as const;
});
/** for arrow keys, in the same layout */
const ROVING = POINTS.map(([x, y]) => [x / 100, y / 100] as const);
/** about how many units make a css pixel, at the board's usual size */
const UNIT = UNITS / 340;

/** a dot is a small sticker: an ink face about the size the plain dot was, in a white edge */
const DOT = 8.6;
const DOT_EDGE = 2.2;

/** a line by hand: the ends land a touch off the dots and it bows a hair */
const PEN = { shake: 1.2, bow: 3.4, reach: 1.5 };

/** pencil shading, slanted the way a right hand shades */
const HATCH_ANGLE = -35;
const DANGER_GAP = 7;
const LOST_GAP = 6;

/** a line, in seconds from the moment it appears: it draws itself, and its two dots pop as it lands */
const DRAW_TIME = 0.22;
const POP_AT = 0.17;
/** the end, in seconds from the last line: the triangle is shaded in stroke by stroke, and its corners hop */
const SHADE_AT = 0.32;
const SHADE_STEP = 0.032;
const HOP_AT = 0.55;

/** the tap areas stay straight: a wide stroke along each line */
const lineOf = (edge: number) => {
  const [p, q] = SIM_EDGES[edge]!;
  const [x1, y1] = POINTS[p]!;
  const [x2, y2] = POINTS[q]!;
  return `M ${x1} ${y1} L ${x2} ${y2}`;
};
const triangleOf = (t: readonly number[]) =>
  `M ${t.map((p) => POINTS[p]!.join(' ')).join(' L ')} Z`;

/**
 * pencil shading over a triangle, clipped to it later. the strokes that would miss it
 * altogether are left out, so shading drawn stroke by stroke never pauses on nothing.
 */
function hatchOf(seed: number, t: readonly number[], gap: number): string[] {
  const corners = t.map((p) => POINTS[p]!);
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  const mx = (box[0] + box[2]) / 2;
  const my = (box[1] + box[3]) / 2;
  // the strokes run along the slant and are spaced across it: measure everything across it
  const a = (HATCH_ANGLE * Math.PI) / 180;
  const across = (x: number, y: number) => -(x - mx) * Math.sin(a) + (y - my) * Math.cos(a);
  const spans = corners.map(([x, y]) => across(x, y));
  const lo = Math.min(...spans);
  const hi = Math.max(...spans);
  return penHatch(seed, box, gap, HATCH_ANGLE).filter((d) => {
    const ends = /^M (\S+) (\S+) Q \S+ \S+ (\S+) (\S+)$/.exec(d);
    if (!ends) return true;
    const s = across(
      (Number(ends[1]) + Number(ends[3])) / 2,
      (Number(ends[2]) + Number(ends[4])) / 2,
    );
    return s > lo && s < hi;
  });
}

type BoardProps = {
  state: SimState;
  /** the two players' colors, in seat order */
  colors: readonly [PlayerColor, PlayerColor];
  /** changes on every fresh game */
  round: number;
  /** whoever may draw now, or null when this pc can't */
  mover: SimSeat | null;
  onEdge: (edge: number, el: Element | null) => void;
};

/**
 * the pencil: a scratch for each line that appears, whoever drew it, so a room hears the
 * other player too. a long stroke as the losing triangle is shaded in.
 */
function useBoardSounds(count: number, closed: boolean) {
  const before = useRef(count);
  useEffect(() => {
    const prev = before.current;
    before.current = count;
    if (count > prev) play('line');
  }, [count]);

  useEffect(() => {
    if (!closed) return;
    const id = window.setTimeout(() => play('strike'), SHADE_AT * 1000);
    return () => window.clearTimeout(id);
  }, [closed]);
}

/**
 * six small dots and the fifteen faint lines between them, sketched in pencil. a drawn
 * line takes its player's color (the second player's is dashed too, so color is never
 * the only signal) and draws itself. the dots are small stickers that pop as a line
 * lands on them. hovering an open line shows it faintly, and if it would close your own
 * triangle, that triangle is shaded in faintly too. the triangle that loses is shaded
 * in its player's color, stroke by stroke, and its corners hop.
 */
export function SimBoard({ state, colors, round, mover, onEdge }: BoardProps) {
  const reduce = useReducedMotion();
  const shadow = useSvgId('sim-shadow');
  const clip = useSvgId('sim-shade');
  const mask = useSvgId('sim-draw');
  const [picked, setPicked] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const { onKeyDown, itemProps } = useRoving(ROVING);
  const over = state.loser !== null;
  const live = mover !== null && !over;

  // every line by hand, the same on every screen in a room. a drawn line and the ghost
  // are the same stroke as the faint line under them, so the pencil goes over its own.
  const paths = useMemo(
    () =>
      SIM_EDGES.map(([p, q], e) =>
        penLine(seeded(seedOf(`sim:line:${round}:${e}`)), POINTS[p]!, POINTS[q]!, PEN),
      ),
    [round],
  );

  // the line just drawn, if one was. lines already there when the board went up and
  // the ones an undo uncovers just sit.
  const count = state.edges.filter((e) => e !== null).length;
  const [drawn, setDrawn] = useState<{ count: number; edge: number | null }>({
    count,
    edge: null,
  });
  if (drawn.count !== count) setDrawn({ count, edge: count > drawn.count ? state.last : null });
  const fresh = drawn.edge;

  const lost = over ? state.triangle : null;
  useBoardSounds(count, lost !== null && fresh !== null);

  const openFrom = (p: number) =>
    SIM_EDGES.some(([x, y], e) => (x === p || y === p) && state.edges[e] === null);

  // the line you're about to draw: a hovered line, or from the picked dot to the hovered one
  const ghost = live && hover !== null && state.edges[hover] === null ? hover : null;
  const danger = useMemo(
    () => (ghost !== null && mover !== null ? closesTriangle(state.edges, ghost, mover) : null),
    [ghost, mover, state.edges],
  );

  const shaded = lost ?? danger;
  const lostHatch = useMemo(
    () => (lost ? hatchOf(seedOf(`sim:lost:${round}:${lost.join('-')}`), lost, LOST_GAP) : []),
    [lost, round],
  );
  const dangerHatch = useMemo(
    () => (danger ? hatchOf(seedOf(`sim:danger:${danger.join('-')}`), danger, DANGER_GAP) : []),
    [danger],
  );

  const tap = (p: number, el: Element | null) => {
    if (!live) return onEdge(-1, el);
    if (picked === null) {
      if (!openFrom(p)) return onEdge(-1, el);
      return setPicked(p);
    }
    if (picked === p) return setPicked(null);
    const edge = simEdge(picked, p);
    setPicked(null);
    setHover(null);
    onEdge(edge, el);
  };

  const onPointKey = (p: number) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tap(p, e.currentTarget);
    } else if (e.key === 'Escape') {
      setPicked(null);
    }
  };

  const strokeFor = (seat: SimSeat) => ({
    stroke: `var(--${colors[seat]})`,
    strokeDasharray: seat === 1 ? '9 6' : undefined,
  });

  return (
    <svg
      viewBox={`0 0 ${UNITS} ${UNITS}`}
      className="aspect-square w-[min(calc(100vw_-_48px),calc(100dvh_-_440px),420px)] min-w-[264px] touch-manipulation overflow-visible select-none"
      role="group"
      aria-label={copy.play.board}
      onPointerLeave={() => setHover(null)}
    >
      <StickerShadow id={shadow} unit={UNIT} />
      <defs>
        {shaded ? (
          <clipPath id={clip}>
            <path d={triangleOf(shaded)} />
          </clipPath>
        ) : null}
        {/*
          a dashed line can't draw itself: drawing in works through the dash pattern. so a
          solid stroke draws itself in a mask instead, and uncovers the dashes as it goes.
        */}
        {fresh !== null && state.edges[fresh] === 1 ? (
          <mask
            id={mask}
            maskUnits="userSpaceOnUse"
            x={-20}
            y={-20}
            width={UNITS + 40}
            height={UNITS + 40}
          >
            <motion.path
              key={`${round}-${fresh}`}
              d={paths[fresh]}
              fill="none"
              stroke="#fff"
              strokeWidth={9}
              strokeLinecap="round"
              {...drawIn(reduce, stroke(DRAW_TIME))}
            />
          </mask>
        ) : null}
      </defs>

      {/* the triangle that lost, shaded in pencil, or the one you'd make, shaded faintly */}
      {lost ? (
        <g
          clipPath={`url(#${clip})`}
          aria-hidden="true"
          className="pointer-events-none"
          fill="none"
          strokeLinecap="round"
          stroke={`var(--${colors[state.loser!]})`}
          strokeWidth={1.8}
          strokeOpacity={0.6}
        >
          {lostHatch.map((d, i) => (
            <motion.path
              key={d}
              d={d}
              {...drawIn(reduce, stroke(0.16, SHADE_AT + i * SHADE_STEP))}
            />
          ))}
        </g>
      ) : danger ? (
        <g
          clipPath={`url(#${clip})`}
          aria-hidden="true"
          className="pointer-events-none stroke-ink"
          fill="none"
          strokeLinecap="round"
          strokeWidth={1.1}
          strokeOpacity={0.3}
        >
          {dangerHatch.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      ) : null}

      {/* every line, faint until someone draws it, sketched in as the board goes up */}
      <g
        aria-hidden="true"
        fill="none"
        strokeLinecap="round"
        className="pointer-events-none stroke-faint"
        strokeWidth={1}
        opacity={0.6}
      >
        {paths.map((d, e) => (
          <motion.path key={e} d={d} {...drawIn(reduce, stroke(0.3, e * 0.025))} />
        ))}
      </g>

      {/* drawn lines. the newest draws itself in. */}
      <g aria-hidden="true" fill="none" strokeLinecap="round" className="pointer-events-none">
        {state.edges.map((seat, e) => {
          if (seat === null) return null;
          const inTriangle = lost !== null && SIM_EDGES[e]!.every((p) => lost.includes(p));
          const props = { d: paths[e], strokeWidth: inTriangle ? 4.5 : 3, ...strokeFor(seat) };
          if (e !== fresh) return <path key={e} {...props} />;
          return seat === 0 ? (
            <motion.path key={`${e}-new`} {...props} {...drawIn(reduce, stroke(DRAW_TIME))} />
          ) : (
            <path key={`${e}-new`} {...props} mask={`url(#${mask})`} />
          );
        })}
      </g>

      {/* the faint ghost of the line you'd draw, exactly as it will be drawn */}
      {ghost !== null && mover !== null ? (
        <path
          d={paths[ghost]}
          fill="none"
          strokeLinecap="round"
          strokeWidth={3}
          opacity={danger ? 0.55 : 0.35}
          className="pointer-events-none"
          aria-hidden="true"
          {...strokeFor(mover)}
        />
      ) : null}

      {/* lines as wide, invisible tap areas. not in the tab order: the dots are. */}
      <g>
        {SIM_EDGES.map(([p, q], e) => {
          const seat = state.edges[e];
          const open = seat === null && live;
          return (
            <path
              key={e}
              d={lineOf(e)}
              role="button"
              tabIndex={-1}
              aria-label={copy.sim.line(p + 1, q + 1, seat == null ? null : copy.sim.owner(seat))}
              aria-disabled={!open}
              fill="none"
              stroke="transparent"
              strokeWidth={16}
              strokeLinecap="round"
              pointerEvents="stroke"
              className={cx('outline-none', open ? 'cursor-pointer' : 'cursor-default')}
              onPointerEnter={() => setHover(open ? e : null)}
              onClick={(ev) => {
                setPicked(null);
                onEdge(open ? e : -1, ev.currentTarget);
              }}
            />
          );
        })}
      </g>

      {/* the dots, with a ring when picked or focused */}
      <g onKeyDown={onKeyDown}>
        {POINTS.map(([x, y], p) => {
          const item = itemProps(p);
          const corner = lost ? lost.indexOf(p) : -1;
          return (
            <g key={p}>
              {picked === p ? (
                <circle
                  cx={x}
                  cy={y}
                  r={15}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              ) : null}
              {focused === p ? (
                <circle
                  cx={x}
                  cy={y}
                  r={19}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth={1.5}
                  opacity={0.8}
                  aria-hidden="true"
                />
              ) : null}
              <SimDot
                x={x}
                y={y}
                picked={picked === p}
                pop={fresh !== null && SIM_EDGES[fresh]!.includes(p) ? `${round}:${fresh}` : null}
                corner={corner >= 0 ? corner : null}
                shadow={shadow}
                reduce={reduce}
              />
              <circle
                cx={x}
                cy={y}
                r={22}
                role="button"
                aria-label={copy.sim.point(p + 1, picked === p)}
                aria-pressed={picked === p}
                aria-disabled={!live}
                tabIndex={item.tabIndex}
                ref={item.ref}
                fill="transparent"
                className={cx('outline-none', live ? 'cursor-pointer' : 'cursor-default')}
                onPointerEnter={() =>
                  setHover(picked !== null && picked !== p ? simEdge(picked, p) : null)
                }
                onClick={(ev) => tap(p, ev.currentTarget)}
                onKeyDown={onPointKey(p)}
                onFocus={(ev) => {
                  item.onFocus();
                  if (isKeyboardFocus(ev.currentTarget)) setFocused(p);
                  if (picked !== null && picked !== p) setHover(simEdge(picked, p));
                }}
                onBlur={() => setFocused((f) => (f === p ? null : f))}
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

const REST = { y: 0, scale: 1 };
const POP = { scale: [1, 1.4, 1] };
const HELD = { scale: [1, 1.08, 1] };

type DotProps = {
  x: number;
  y: number;
  picked: boolean;
  /** set when a line was just drawn to this dot, and different for every line */
  pop: string | null;
  /** a corner of the losing triangle: which one, so the three hop in turn */
  corner: number | null;
  shadow: string;
  reduce: boolean | null;
};

/**
 * a dot: a small sticker with an ink face. it pops as a line lands on it, comes up off
 * the page when picked and breathes while it waits for the second dot, and hops at the
 * end when it is a corner of the losing triangle.
 */
function SimDot({ x, y, picked, pop, corner, shadow, reduce }: DotProps) {
  const held = picked && !reduce;
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true" className="pointer-events-none">
      <motion.g
        animate={corner !== null ? HOP : REST}
        transition={corner !== null ? hopTiming(corner, HOP_AT) : settle}
      >
        {/* a new key for every line, so each one pops it again */}
        <motion.g
          key={pop ?? 'still'}
          animate={pop !== null ? POP : { scale: 1 }}
          transition={{ duration: 0.34, delay: POP_AT, times: [0, 0.35, 1], ease: 'easeOut' }}
        >
          <motion.g animate={{ scale: picked ? 1.25 : 1 }} transition={picked ? slap : settle}>
            <motion.g animate={held ? HELD : { scale: 1 }} transition={held ? breathe : settle}>
              <Disc r={DOT} edge={DOT_EDGE} color="var(--text)" groove={false} shadow={shadow} />
            </motion.g>
          </motion.g>
        </motion.g>
      </motion.g>
    </g>
  );
}
