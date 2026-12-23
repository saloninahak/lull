# Lulll

The games we used to play on the back of notebooks, for playing with friends online.

**Play it:** [lulll.vercel.app](https://lulll.vercel.app)

No accounts, no ads, no leaderboards, no tracking. Pick a game, start a room, send the four-letter code to whoever you like, and play. Tic tac toe, bingo, name place animal thing, the lot.

## What's in it

Seventeen small games. Some you can open and play straight away, some need other people in a room.

| Play right away | Needs a room |
| --- | --- |
| Tic tac toe, Squares, Nine men's morris, Connect four, Sim (two people on one screen) | Bingo |
| Sudoku, Zip, Hangman, Word search, Futoshiki, Word wheel, Word sprint (on your own) | Pictionary |
| Rock paper scissors (against the bot) | Word chain |
| | Name place animal thing |

You can drag the cards into any order, or pin your favourites to the top. It stays that way on your device.

Every game can also be played in a room, each person on their own device. Up to eight people per room, and anyone past a game's player limit takes turns watching.

Puzzles are generated fresh each time, and each one has exactly one solution.

## How a room works

- Start a room from any game and share the code or the link.
- Friends join with just a name. It's saved on their device, nothing more.
- Anyone in the room can suggest a game. Everyone sees who is in, and when all of you say "I'm in" the round starts. Someone slow? Anyone can start it anyway. Switch games or go again as often as you like. Nobody leaves and nobody needs a new code.
- If your connection drops, your seat is held for two minutes.
- Rooms close soon after everyone leaves. Nothing about the people in them is kept: a room is held for a few minutes so a dropped phone can come back, then it is gone.
- The server checks every move, so nobody can peek at a private card or a hidden word. It simply never gets sent to them.

## Running it locally

You need Node 22.18 or newer (24 is what the hosts use) and pnpm.

```bash
corepack enable pnpm
pnpm install
pnpm dev
```

That starts the site on http://localhost:5173 and the room server on port 1999. Vite passes `/api` through to the server, so rooms just work.

To run the rooms the way they run on Cloudflare (see below), use `pnpm dev:edge` instead. It is the same site and the same rules, with the rooms on Cloudflare's own runtime.

To play with friends on the same wifi, run `pnpm host`. It builds the site and serves it together with the rooms on one port (14087 by default), and prints the address to share. Keep the window open while you play.

### Other commands

```bash
pnpm test          # rules and server tests
pnpm check         # typecheck, lint, tests, build
pnpm play:rooms    # two browsers play every room game end to end
pnpm play:solo     # the solo puzzles, solved to the end
```

The browser scripts use Playwright. If it asks, run `npx playwright install chromium` once.

## How it's put together

```
apps/
  web/               React + TypeScript + Vite, Tailwind, Motion
  server/            a small Node server: HTTP for creating rooms, websockets for playing
  worker/            the same rooms on Cloudflare: one Durable Object per room
packages/
  game-logic/        every game's rules as plain, tested TypeScript
```

The rules live in one package that both the browser and the server use. The server is the only place a move is judged; the browser just draws what it's told. That's also why the solo and same-screen modes work with no server at all.

Boards are inline SVG. The sound effects and the background music (a tanpura drone, a slow flute and a little santoor) are made live with the Web Audio API, so there are no audio files. Each has its own switch in the corner.

## Putting it online

The site is static, and the rooms need one always-running Node process, so they live in two places.

**The site** goes on any static host. There's a `vercel.json` ready for Vercel. Set one build-time variable:

| Variable | What it is |
| --- | --- |
| `VITE_ROOM_URL` | Where your room server lives, e.g. `https://your-rooms.example.com` |
| `VITE_CONTACT_EMAIL` | Optional. Shows an "email me" link on the home page |

**The rooms** have two homes. Both answer on the same addresses and run the same rules, so the site works with either. `/api/health` answers `{"ok":true}` when the rooms are up.

### On Cloudflare (free, always ready)

`apps/worker` runs each room as its own Durable Object on Cloudflare's free plan. There is no server to run out of credits and nothing sleeps. One-time setup, with a free Cloudflare account:

```bash
pnpm install
pnpm --filter @lull/worker exec wrangler login
pnpm deploy:rooms
```

Wrangler prints the address, like `https://lull-rooms.your-name.workers.dev`. Set it as `VITE_ROOM_URL` on the site and redeploy the site.

The sites allowed to connect are `ALLOWED_ORIGINS` in `apps/worker/wrangler.jsonc` (a `*` matches one part of an address, so `https://lull-*.vercel.app` covers every preview). Change it there if the site moves, then deploy again.

The free plan allows about 100,000 requests a day, and incoming socket messages count as one twentieth of a request, which is roughly 2 million messages. Open rooms use up to about 28 room-hours a day. That is far more than a group of friends needs. If a day's allowance ever runs out, rooms stop until midnight UTC, and Cloudflare's paid plan lifts the limit. Rooms are saved a few seconds after they change, so a restart or a deploy keeps them, and a dropped seat is held for two minutes.

### On any Node host

The same rooms also run on anything that runs Node and keeps websockets open (`render.yaml` is included for Render). Start it with `node apps/server/src/main.ts` and set:

| Variable | What it does |
| --- | --- |
| `HOST` | Use `0.0.0.0` on a host |
| `PORT` | Usually set for you |
| `ALLOWED_ORIGINS` | Comma-separated sites allowed to connect, e.g. `https://lull.vercel.app`. A `*` matches one part of an address, so `https://lull-*.vercel.app` covers every preview |
| `TRUST_PROXY` | Set to `1` behind a host's proxy, so rate limits see the real visitor |

Free Node hosts put idle servers to sleep, so the first room after a quiet while can take a minute to wake. The site nudges the server awake as soon as someone opens the home page.

Here rooms live only in memory, so a redeploy or restart closes any open rooms. It's best to do it when nobody's mid-game.

## Good to know

- Everything is keyboard-playable, with visible focus, labelled cells, and no meaning carried by color alone.
- Light and dark themes, and reduced-motion is respected.
- No cookies, no analytics, no third-party scripts.
- The only things kept on your device are your name, theme, sound setting and a random player id, so a refresh puts you back in your seat.

## Credits

Made for fun by [@saloninahak](https://saloninahak.framer.website).

- Word sprint scores a guess with [GloVe](https://nlp.stanford.edu/projects/glove/) word vectors (Pennington, Socher and Manning, 2014), public domain under the PDDL. How they were shrunk is in `packages/game-logic/data/README.md`.
- The rock paper scissors pictures are real photos from Wikimedia Commons, cut out and given a border: hands by Fluff and Sertion and scissors by ZooFari (CC BY-SA 3.0), paper by Turinboy (CC BY 2.0), rock by Slashme (CC0). The details are in `apps/web/src/assets/rps/LICENSE`.
