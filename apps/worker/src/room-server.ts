import { Server, type Connection, type WSMessage } from 'partyserver';
import type { GameId, ServerMessage } from '@lull/game-logic';
import type { Env } from './env.ts';
import { RoomHub, type Snapshot } from './hub.ts';

/**
 * one room on cloudflare: a durable object named by the room's code. it keeps
 * the room in memory while anyone is connected, which is how it runs a turn
 * clock to the second, and saves it so a room survives a restart and a seat
 * is held while a phone is away. the rules and the bookkeeping are in hub.ts.
 */

/** the beat while anyone is here: quick enough that turn clocks run out on the second */
const TICK_MS = 250;
/** a change is saved this long after it happens. drawing changes a room many times a second. */
const SAVE_MS = 4_000;
const KEY = 'room';

export class RoomServer extends Server<Env> {
  // it stays awake while sockets are open, so its clocks keep running
  static override options = { hibernate: false };

  #hub!: RoomHub;
  #beat: ReturnType<typeof setInterval> | undefined;
  #save: ReturnType<typeof setTimeout> | undefined;
  /** when the alarm is set for, if it is */
  #alarm: number | null = null;
  /** whether there is a saved room in storage to keep up to date or clear */
  #stored = false;

  override async onStart(): Promise<void> {
    const saved = (await this.ctx.storage.get<Snapshot>(KEY)) ?? null;
    this.#stored = saved !== null;
    this.#hub = new RoomHub(
      {
        now: () => Date.now(),
        seed: () => crypto.getRandomValues(new Uint32Array(1))[0]! % 2 ** 31,
        send: (conn, msg) => this.#send(conn, msg),
        close: (conn, code, reason) => this.#shut(conn, code, reason),
        changed: () => this.#changed(),
      },
      saved,
    );
    // time went by while it slept
    if (saved) {
      this.#hub.settle();
      await this.#rest();
    }
  }

  /** the worker asks for a room under this name. false when there already is one. */
  async create(game: GameId, options: Record<string, unknown>): Promise<boolean> {
    const made = this.#hub.create(this.name, game, options);
    // saved straight away, so the code is taken, and an alarm clears it if nobody comes
    if (made) await this.#rest();
    return made;
  }

  override onConnect(connection: Connection): void {
    if (this.#hub.open(connection.id)) this.#beatOn();
  }

  override onMessage(connection: Connection, message: WSMessage): void {
    // only text means anything
    this.#hub.message(connection.id, typeof message === 'string' ? message : null);
  }

  override async onClose(connection: Connection): Promise<void> {
    await this.#gone(connection);
  }

  override async onError(connection: Connection): Promise<void> {
    await this.#gone(connection);
  }

  override onRequest(): Response {
    return new Response('not found', { status: 404 });
  }

  /** nobody is connected, so held seats and empty rooms are run out by this alarm */
  override async onAlarm(): Promise<void> {
    this.#alarm = null;
    this.#hub.settle();
    await this.#rest();
  }

  /* beat, saving, waking ------------------------------------------------- */

  async #gone(connection: Connection): Promise<void> {
    this.#hub.close(connection.id);
    if (this.#hub.connections === 0) {
      this.#beatOff();
      await this.#rest();
    }
  }

  #beatOn(): void {
    this.#beat ??= setInterval(() => {
      try {
        this.#hub.tick();
      } catch (e) {
        console.error('tick failed', e);
      }
    }, TICK_MS);
  }

  #beatOff(): void {
    clearInterval(this.#beat);
    this.#beat = undefined;
  }

  #changed(): void {
    this.#save ??= setTimeout(() => {
      this.#save = undefined;
      void this.#flush().catch((e) => console.error('save failed', e));
    }, SAVE_MS);
  }

  async #flush(): Promise<void> {
    clearTimeout(this.#save);
    this.#save = undefined;
    const snapshot = this.#hub.snapshot();
    if (snapshot) {
      await this.ctx.storage.put(KEY, snapshot);
      this.#stored = true;
    } else if (this.#stored) {
      // the room is over: nothing is left to keep
      await this.ctx.storage.deleteAlarm();
      this.#alarm = null;
      await this.ctx.storage.deleteAll();
      this.#stored = false;
    }
  }

  /** save now, and set the alarm for whatever has to happen while nobody is here */
  async #rest(): Promise<void> {
    await this.#flush();
    const due = this.#hub.nextWake();
    if (due === null) return;
    // never sooner than a second away, so an alarm can't come round again at once
    const wake = Math.max(due, Date.now() + 1_000);
    if (wake === this.#alarm) return;
    this.#alarm = wake;
    await this.ctx.storage.setAlarm(wake);
  }

  /* sockets -------------------------------------------------------------- */

  #send(conn: string, msg: ServerMessage): void {
    try {
      this.getConnection(conn)?.send(JSON.stringify(msg));
    } catch {
      // a socket that went away mid-send is closed by its own event
    }
  }

  #shut(conn: string, code: number, reason: string): void {
    try {
      this.getConnection(conn)?.close(code, reason);
    } catch {
      // already closed
    }
  }
}
