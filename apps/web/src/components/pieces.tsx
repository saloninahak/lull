import { useId, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';

/**
 * the pieces the boards are played with, drawn as die-cut stickers, the same as the
 * rock paper scissors photos: a white border, a hairline just outside it, and a soft
 * shadow that follows the shape (styles/index.css has the colors). everything here is
 * svg, centered on 0 0, so a board places a piece with a translate and moves it with motion.
 */

/** an id that is safe inside url(#…) */
export function useSvgId(prefix: string): string {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/**
 * the shadow every sticker on a board shares: one close and one soft, like the photos.
 * put one inside the board's svg and hand its id to the pieces. `unit` is how many of the
 * board's own units make a css pixel, so the shadow is the same size on every board.
 */
export function StickerShadow({ id, unit = 1 }: { id: string; unit?: number }) {
  const color = { floodColor: 'var(--sticker-shadow)' };
  return (
    <defs>
      <filter id={id} x="-50%" y="-50%" width="200%" height="210%" colorInterpolationFilters="sRGB">
        <feDropShadow
          dx={0}
          dy={0.8 * unit}
          stdDeviation={0.7 * unit}
          floodOpacity={0.6}
          style={color}
        />
        <feDropShadow
          dx={0}
          dy={3 * unit}
          stdDeviation={3 * unit}
          floodOpacity={0.4}
          style={color}
        />
      </filter>
    </defs>
  );
}

type DiscProps = {
  /** the whole sticker, border included */
  r: number;
  /** the face's color, e.g. var(--red) */
  color: string;
  /** the white border. a little over a tenth of the radius by default. */
  edge?: number;
  /** a hole through the middle, so the second player's pieces differ by shape, not just color */
  hollow?: boolean;
  /** the id of the board's `StickerShadow` */
  shadow?: string;
  /** a pressed ring on the face, like a counter */
  groove?: boolean;
  /** printed on the face: a number, a letter */
  children?: ReactNode;
};

/** a round sticker: a connect four disc, a morris piece, a number in zip */
export function Disc({
  r,
  color,
  edge = r * 0.13,
  hollow = false,
  shadow,
  groove = true,
  children,
}: DiscProps) {
  const face = r - edge;
  return (
    <g filter={shadow ? `url(#${shadow})` : undefined}>
      <circle
        r={r}
        fill="var(--sticker-edge)"
        stroke="var(--sticker-rim)"
        strokeWidth={r * 0.035}
      />
      <circle r={face} fill={color} />
      {groove ? (
        <circle
          r={face * 0.7}
          fill="none"
          stroke="#000"
          strokeOpacity={0.13}
          strokeWidth={face * 0.07}
        />
      ) : null}
      {hollow ? (
        <circle
          r={face * 0.36}
          fill="var(--bg)"
          stroke="var(--sticker-edge)"
          strokeWidth={face * 0.09}
        />
      ) : null}
      {children}
    </g>
  );
}

type PatchProps = {
  w: number;
  h: number;
  /** the corner radius of the whole sticker */
  rx: number;
  /** the face's color */
  color: string;
  /** how strong the face is. a box in squares is a tint, not a block of color. */
  tint?: number;
  edge?: number;
  shadow?: string;
  children?: ReactNode;
};

/** a rounded-square sticker: a claimed box in squares */
export function Patch({
  w,
  h,
  rx,
  color,
  tint = 1,
  edge = Math.min(w, h) * 0.08,
  shadow,
  children,
}: PatchProps) {
  return (
    <g filter={shadow ? `url(#${shadow})` : undefined}>
      <rect
        x={-w / 2}
        y={-h / 2}
        width={w}
        height={h}
        rx={rx}
        fill="var(--sticker-edge)"
        stroke="var(--sticker-rim)"
        strokeWidth={edge * 0.4}
      />
      <rect
        x={-w / 2 + edge}
        y={-h / 2 + edge}
        width={w - edge * 2}
        height={h - edge * 2}
        rx={Math.max(0, rx - edge)}
        fill={color}
        fillOpacity={tint}
      />
      {children}
    </g>
  );
}

/**
 * a pale streak that crosses a piece once, cut to its shape: the glint on a winner.
 * `clip` is the piece's outline, centered on 0 0, and `size` its half-width. with
 * reduced motion there is no glint at all.
 */
export function PieceGlint({
  clip,
  size,
  delay = 0,
}: {
  clip: ReactNode;
  size: number;
  delay?: number;
}) {
  const reduce = useReducedMotion();
  const clipId = useSvgId('glint-clip');
  const fadeId = useSvgId('glint-fade');
  if (reduce) return null;
  return (
    <g pointerEvents="none" aria-hidden="true">
      <defs>
        <clipPath id={clipId}>{clip}</clipPath>
        <linearGradient id={fadeId} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity={0} />
          <stop offset="0.5" stopColor="#fff" stopOpacity={0.7} />
          <stop offset="1" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <g transform="rotate(22)">
          <motion.rect
            x={-size * 0.35}
            y={-size * 1.6}
            width={size * 0.7}
            height={size * 3.2}
            fill={`url(#${fadeId})`}
            initial={{ x: -size * 2.3 }}
            animate={{ x: size * 2.3 }}
            transition={{ duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] }}
          />
        </g>
      </g>
    </g>
  );
}
