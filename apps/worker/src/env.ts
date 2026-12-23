import type { RoomServer } from './room-server.ts';

/** what wrangler.jsonc gives the worker */
export interface Env {
  /** one durable object per room, named by its four-letter code */
  ROOMS: DurableObjectNamespace<RoomServer>;
  /** browser origins allowed to use the rooms, comma separated. empty means any. */
  ALLOWED_ORIGINS?: string;
}
