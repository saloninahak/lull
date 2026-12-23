import { describe, expect, it } from 'vitest';
import { actionFor, originMatcher, perMinute } from '../src/serve.ts';

describe('actionFor', () => {
  const ana = 'ana-00000001';

  it('turns each message into the room action it asks for', () => {
    const ctx = { now: 50, seed: () => 7 };
    expect(actionFor({ t: 'setup', game: 'bingo', options: { a: 1 } }, ana, ctx)).toEqual({
      type: 'setup',
      by: ana,
      game: 'bingo',
      options: { a: 1 },
    });
    expect(actionFor({ t: 'start' }, ana, ctx)).toEqual({
      type: 'start',
      by: ana,
      seed: 7,
      now: 50,
    });
    expect(actionFor({ t: 'ready', ready: true }, ana, ctx)).toEqual({
      type: 'ready',
      by: ana,
      ready: true,
      seed: 7,
      now: 50,
    });
    expect(actionFor({ t: 'move', move: { x: 1 } }, ana, ctx)).toEqual({
      type: 'move',
      by: ana,
      move: { x: 1 },
      now: 50,
    });
    expect(actionFor({ t: 'lobby' }, ana, ctx)).toEqual({ type: 'lobby', by: ana });
    expect(actionFor({ t: 'takeback' }, ana, ctx)).toEqual({ type: 'takeback', by: ana });
    expect(actionFor({ t: 'answer', accept: false }, ana, ctx)).toEqual({
      type: 'answer',
      by: ana,
      accept: false,
    });
    // leaving is by id, not "by": the seat goes whoever asks
    expect(actionFor({ t: 'leave' }, ana, ctx)).toEqual({ type: 'leave', id: ana });
  });

  it('draws a seed only when a round starts', () => {
    let drawn = 0;
    const ctx = { now: 1, seed: () => ++drawn };
    actionFor({ t: 'move', move: {} }, ana, ctx);
    actionFor({ t: 'lobby' }, ana, ctx);
    actionFor({ t: 'setup', game: 'bingo', options: {} }, ana, ctx);
    expect(drawn).toBe(0);
    actionFor({ t: 'start' }, ana, ctx);
    actionFor({ t: 'ready', ready: false }, ana, ctx);
    expect(drawn).toBe(2);
  });
});

describe('perMinute', () => {
  it('lets a number through each minute, per address, then pauses', () => {
    let clock = 0;
    const limit = perMinute(3, () => clock);
    expect([1, 2, 3, 4].map(() => limit.take('a'))).toEqual([true, true, true, false]);
    // another address is its own
    expect(limit.take('b')).toBe(true);
    // a minute later it starts again
    clock += 60_000;
    expect(limit.take('a')).toBe(true);
  });

  it('forgets addresses that have gone quiet', () => {
    let clock = 0;
    const limit = perMinute(1, () => clock);
    limit.take('a');
    clock += 61_000;
    limit.prune();
    expect(limit.take('a')).toBe(true);
  });
});

describe('originMatcher', () => {
  it('matches the sites it is given, and a wildcard for previews, and nothing else', () => {
    const ok = originMatcher(['https://lull.example', 'https://lull-*.vercel.app']);
    expect(ok('https://lull.example')).toBe(true);
    expect(ok('https://lull-git-uat-ana.vercel.app')).toBe(true);
    expect(ok('HTTPS://LULL.EXAMPLE')).toBe(true);
    // a wildcard never crosses a dot or a slash
    expect(ok('https://lull-x.evil.com/.vercel.app')).toBe(false);
    expect(ok('https://lull-.evil.vercel.app')).toBe(false);
    expect(ok('https://evil.example')).toBe(false);
    expect(originMatcher([])('https://lull.example')).toBe(false);
  });
});
