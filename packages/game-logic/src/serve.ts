import type { ClientMessage } from './protocol.ts';
import type { RoomAction } from './room.ts';

/**
 * what every room server does the same way, whatever it runs on (node, or a
 * durable object on cloudflare): turn a player's message into a room action,
 * tell which sites may talk to it, and count things per address.
 * no clocks and no randomness in here. the server hands those in.
 */

// drawing sends a few pieces a second, so this leaves room for that and nothing silly
export const MESSAGES_PER_WINDOW = 90;
export const WINDOW_MS = 5_000;
export const CREATES_PER_MINUTE = 20;
/**
 * room codes are four letters, so a stranger could try to guess them. a few
 * wrong codes a minute is a typo; more than this is someone knocking on doors.
 */
export const MISSES_PER_MINUTE = 12;

/** every message a player sends once they are in a room, apart from saying hello and ping */
export type RoomMessage = Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>;

/**
 * what a message from a seated player asks of the room. `seed` is called only
 * when the action starts a round, so a server can draw it fresh each time.
 */
export function actionFor(
  msg: RoomMessage,
  id: string,
  ctx: { now: number; seed: () => number },
): RoomAction {
  switch (msg.t) {
    case 'setup':
      return { type: 'setup', by: id, game: msg.game, options: msg.options };
    case 'start':
      return { type: 'start', by: id, seed: ctx.seed(), now: ctx.now };
    case 'ready':
      return { type: 'ready', by: id, ready: msg.ready, seed: ctx.seed(), now: ctx.now };
    case 'move':
      return { type: 'move', by: id, move: msg.move, now: ctx.now };
    case 'lobby':
      return { type: 'lobby', by: id };
    case 'takeback':
      return { type: 'takeback', by: id };
    case 'answer':
      return { type: 'answer', by: id, accept: msg.accept };
    case 'leave':
      return { type: 'leave', id };
  }
}

/**
 * an allowed origin can end in a wildcard part, so one entry covers every
 * test (preview) address: `https://lull-*.vercel.app`. only `*` is special,
 * and it never crosses a dot or a slash.
 */
export function originMatcher(patterns: readonly string[]): (origin: string) => boolean {
  const res = patterns.map(
    (p) =>
      new RegExp(
        `^${p
          .split('*')
          .map((part) => part.replace(/[.+?^${}()|[\]\\/]/g, '\\$&'))
          .join('[a-z0-9-]*')}$`,
        'i',
      ),
  );
  return (origin) => res.some((re) => re.test(origin));
}

/** count things per address over the last minute */
export function perMinute(limit: number, now: () => number) {
  const seen = new Map<string, number[]>();
  return {
    /** count one, and say whether it's still within the limit */
    take(key: string): boolean {
      const t = now();
      const recent = (seen.get(key) ?? []).filter((x) => t - x < 60_000);
      if (recent.length >= limit) {
        seen.set(key, recent);
        return false;
      }
      seen.set(key, [...recent, t]);
      return true;
    },
    /** forget addresses that have gone quiet */
    prune() {
      const t = now();
      for (const [key, times] of seen) {
        if (times.every((x) => t - x >= 60_000)) seen.delete(key);
      }
    },
  };
}
