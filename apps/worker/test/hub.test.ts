import { describe, expect, it } from 'vitest';
import {
  MESSAGES_PER_WINDOW,
  SEAT_HOLD_MS,
  type BingoView,
  type RoomView,
  type ServerMessage,
} from '@lull/game-logic';
import { RoomHub, type HubOptions, type Snapshot } from '../src/hub.ts';

const ANA = 'ana-00000001';
const BEN = 'ben-00000002';
const CODE = 'QBXT';

/** a hub with a clock and an inbox for every connection, and nothing else */
function room(extra: Partial<HubOptions> = {}, saved: Snapshot | null = null) {
  let clock = 1_000_000;
  let seed = 1;
  const inbox = new Map<string, ServerMessage[]>();
  const closed: Array<{ conn: string; code: number; reason: string }> = [];
  const state = { changes: 0 };
  const hub = new RoomHub(
    {
      now: () => clock,
      seed: () => seed++,
      send: (conn, msg) => {
        const box = inbox.get(conn) ?? [];
        box.push(msg);
        inbox.set(conn, box);
      },
      close: (conn, code, reason) => closed.push({ conn, code, reason }),
      changed: () => state.changes++,
      ...extra,
    },
    saved,
  );
  const said = (conn: string) => inbox.get(conn) ?? [];
  const view = (conn: string): RoomView | undefined => {
    const rooms = said(conn).filter(
      (m): m is Extract<ServerMessage, { t: 'room' }> => m.t === 'room',
    );
    return rooms[rooms.length - 1]?.room;
  };
  return {
    hub,
    closed,
    state,
    said,
    view,
    advance: (ms: number) => (clock += ms),
    now: () => clock,
    /** open a connection and say hello */
    seat(conn: string, id: string, name: string) {
      hub.open(conn);
      hub.message(conn, JSON.stringify({ t: 'hello', code: CODE, id, name }));
    },
    say: (conn: string, msg: unknown) =>
      hub.message(conn, typeof msg === 'string' ? msg : JSON.stringify(msg)),
  };
}

/** a room of bingo, made and waiting */
function made() {
  const r = room();
  expect(r.hub.create(CODE, 'bingo', {})).toBe(true);
  return r;
}

const card = (view: RoomView | undefined) => (view?.match?.view as BingoView).card!;

describe('making a room', () => {
  it('makes one room under a code, and only one', () => {
    const r = room();
    expect(r.hub.exists).toBe(false);
    expect(r.hub.create(CODE, 'bingo', {})).toBe(true);
    expect(r.hub.exists).toBe(true);
    expect(r.hub.create(CODE, 'tictactoe', {})).toBe(false);
    expect(r.hub.snapshot()?.room.game).toBe('bingo');
    expect(r.state.changes).toBe(1);
  });

  it('says a room is gone when there is none, or the code is another', () => {
    const none = room();
    none.hub.open('a');
    none.say('a', { t: 'hello', code: CODE, id: ANA, name: 'ana' });
    expect(none.said('a')).toEqual([{ t: 'gone' }]);

    const r = made();
    r.hub.open('b');
    r.say('b', { t: 'hello', code: 'ZZZZ', id: ANA, name: 'ana' });
    expect(r.said('b')).toEqual([{ t: 'gone' }]);
    // a code typed the way people type it still finds the room
    r.say('b', { t: 'hello', code: 'q b x t', id: ANA, name: 'ana' });
    expect(r.view('b')?.code).toBe(CODE);
  });
});

describe('playing', () => {
  it('seats two phones, starts when both are in, and sends each only its own card', () => {
    const r = made();
    r.seat('a', ANA, 'ana');
    r.seat('b', BEN, 'ben');
    expect(r.view('a')?.seats.map((s) => s.id)).toEqual([ANA, BEN]);
    expect(r.view('a')?.host).toBe(ANA);
    // ana's pick is already her suggestion, so ben saying "I'm in" starts it
    expect(r.view('a')?.ready).toEqual([ANA]);
    r.say('b', { t: 'ready', ready: true });
    expect(r.view('a')?.match).not.toBeNull();
    expect(r.view('b')?.match).not.toBeNull();
    expect([...card(r.view('a'))].sort((x, y) => x - y)).toEqual(
      Array.from({ length: 25 }, (_, i) => i + 1),
    );
    expect(card(r.view('a'))).not.toEqual(card(r.view('b')));
    // the server never sent ben's card to ana, or the other way round
    const everythingAnaWasTold = JSON.stringify(r.said('a'));
    expect(everythingAnaWasTold).not.toContain(JSON.stringify(card(r.view('b'))).slice(1, -1));
  });

  it('checks a move on the server and shows it to both', () => {
    const r = made();
    r.seat('a', ANA, 'ana');
    r.seat('b', BEN, 'ben');
    r.say('b', { t: 'ready', ready: true });
    const first = card(r.view('a'))[0];
    r.say('a', { t: 'move', move: { type: 'call', number: first } });
    expect((r.view('b')?.match?.view as BingoView).called).toEqual([first]);
    // out of turn is refused, and told only to the one who tried
    const before = r.said('b').length;
    r.say('a', { t: 'move', move: { type: 'call', number: card(r.view('a'))[1] } });
    expect(r.said('a').at(-1)).toEqual({ t: 'error', error: 'not-your-turn' });
    expect(r.said('b').length).toBe(before);
  });

  it('refuses what is not a message, and speaking before hello', () => {
    const r = made();
    r.hub.open('a');
    r.say('a', '{');
    expect(r.said('a').at(-1)).toEqual({ t: 'error', error: 'bad-message' });
    r.hub.message('a', new ArrayBuffer(4));
    expect(r.said('a').at(-1)).toEqual({ t: 'error', error: 'bad-message' });
    r.say('a', { t: 'start' });
    expect(r.said('a').at(-1)).toEqual({ t: 'error', error: 'say-hello' });
    r.say('a', { t: 'ping' });
    expect(r.said('a').at(-1)).toEqual({ t: 'pong' });
  });

  it('does not let one connection be two people', () => {
    const r = made();
    r.seat('a', ANA, 'ana');
    r.say('a', { t: 'hello', code: CODE, id: BEN, name: 'ben' });
    expect(r.said('a').at(-1)).toEqual({ t: 'error', error: 'already-in-a-room' });
  });

  it('lets a seat go when someone leaves, without holding it', () => {
    const r = made();
    r.seat('a', ANA, 'ana');
    r.seat('b', BEN, 'ben');
    r.say('a', { t: 'leave' });
    r.hub.close('a');
    expect(r.view('b')?.seats.map((s) => s.id)).toEqual([BEN]);
    expect(r.view('b')?.host).toBe(BEN);
  });
});

describe('seats', () => {
  it('holds a seat while someone comes back, and passes the host on when they do not', () => {
    const r = made();
    r.seat('a', ANA, 'ana');
    r.seat('b', BEN, 'ben');
    r.hub.close('a');
    expect(r.view('b')?.seats[0]?.connected).toBe(false);
    expect(r.view('b')?.host).toBe(ANA);

    // back within two minutes: same seat, still the host, from a new connection
    r.seat('a2', ANA, 'ana');
    expect(r.view('a2')?.seats.map((s) => s.id)).toEqual([ANA, BEN]);
    expect(r.view('a2')?.host).toBe(ANA);

    // gone for good: the seat is released and ben becomes the host
    r.hub.close('a2');
    r.advance(SEAT_HOLD_MS);
    r.hub.tick();
    expect(r.view('b')?.seats.map((s) => s.id)).toEqual([BEN]);
    expect(r.view('b')?.host).toBe(BEN);
  });

  it('keeps a seat while a second tab of the same person is open', () => {
    const r = made();
    r.seat('a', ANA, 'ana');
    r.seat('a2', ANA, 'ana');
    r.hub.close('a');
    expect(r.view('a2')?.seats[0]?.connected).toBe(true);
    r.hub.close('a2');
    r.seat('b', BEN, 'ben');
    expect(r.view('b')?.seats[0]?.connected).toBe(false);
  });

  it('lets go of a connection that has gone quiet, and holds its seat', () => {
    const r = room({ quietMs: 70_000 });
    r.hub.create(CODE, 'bingo', {});
    r.seat('a', ANA, 'ana');
    r.seat('b', BEN, 'ben');
    r.advance(60_000);
    r.say('b', { t: 'ping' });
    r.advance(30_000);
    r.hub.tick();
    // ana said nothing for 90 seconds. ben pinged 30 seconds ago.
    expect(r.closed).toEqual([{ conn: 'a', code: 1001, reason: 'quiet' }]);
    expect(r.view('b')?.seats[0]?.connected).toBe(false);
    expect(r.hub.connections).toBe(1);
  });

  it('shows the door to the one that sends too much', () => {
    const r = made();
    r.seat('a', ANA, 'ana');
    for (let i = 0; i < MESSAGES_PER_WINDOW + 1; i++) r.say('a', { t: 'ping' });
    expect(r.closed).toEqual([{ conn: 'a', code: 1008, reason: 'slow down' }]);
  });

  it('holds only so many connections', () => {
    const r = room({ maxConnections: 2 });
    r.hub.create(CODE, 'bingo', {});
    expect(r.hub.open('a')).toBe(true);
    expect(r.hub.open('b')).toBe(true);
    expect(r.hub.open('c')).toBe(false);
    expect(r.closed).toEqual([{ conn: 'c', code: 1008, reason: 'busy' }]);
  });
});

describe('time', () => {
  it('says when the next thing happens on its own', () => {
    const r = made();
    // a new room waits ten minutes for someone to come in
    expect(r.hub.nextWake()).toBe(r.now() + 10 * 60_000);
    r.seat('a', ANA, 'ana');
    expect(r.hub.nextWake()).toBeNull();
    r.hub.close('a');
    expect(r.hub.nextWake()).toBe(r.now() + SEAT_HOLD_MS);
    expect(room().hub.nextWake()).toBeNull();
  });

  it('lets go of an empty room nobody came back to', () => {
    const r = made();
    r.advance(10 * 60_000);
    r.hub.tick();
    expect(r.hub.exists).toBe(false);
    r.hub.open('a');
    r.say('a', { t: 'hello', code: CODE, id: ANA, name: 'ana' });
    expect(r.said('a')).toEqual([{ t: 'gone' }]);
  });

  it('does not let go of a room while someone is in it', () => {
    const r = made();
    r.seat('a', ANA, 'ana');
    r.advance(60 * 60_000);
    r.hub.tick();
    expect(r.hub.exists).toBe(true);
  });
});

describe('saving and waking', () => {
  it('wakes with everyone away, holds their seats, and takes them back', () => {
    const before = made();
    before.seat('a', ANA, 'ana');
    before.seat('b', BEN, 'ben');
    before.say('b', { t: 'ready', ready: true });
    const saved = before.hub.snapshot()!;
    const firstCard = card(before.view('a'));

    const after = room({}, saved);
    expect(after.hub.exists).toBe(true);
    expect(after.hub.connections).toBe(0);
    // the saved room said they were connected. nobody has a connection yet.
    expect(after.hub.snapshot()!.room.seats.map((s) => s.connected)).toEqual([false, false]);
    expect(after.hub.nextWake()).toBe(after.now() + SEAT_HOLD_MS);

    after.seat('a', ANA, 'ana');
    expect(card(after.view('a'))).toEqual(firstCard);
    expect(after.view('a')?.seats.map((s) => s.connected)).toEqual([true, false]);
  });

  it('releases the seats nobody comes back for', () => {
    const before = made();
    before.seat('a', ANA, 'ana');
    const after = room({}, before.hub.snapshot());
    after.advance(SEAT_HOLD_MS);
    after.hub.settle();
    expect(after.hub.snapshot()?.room.seats).toEqual([]);
    // and the room itself goes after ten more minutes
    after.advance(10 * 60_000);
    after.hub.settle();
    expect(after.hub.exists).toBe(false);
  });

  it('says it has something worth saving when the room changes', () => {
    const r = made();
    const start = r.state.changes;
    r.seat('a', ANA, 'ana');
    expect(r.state.changes).toBeGreaterThan(start);
    const settled = r.state.changes;
    r.hub.tick();
    expect(r.state.changes).toBe(settled);
  });
});
