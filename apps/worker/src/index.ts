import { getServerByName } from 'partyserver';
import {
  CREATES_PER_MINUTE,
  makeCode,
  MAX_MESSAGE_BYTES,
  MISSES_PER_MINUTE,
  normalizeCode,
  ONLINE_GAMES,
  originMatcher,
  parseCreateRequest,
  perMinute,
} from '@lull/game-logic';
import type { Env } from './env.ts';
import { loadWordList } from './words.ts';

export { RoomServer } from './room-server.ts';

/**
 * the room server on cloudflare's free plan (readme 13). this is the front
 * door: it says who may come in, makes rooms, and hands each connection to
 * the one durable object that is that room (room-server.ts). the same
 * addresses as apps/server, so the same site works with either.
 */

loadWordList();

/** the same few headers on everything the server sends */
const SAFE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'cross-origin',
} as const;

/** connections one address may open in a minute. a phone on a bad line reconnects a lot. */
const SOCKETS_PER_MINUTE = 60;

// counted per address, in each place the worker happens to be running. a soft limit.
const creates = perMinute(CREATES_PER_MINUTE, Date.now);
const sockets = perMinute(SOCKETS_PER_MINUTE, Date.now);
/** codes tried that were never rooms */
const misses = perMinute(MISSES_PER_MINUTE, Date.now);

let matcher: { from: string; ok: (origin: string) => boolean; any: boolean } | null = null;
function origins(env: Env) {
  const from = env.ALLOWED_ORIGINS ?? '';
  if (matcher?.from !== from) {
    const list = from
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    matcher = { from, ok: originMatcher(list), any: list.length === 0 };
  }
  return matcher;
}

const seed = () => crypto.getRandomValues(new Uint32Array(1))[0]! % 2 ** 31;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (e) {
      // a request that goes wrong ends that request, never every room
      console.error('request failed', e);
      return json(request, env, 500, { error: 'server' });
    }
  },
} satisfies ExportedHandler<Env>;

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!originOk(request, env)) return json(request, env, 403, { error: 'origin' });

  // the browser asks first before a cross-origin post
  if (request.method === 'OPTIONS' && path.startsWith('/api/')) {
    return new Response(null, { status: 204, headers: { ...SAFE_HEADERS, ...cors(request, env) } });
  }

  if ((request.method === 'GET' || request.method === 'HEAD') && path === '/api/health') {
    return json(request, env, 200, { ok: true });
  }

  if (request.method === 'POST' && path === '/api/rooms') return makeRoom(request, env);

  if (path === '/api/ws') {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return json(request, env, 426, { error: 'upgrade' });
    }
    return enter(request, env, url.searchParams.get('code') ?? '');
  }

  return json(request, env, 404, { error: 'not-found' });
}

/** a new room, under a code nobody has */
async function makeRoom(request: Request, env: Env): Promise<Response> {
  const body = await readLimited(request, MAX_MESSAGE_BYTES);
  if (body === null) return json(request, env, 413, { error: 'too-big' });
  const asked = parseCreateRequest(body, ONLINE_GAMES);
  if (!asked) return json(request, env, 400, { error: 'bad-request' });
  if (!creates.take(ipOf(request))) return json(request, env, 429, { error: 'slow-down' });
  for (let tries = 0; tries < 20; tries++) {
    const code = makeCode(seed());
    const room = await getServerByName(env.ROOMS, code);
    if (await room.create(asked.game, asked.options)) return json(request, env, 201, { code });
  }
  return json(request, env, 503, { error: 'busy' });
}

/** a connection for the room whose code is in the address (`/api/ws?code=QBXT`) */
async function enter(request: Request, env: Env, asked: string): Promise<Response> {
  const code = normalizeCode(asked);
  const ip = ipOf(request);
  // guessing codes, one after another, gets the door
  if (!code)
    return misses.take(ip) ? json(request, env, 404, { error: 'not-found' }) : slow(request, env);
  if (!sockets.take(ip)) return slow(request, env);
  const room = await getServerByName(env.ROOMS, code);
  return room.fetch(request);
}

/* helpers --------------------------------------------------------------- */

const slow = (request: Request, env: Env) => json(request, env, 429, { error: 'slow-down' });

function originOk(request: Request, env: Env): boolean {
  const origin = request.headers.get('origin');
  const allowed = origins(env);
  return allowed.any || origin === null || allowed.ok(origin);
}

/** who's asking. cloudflare says, and it can't be faked from outside. */
const ipOf = (request: Request): string => request.headers.get('cf-connecting-ip') ?? '?';

/** cross-origin reads, for the site when it lives on another address */
function cors(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin');
  if (!origin || !originOk(request, env)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'origin',
  };
}

function json(request: Request, env: Env, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...SAFE_HEADERS,
      ...cors(request, env),
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/** the body as text, or null when it is longer than `max` bytes. never reads more than that. */
async function readLimited(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}
