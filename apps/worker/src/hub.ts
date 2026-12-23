import {
  actionFor,
  createRoom,
  isError,
  MESSAGES_PER_WINDOW,
  normalizeCode,
  parseClientMessage,
  reduceRoom,
  roomView,
  SEAT_HOLD_MS,
  WINDOW_MS,
  type ClientMessage,
  type GameId,
  type Room,
  type RoomAction,
  type ServerMessage,
} from '@lull/game-logic';

/**
 * one room, running. it holds the room, knows which connection belongs to
 * which player, runs every message through the shared, tested room and game
 * rules, and sends each connection its own view. nothing here decides a rule,
 * and nothing here knows about sockets, storage or clocks: the durable object
 * around it hands those in. that keeps all of it testable in plain node.
 *
 * it does what the node server (apps/server) does for one room, so the same
 * site works with either.
 */

/** all there is to save: the room, and since when nobody has been in it */
export type Snapshot = { room: Room; emptySince: number | null };

export type HubOptions = {
  now: () => number;
  /** a fresh seed, for starting a round */
  seed: () => number;
  send: (conn: string, msg: ServerMessage) => void;
  close: (conn: string, code: number, reason: string) => void;
  /** the room changed in a way worth saving */
  changed?: () => void;
  /** an empty room waits this long for someone to come in */
  emptyRoomMs?: number;
  /** a connection that says nothing for this long is let go */
  quietMs?: number;
  /** open connections one room will hold */
  maxConnections?: number;
};

type Hello = Extract<ClientMessage, { t: 'hello' }>;
type Conn = {
  /** who this connection is, once they have said hello */
  player: string | null;
  /** when it last said anything */
  heard: number;
  window: { start: number; count: number };
  /** shown the door. whatever it says now is ignored while it goes. */
  cut: boolean;
};

const EMPTY_ROOM_MS = 10 * 60_000;
/** the site pings every 25 seconds, so this is a few missed ones */
const QUIET_MS = 70_000;
const MAX_CONNECTIONS = 40;

export class RoomHub {
  readonly #o: Required<HubOptions>;
  #room: Room | null = null;
  #emptySince: number | null = null;
  readonly #conns = new Map<string, Conn>();

  constructor(options: HubOptions, saved: Snapshot | null = null) {
    this.#o = {
      changed: () => {},
      emptyRoomMs: EMPTY_ROOM_MS,
      quietMs: QUIET_MS,
      maxConnections: MAX_CONNECTIONS,
      ...stripUndefined(options),
    };
    if (saved) {
      // nobody has a connection yet, whatever the room said when it was saved. everyone
      // is away from now, so a seat nobody comes back for still runs out.
      const t = this.#o.now();
      this.#room = {
        ...saved.room,
        seats: saved.room.seats.map((s) =>
          s.connected ? { ...s, connected: false, awaySince: t } : s,
        ),
      };
      this.#emptySince = saved.emptySince;
    }
  }

  /* what is here --------------------------------------------------------- */

  get exists(): boolean {
    return this.#room !== null;
  }

  /** open connections, joined or not */
  get connections(): number {
    return this.#conns.size;
  }

  snapshot(): Snapshot | null {
    return this.#room ? { room: this.#room, emptySince: this.#emptySince } : null;
  }

  /** make the room. false when there already is one under this code. */
  create(code: string, game: GameId, options: unknown): boolean {
    if (this.#room) return false;
    this.#room = createRoom(code, game, options);
    this.#emptySince = this.#o.now();
    this.#o.changed();
    return true;
  }

  /**
   * the next moment something must happen on its own while nobody is
   * connected: a held seat running out, or an empty room being let go.
   * null when nothing is waiting.
   */
  nextWake(): number | null {
    const room = this.#room;
    if (!room) return null;
    let wake: number | null = null;
    const soonest = (at: number) => {
      wake = wake === null ? at : Math.min(wake, at);
    };
    for (const s of room.seats) {
      if (!s.connected && s.awaySince !== null) soonest(s.awaySince + SEAT_HOLD_MS);
    }
    if (this.#emptySince !== null) soonest(this.#emptySince + this.#o.emptyRoomMs);
    return wake;
  }

  /* connections ---------------------------------------------------------- */

  /** a new connection. false when the room is full of them, and it has been shown the door. */
  open(conn: string): boolean {
    if (this.#conns.size >= this.#o.maxConnections) {
      this.#o.close(conn, 1008, 'busy');
      return false;
    }
    const t = this.#o.now();
    this.#conns.set(conn, { player: null, heard: t, window: { start: t, count: 0 }, cut: false });
    return true;
  }

  /** a connection ended. the seat is held while they find their way back (readme 5.3). */
  close(conn: string): void {
    const c = this.#conns.get(conn);
    if (!c) return;
    this.#conns.delete(conn);
    const id = c.player;
    if (!id || !this.#room?.seats.some((s) => s.id === id)) return;
    if (!this.#stillConnected(id)) this.#act({ type: 'disconnect', id, now: this.#o.now() });
  }

  /** a message from a connection. only text means anything. */
  message(conn: string, raw: unknown): void {
    const c = this.#conns.get(conn);
    if (!c) return;
    try {
      this.#handle(conn, c, raw);
    } catch (e) {
      // one bad message ends nothing but itself
      console.error('message failed', e);
      this.#o.send(conn, { t: 'error', error: 'server' });
    }
  }

  #handle(conn: string, c: Conn, raw: unknown): void {
    if (c.cut) return;
    const t = this.#o.now();
    c.heard = t;
    // a little patience, then the door. friends never send this much.
    if (t - c.window.start > WINDOW_MS) c.window = { start: t, count: 0 };
    if (++c.window.count > MESSAGES_PER_WINDOW) {
      c.cut = true;
      return this.#o.close(conn, 1008, 'slow down');
    }

    const msg = typeof raw === 'string' ? parseClientMessage(raw) : null;
    if (!msg) return this.#o.send(conn, { t: 'error', error: 'bad-message' });
    if (msg.t === 'ping') return this.#o.send(conn, { t: 'pong' });
    if (msg.t === 'hello') return this.#hello(conn, c, msg, t);

    const id = c.player;
    if (!id) return this.#o.send(conn, { t: 'error', error: 'say-hello' });
    if (msg.t === 'leave') c.player = null;
    const error = this.#act(actionFor(msg, id, { now: t, seed: this.#o.seed }));
    if (error) this.#o.send(conn, { t: 'error', error });
  }

  #hello(conn: string, c: Conn, msg: Hello, t: number): void {
    const code = normalizeCode(msg.code);
    if (!this.#room || !code || code !== this.#room.code) {
      return this.#o.send(conn, { t: 'gone' });
    }
    if (c.player && c.player !== msg.id) {
      return this.#o.send(conn, { t: 'error', error: 'already-in-a-room' });
    }
    const error = this.#act({ type: 'join', id: msg.id, name: msg.name, now: t });
    if (error) return this.#o.send(conn, { t: 'error', error });
    c.player = msg.id;
    this.#broadcast();
  }

  /* time ----------------------------------------------------------------- */

  /**
   * the beat, a few times a second while anyone is here: turn clocks, held
   * seats, an empty room running out, a connection that has gone quiet.
   */
  tick(): void {
    const t = this.#o.now();
    this.#act({ type: 'tick', now: t });
    this.#expire(t);
    this.#hush(t);
  }

  /**
   * catch up after being away (woken from storage, or by an alarm). time moved
   * while nobody was looking, so let it all land at once.
   */
  settle(): void {
    const t = this.#o.now();
    for (let step = 0; step < 20; step++) {
      const before = this.#room;
      this.#act({ type: 'tick', now: t });
      if (this.#room === before) break;
    }
    this.#expire(t);
  }

  /** an empty room that nobody came back to is let go */
  #expire(t: number): void {
    if (!this.#room || this.#emptySince === null) return;
    if (t - this.#emptySince < this.#o.emptyRoomMs || this.#bound() > 0) return;
    this.#room = null;
    this.#emptySince = null;
    this.#o.changed();
  }

  /** connections that have said nothing for too long are let go, and their seats held */
  #hush(t: number): void {
    const quiet: string[] = [];
    for (const [conn, c] of this.#conns) if (t - c.heard > this.#o.quietMs) quiet.push(conn);
    for (const conn of quiet) {
      this.close(conn);
      this.#o.close(conn, 1001, 'quiet');
    }
  }

  /* the room ------------------------------------------------------------- */

  /** apply an action. returns the error code, or null. */
  #act(action: RoomAction): string | null {
    const room = this.#room;
    if (!room) return 'gone';
    const next = reduceRoom(room, action);
    if (isError(next)) return next.error;
    if (next !== room) {
      this.#room = next;
      if (next.seats.length === 0) this.#emptySince ??= this.#o.now();
      else this.#emptySince = null;
      this.#o.changed();
      this.#broadcast();
    }
    return null;
  }

  #broadcast(): void {
    const room = this.#room;
    if (!room) return;
    const t = this.#o.now();
    for (const [conn, c] of this.#conns) {
      if (c.player) this.#o.send(conn, { t: 'room', room: roomView(room, c.player, t) });
    }
  }

  #stillConnected(id: string): boolean {
    for (const c of this.#conns.values()) if (c.player === id) return true;
    return false;
  }

  /** connections that have said hello */
  #bound(): number {
    let n = 0;
    for (const c of this.#conns.values()) if (c.player) n++;
    return n;
  }
}

/** options with nothing in them don't get to replace a default */
function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}
