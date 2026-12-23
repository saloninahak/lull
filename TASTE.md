# Taste

The single source of truth for how Lulll looks, sounds, moves and talks. If a choice isn't covered here, ask which side of this file it would land on, then pick that side.

Everything below was taken from the code as built (`styles/index.css`, `copy.ts`, `lib/motion.ts`, `lib/sound.ts`, `lib/music.ts`, `components/*`). Where a rule has a home in code, the file is named, so the file and the code can be checked against each other.

> **Open item:** the original reference list (the sites, apps, objects and moods that set this taste) is not in the repo. The code comments point to a design spec with numbered sections (3.x design, 4 voice, 5.x behavior, 6 storage, 7.x boards), but that document was never committed. Section 9 below is left for you to fill in. Nothing in it has been guessed.

---

## 1. The one sentence

**A quiet little place to kill time with friends.** The games we used to play on the back of notebooks, with none of the noise of the internet around them.

Every decision answers to that. If something makes the product louder, busier, more ambitious or more "engaging", it is wrong.

## 2. Principles

1. **Calm over exciting.** No flashing, no shaking, no confetti, no urgency. Nothing shouts.
2. **The board is the hero.** The game sits centered. Chrome (title, options, settings, dock) is small and pushed to the edges.
3. **Paper, not software.** Pencil strokes, hairlines, a dot-grid page, a wooden tick. Things feel drawn and placed, not rendered.
4. **One strong thing per screen.** One solid action, one accent color, one focal point.
5. **Honest and plain.** Say what happened. No tricks, no dark patterns, no hype.
6. **Nothing is taken from you.** No accounts, no ads, no leaderboards, no tracking, no cookies. Only name, theme, sound setting and a random player id stay on the device.
7. **Everyone can play.** Keyboard-playable, visible focus, labelled cells, no meaning carried by color alone, reduced motion respected.
8. **Small and light.** Home stays light, every other screen loads on demand. Audio is synthesized, so there are no audio files.

## 3. Visual language

### 3.1 Shape and surface
- Soft pills for actions, rounded cards for content, **hairline borders** (`rgba(0,0,0,.07)` light, `rgba(255,255,255,.08)` dark).
- Shadows are very soft and never heavy: `shadow-calm` at rest, `shadow-lift` on hover only.
- Radii: `sm 10px`, `md 18px`, `lg 28px`, `pill 999px`.
- Touch targets are **44px** tall (`h-11`) so everything is a comfortable thumb target.
- Modals are a small card over a soft wash (`ink` at 18%), **no blur**.

### 3.2 Color
Almost everything is black, white and gray. Color is rare and carries meaning.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` / `paper` | `#ffffff` | `#0a0a0a` | page |
| `bg-soft` | `#fafafa` | `#101010` | hover and quiet fills |
| `surface` | `#ffffff` | `#141414` | cards |
| `text` / `ink` | `#0a0a0a` | `#f5f5f5` | text, the one strong button |
| `text-muted` | `#727277` | `#8a8a8f` | metadata (darkened so small text passes 4.5:1) |
| `text-faint` | `#b8b8bd` | `#55555a` | decoration only, never meaningful text |
| `blue` | `#0a8fe0` | `#3a9de4` | |
| `amber` | `#f59e0b` | `#eaa53a` | |
| `red` | `#e5173f` | `#e8475f` | |
| `green` | `#10b981` | `#34b98c` | |
| `graphite` / `stone` | `#3a3a3f` / `#a8a29e` | `#c9c9cd` / `#8f8a85` | neutral player tones |

Rules:
- **Four accents, one per game.** A screen uses exactly one, set with `data-accent`. It drives small details and the focus ring. Without one, the accent is plain ink.
- Dark mode uses the same accents, slightly softened. It follows the in-app switch on `<html data-theme>`, not the OS, and is set before first paint (`public/theme.js`) so there is no flash.
- The Tailwind palette is **removed**. Only these tokens exist, so off-palette color can't creep in.
- Text on a filled player dot uses a paired `--on-*` token for contrast.

### 3.3 Type
- **Display:** Instrument Serif. Tight (`-0.02em`), line-height 1, regular weight. Used for the wordmark, big moments and the number just called in bingo. Warm and a little editorial.
- **UI:** Geist Variable. Buttons are `text-sm`, medium weight, `-0.005em`.
- **Numbers and captions:** Geist Mono, 11px, tabular figures, for scores and piece counts.
- **Metadata (`meta`):** 12px, gray, slightly open tracking (`0.02em`).
- The title is lowercase-leaning copy in a serif with a single colored full stop: `Lulll` + blue `.`

### 3.4 Texture
- A **faint dot grid** on home (`22px` spacing, dots at 8% black), like dotted notebook paper. It's a hard-edged radial gradient, so dots stay crisp.
- Boards are inline SVG: thin lines, small points, generous cells. Tic tac toe is a hairline grid, not boxes. Squares uses small dots and thin lines. Morris is three squares joined at the middles.
- **Stickers drawn in code.** Board pieces and tiles (connect four discs, morris pieces, a claimed box in squares, the numbers in zip, the letters in word wheel, the start letter in word chain) are die-cut stickers like the photos: a white border (`--sticker-edge`), a hairline just outside it (`--sticker-rim`) and a soft shadow (`--sticker-shadow`). In svg they come from `components/pieces.tsx`; in html, from the `tile` utility. The second player's pieces still differ by shape (a hollow center, a dashed line), never only by color.
- **The one place with photographs is rock paper scissors.** Real photos, cut out and given a white die-cut border, laid on the page like stickers (`assets/rps/`). The border is part of the picture; the soft shadow is drawn in CSS (`sticker` in `styles/index.css`) so it follows the shape. Each file is a few tens of KB and loads only with that screen. Their credits are in `assets/rps/LICENSE` and at the bottom of the game's rules. A new photo needs the same: a cut-out, a border, a licence that allows it, and a credit.
- Players are small **dots** (circle or rounded-square shapes plus color, so color is never the only signal). Up to eight fit on a phone using the compact size.

### 3.5 Layout
- **Home:** title block on the left (sticky on desktop), a grid of cards on the right (1, 2 or 3 columns), settings top-right, a floating dock at the bottom. Max width 1240px.
- **In a game:** board centered. Title and options small, top-left. Theme and sound top-right. A floating dock holds home, undo and start again.
- **Lobby:** one centered surface, the room code, the player dots, one pill.
- **Dock:** a floating pill at bottom center with a hairline and soft shadow. It holds a few actions and nothing else. It respects the phone's safe area. Exactly one item is stronger (`ink` fill). Toggles that are on get a soft tint so they never compete with it.
- Cards can be **dragged into any order and pinned**. The order stays on the device. This is the one bit of customization, and it's deliberately low-key.

### 3.6 Buttons
- `solid`: the one strong action on a screen (ink on paper).
- `quiet`: secondary, sits on a surface with a hairline.
- `ghost`: almost nothing until hovered.
- Press feedback is a `0.98` scale (`0.97` in the dock), only when motion is allowed. Disabled is 40% opacity.

## 4. Motion

All motion uses the shared curves in `lib/motion.ts`. Keep every screen on them.

| Name | Value | Feel |
| --- | --- | --- |
| `settle` | spring, stiffness 260, damping 28 | a piece coming back to rest |
| `slap` | spring, stiffness 430, damping 25, mass 0.85 | a sticker pressed on: pieces, tiles, digits, the turn ring sliding between players |
| `lift` / `press` | springs, 420/22 and 600/30 | reached for, tapped |
| `breathe` | 1.9s ease-in-out, looping | something held or waiting |
| `HOP` + `hopTiming` | 0.46s up and back, staggered | a happy hop along a win, a finished row |
| `softSettle` | spring, stiffness 260, damping 18 | a touch more give, for the box fill's tiny overshoot |
| `reveal` | 240ms, `cubic-bezier(.22, 1, .36, 1)` | reveals and hovers |
| `stroke` | 200ms, `cubic-bezier(.33, 0, .2, 1)` | pencil strokes: lines and marks drawing themselves |

Rules:
- **Things draw themselves.** Lines and marks animate their path length, like a pencil. Icon strokes draw in and out.
- Pieces **drop and settle**. A mill **pulses once** and a thin line glows between the pieces. Removed pieces **fade and shrink**. The called bingo number gets a gentle flip.
- Cards lift `2px` on hover with a slightly deeper shadow.
- A rejected move gets a **quiet nudge**: a tiny opacity pulse (`1 → .3 → 1`, 320ms). No shake, no message (`lib/nudge.ts`).
- **Every game plays a little, the way rock paper scissors does.** Pieces and tiles are stickers: they land with a quick spring and a small overshoot (`slap`), lift when reached for and press when tapped. Lines and marks are pencil strokes that draw themselves. A point scored pops on the caption with a small "+1". A win strikes through in pencil, then the winning pieces hop one after another (`HOP`) and a glint crosses them, while the rest step back. The winner's dot hops and gets a soft glow in the accent. Each board makes its own sounds, so a room hears the other players' moves too.
- **Rock paper scissors** keeps its photos and its shake on the beat.
- It is still calm: no screen shake, no confetti, no spinning, no flashing. The only loops are something held or waiting: whoever's turn it is breathes slowly, a piece you picked up breathes, a held disc bobs, the thinking dots pulse.
- **Reduced motion:** movement turns off, opacity fades stay (`MotionConfig reducedMotion="user"`). Paths fade in instead of drawing. Stickers just fade in and out. Glints are not drawn at all.

## 5. Sound

Sound is off by default, has its own switches, and never blocks play. All of it is generated live with the Web Audio API, so there are no files.

**Effects** (`lib/sound.ts`): tiny, soft, tactile, under 200ms, low volume.
- `tick`: a wooden tick (piece placed, disc dropped)
- `line`: a pencil scratch (line or stroke drawn)
- `chime`: a gentle chime (box, mill, word found, cell filled)
- `cross`, `ring`, `strike`, `erase`: pencil on paper (an x, an o, a line through a win, a mark rubbed out)
- `stamp`: a sticker pressed on (a box taken, a number daubed, a word set down)
- `pip`: a letter turning up
- `turn`, `win`, `lose`, `pop`

**Music** (`lib/music.ts`): a slow film-score afternoon, in an Indian classical register.
- A **tanpura drone** underneath, plucked sa-pa on repeat so it never stops.
- A **bansuri-like flute** playing a few slow notes, sliding between them, then resting.
- An occasional quiet **santoor** shimmer up high.
- Everything sits on the pentatonic **sa re ga pa dha** (sa is D3, just-intonation ratios), so no two notes clash. A low-pass filter and a long reverb keep it soft: nothing sharp or beepy.
- It fades out when the tab is hidden. Music and effects are separate switches.

## 6. Voice

From the header of `copy.ts`: **lowercase-leaning, short, calm, honest.** No exclamation marks, no emoji, no "oops".

- Sentence case everywhere ("Start a room", not "Start A Room").
- Every string lives in `copy.ts`, so the voice stays one voice.
- Plain verbs, short lines, a dry sense of humor. The game blurbs are the template:
  - "The back-of-the-notebook classic."
  - "Bad drawings, wild guesses."
  - "Nine boxes and a cup of chai."
  - "Sudoku, but with a few arrows."
- Results are matter-of-fact and warm: "Good game." "A draw." "Fair enough." "A wash. Go again." "Nicely done."
- Be honest about the system: "Waking the rooms up. The first one can take a minute." "Rooms live in memory and close soon after everyone leaves. Nothing is kept."
- Errors say what's needed, not what went wrong: "It has to start with that letter." "Three letters or more, letters only."
- Hints are explained with their cost: "Hint, costs a miss."
- Sign-off: "Made for fun · adios", "with love, boredom and AI".
- Accessibility copy is written as carefully as visible copy: every cell, edge and letter has a spoken label.

## 7. Behavior and product feel

- **No accounts.** Friends join with a name. The host starts the game. If the host leaves, the next person takes over. A dropped connection holds your seat for two minutes, and a refresh puts you back in it.
- **Rooms are ephemeral.** In memory, closed soon after everyone leaves, nothing stored.
- **The server judges every move.** Hidden information (a bingo card, a secret word) is never sent to anyone who shouldn't see it. The browser only draws what it's told.
- **Undo exists only where it makes sense.** On one device it steps back. In a room, it's a request to take a move back.
- **Every game works every way it can.** Solo with hints, two on one screen, or in a room, each person on their own device. Up to eight in a room, extras watch in turn. Where hands or cards must stay hidden, a shared screen can't work: bingo is a room, and rock paper scissors is the bot on your own, or a room.
- **The bot plays fair.** It gets only what a person would know: the board, or for rock paper scissors only the throws of earlier rounds, never the one in play. Easy, medium and hard are about how well it plays, never about knowing more than you do.
- **Puzzles are generated fresh** and each has exactly one solution.
- **Never punish.** No scores that shame, no timers that nag on games that are meant to be slow. A guess in Word sprint says how close it is, and never that you are wrong.
- **Teach inline.** Every game has a short "How to play", a few plain lines each.
- **Hover hints show danger gently:** a box with three sides gets a faint tint, and hovering a line that would close your own triangle faintly shows that triangle.

## 8. Do and don't

| Do | Don't |
| --- | --- |
| One accent, one strong button per screen | Rainbow UI, several primary actions |
| Hairlines and very soft shadows | Heavy shadows, thick borders, blur |
| Pencil-draw, sticker slap, one hop and a glint | Shake, confetti, spin, endless bouncing |
| Short, dry, lowercase-leaning copy | Exclamation marks, emoji, "oops", hype |
| Sound that's off until asked, soft when on | Autoplay, sharp or beepy sounds |
| Color plus shape plus label | Color as the only signal |
| Board in the center, chrome at the edges | Panels, sidebars and chatter around the board |
| Reduced motion and keyboard parity | Mouse-only or motion-only interactions |
| Say plainly what happened | Streaks, nags, leaderboards, upsells |

## 9. References (to fill in)

The code gives clues about where this came from. These are observations, **not** the confirmed reference list. Replace this section with the real one.

Observed influences in the build:
- Indian classical instruments and scale (tanpura, bansuri, santoor, sa re ga pa dha), chai in the copy.
- Notebook and school-desk nostalgia: dotted paper, pencil strokes, tic tac toe, Sim, Name place animal thing.
- A contemporary, minimal product aesthetic: hairlines, near-black and white, Geist plus a display serif, a floating pill dock.

Your references (fill in):

| Reference | What it gave us | Link or screenshot |
| --- | --- | --- |
| _e.g. a site or app_ | _e.g. the floating dock, the hairline cards_ | |
| | | |
| | | |

Screenshots of the current state live in `.shots/` (light and dark, per game, per player). Use them as the visual ground truth when checking a change against this file.

## 10. Checklist before shipping any screen

- [ ] Uses only the color tokens, with exactly one accent.
- [ ] One strong action, 44px targets, hairlines, soft shadow.
- [ ] Motion comes from `lib/motion.ts`, and has a reduced-motion fallback.
- [ ] Every string is in `copy.ts`, sentence case, no `!`, no emoji.
- [ ] Every interactive thing has a label and a visible focus ring, and works from the keyboard.
- [ ] No meaning rides on color alone.
- [ ] Sound is optional and soft. Nothing new is stored on the device.
- [ ] Checked in light and dark.
- [ ] Reads as calm. If it feels loud, remove something.
