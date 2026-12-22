# UX audit

Date: 24 Nov 2026. Version: the code in this repo after the Bot and "anyone can pick the game" changes.

Since then: Consequences and One-word story were removed (they are in the checks below because they were there when it was done), Word sprint was added, and Rock paper scissors got new picture stickers and motion, and a bot to play on your own.

## How it was checked

- Read the code for every screen, shared component, the room rules and the server.
- Drove the running app in Chromium with Playwright at phone size (390×844, touch) and desktop size (1280×800), light theme.
- Pages: home, 5 same-screen games, 5 solo games, start a room, join, unknown room, unknown path, and real two-person rooms for tic tac toe, connect four, pictionary, name place animal thing, word chain, hangman, bingo and one-word story.
- Measured: horizontal overflow, tap target size, missing accessible names, text under 12px, console errors.

Not checked: dark theme, a real phone (iOS Safari especially), screen readers, slow or flaky networks, more than two people in a room.

## What already works

- No horizontal overflow on any page, at either size.
- No console errors on any page.
- Every button, link and field has an accessible name. Nothing was unnamed.
- The room flow (join with a name, share a code, lobby, start) is short and clear.
- A wrong room code gives a plain message and a way out.
- Keyboard play, visible focus and reduced motion are in place.
- The turn cue is now loud: a dark "Your turn" pill, a next-step line, and the tab title.

## High

### 1. Players are never named inside a game
In every room game the player row shows a coloured dot with one initial. Tic tac toe adds "x" and "o". Connect four adds nothing. Names appear only in the lobby, in 11px gray text.
"Ana is thinking" tells you who is moving, but you must match "Ana" to a dot yourself. Two friends whose names start with the same letter are told apart only by colour.
Fix: put the name under each dot, at 13px or more.

### 2. Reconnecting gives up too early, and taps are lost silently
`useRoom` retries with a growing delay and stops after 10 tries. The delays add up to about 52 seconds. The server holds a seat for 2 minutes, and the code comment says 3.
After that the player sees "Couldn't reach the room" and must reload.
There is no retry when the tab comes back or the network returns, which is how a phone that locked its screen behaves.
While the connection is down, `send` does nothing and says nothing. A tap on the board looks ignored.
Fix: retry for the full seat hold, retry on `visibilitychange` and `online`, and show "Reconnecting, your move will go when you're back" instead of dropping the tap.

### 3. A stuck game can't be ended
Tic tac toe, Squares, Nine men's morris, Connect four, Sim, Bingo, Rock paper scissors and the Hangman word-setter have no clock. If one friend goes quiet, everyone waits.
"Pick another game" appears only after a game ends. The dock has Home and Undo only.
The only way out is for that person to leave, which ends the game for good once their seat expires.
The rules now allow any player to go back to the lobby at any time, but the screens don't offer it yet.
Fix: an "End this game" action in the dock, with a confirm, available to everyone in the room.

### 4. Sharing the room is the weakest control on the screen
"Share link" is gray ghost text and doesn't look tappable. The 4-letter code can be selected but not tapped to copy.
Pasting the link in a group chat shows a generic preview: the page has no `og:image` and no room context.
Fix: make Share a real pill, make the code tap-to-copy, add an `og:image`.

## Medium

### 5. Controls under 44px
The project's own rule is 44px. Measured: every segmented control is 36px tall (Friend/Bot, Easy/Medium/Hard, 3×3/5×5, rounds, seconds, board size). Sudoku cells are 38px on a phone and 33px on desktop. Cell size is understandable. The segmented controls are not.

### 6. Text under 12px carries real information
11px: player names in the lobby, scores, "In hand 9 · On board 0" in morris, "0/4" in name place animal thing, bingo letters.

### 7. Light gray used for text that matters
`text-faint` (#b8b8bd, about 1.9:1 on white) is documented as decoration only, but it carries meaning in:
- name place animal thing: a "0" score and empty answers
- hangman: letters already used
- sudoku and futoshiki: finished digits in the number pad
- rock paper scissors: captions
The tic tac toe grid lines are also very light (non-text contrast under 3:1).

### 8. Home is a long list with no signposts
On a phone the home page is 5,109px tall: 18 cards in one column, with no groups and no search.
A card doesn't say how many people it needs or whether it opens a room, a same-screen game or a solo puzzle.
Drag to reorder uses HTML5 drag, which doesn't work on touch, and its hint is shown on desktop only. The pin icon is shown on every card on touch screens.

### 9. Blank screens and silent fallbacks
- The loading fallback for every game is `null`, so a slow phone shows a white page while the game loads.
- Any unknown address, for example an old `/play/skribbl` bookmark, shows Home with no explanation.

### 10. Hangman
- The secret word is typed in a password field: you can't check your typing, and password managers may offer to save it.
- While the setter chooses, everyone waits with no clock.
- "Word 1 of 2, set by You" has a capital "You" mid-sentence.

### 11. Bot screen on a phone
The options wrap onto three rows and push the board down. "Play with friends" is plain gray text that doesn't look tappable.

### 12. Theme ignores the phone's setting
The first visit is always light, even on a phone set to dark. The page declares `color-scheme: light dark`, but `theme.js` ignores it.

## Low

- Name place animal thing: the first field autofocuses, so a phone keyboard opens at once and covers the letter and the clock. Worth checking on a real phone. The home dock also overlaps the "Fill all four to say stop" hint, and a two-line title misaligns its accent dot.
- No visible countdown on a held seat: "Their seat is held for two minutes" has no timer.
- The lobby doesn't show who made the room.
- Cards can't be opened in a new tab. They are clickable articles, not links.

## Fixed during this audit

- **Rooms are a hangout, not a table with an owner.** Before, only the person who made the room could pick the game or start it. Everyone else waited ("Ana will start the next round"). Now anyone can **suggest** a game ("Ben suggests Hangman. Are you in?"). Everyone sees who is "In" and who is "Deciding", and when all of them tap "I'm in" the round starts by itself. If someone is slow, anyone can press "Start now". After a game, "Again?" works the same way ("Cat is up for another go"), and "Pick another game" takes the group back to the list. Nobody leaves and nobody needs a new code.
  Tested in real browsers at phone size with two and three friends: suggest, change the suggestion, all say yes, play, go again, and a slow third friend.
- **"You's turn"** read out by screen readers in Bot games, a bug from the Bot change. It now reads "Your turn".

## Suggested order

1. Names in the game (1), then reconnecting (2), then End this game (3).
2. Share link, tap-to-copy code, `og:image` (4).
3. Tap target size and text size (5, 6, 7) together, as one pass over `Segmented` and the caption style.
4. Home signposts: player count and mode on each card (8).
5. The rest.
