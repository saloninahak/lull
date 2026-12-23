import { useContext, useEffect, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { GAME_ACCENT, TAKEBACK_GAMES, type RoomView, type Status } from '@lull/game-logic';
import { PillButton } from '../../components/PillButton';
import { PlayerRow, type SeatView } from '../../components/PlayerRow';
import { copy } from '../../copy';
import { useGameSounds } from '../../lib/gameSounds';
import { slap } from '../../lib/motion';
import { useSecondsLeft, type Connection, type Refusal, type Send } from '../../lib/rooms';
import { BelowBoard, GameScreen } from '../game/GameScreen';
import { MyTurn, StatusLine, TurnText } from '../game/StatusLine';
import { seatViews, subtitleFor } from './seats';

export type RoomGameProps = {
  room: RoomView;
  connection: Connection;
  send: Send;
  /** server time minus ours, for countdowns */
  offset: number;
  /** the server's last "no" to this pc, counted so the same one twice still shows */
  refusal: Refusal;
};

/**
 * one line with a quiet clock beside it: "your turn  12". the seconds are
 * mono and muted, and for the last five they turn to ink and pop on each tick.
 */
export function ClockLine({
  text,
  deadline,
  offset,
}: {
  text: string;
  deadline: number | null;
  offset: number;
}) {
  const left = useSecondsLeft(deadline, offset);
  const mine = useContext(MyTurn);
  return (
    <div className="flex h-[84px] w-full items-center justify-center gap-3 text-center">
      <p className="sr-only" aria-live="polite">
        {text}
      </p>
      <span aria-hidden="true" className="inline-flex min-w-0">
        <TurnText mine={mine}>{text}</TurnText>
      </span>
      {left !== null ? (
        <motion.span
          key={left <= 5 ? left : 'calm'}
          aria-label={copy.room.secondsLeft(left)}
          initial={left <= 5 ? { scale: 1.45 } : false}
          animate={{ scale: 1 }}
          transition={slap}
          className={`inline-block font-mono text-[18px] font-medium tabular-nums transition-colors duration-200 ${
            left <= 5 ? 'text-ink' : 'text-muted'
          }`}
        >
          {left}
        </motion.span>
      ) : null}
    </div>
  );
}

type FrameProps = RoomGameProps & {
  /** small mono line under each player's dot */
  caption?: (id: string) => ReactNode;
  captionLabel?: (id: string, name: string) => string;
  /** each player's running score, so a point pops on their caption as it lands */
  score?: (id: string) => number;
  /** the line while playing. defaults to "your turn" / "ana is thinking" */
  line?: ReactNode;
  /** something quiet under the board while playing (recent calls, a clock) */
  below?: ReactNode;
  /**
   * the dock's undo for games where your moves are your own (a puzzle race).
   * turn games use it to ask for a take back instead.
   */
  undo?: { can: boolean; run: () => void };
  /**
   * keep the ending under wraps for a moment (no result line, no chime, no
   * "again?") while the board plays out its own reveal, e.g. the rps shake
   */
  hold?: boolean;
  /** how a draw ends in this game: its own line under "A draw.", and a small drawing beside it */
  drawn?: { sub?: string; doodle?: ReactNode };
  children: ReactNode;
};

/** a player's name as this pc shows it: "you" for yourself */
export function useNames(room: RoomView) {
  return (id: string | undefined) =>
    id === room.you ? copy.room.you : (room.seats.find((s) => s.id === id)?.name ?? '');
}

/**
 * the frame every room game shares: the players, one line about what's
 * happening, the board, and at the end "again?" for the host.
 */
export function OnlineFrame({
  room,
  connection,
  send,
  caption,
  captionLabel,
  score,
  line,
  below,
  undo,
  hold = false,
  children,
}: FrameProps) {
  const match = room.match!;
  const status: Status = hold && match.status.over ? { over: false } : match.status;
  useGameSounds(status, room.you);
  const nameOf = useNames(room);

  const seats: SeatView[] = seatViews(room, match.players).map((s) => ({
    ...s,
    caption: caption ? caption(s.id) : undefined,
    captionLabel: captionLabel ? captionLabel(s.id, s.name) : undefined,
    score: score ? score(s.id) : undefined,
  }));

  const winners = status.winner ?? [];
  const hasWinner = winners.length > 0;
  const result =
    hasWinner && winners.length === 1 && winners[0] === room.you
      ? copy.room.youWin
      : hasWinner
        ? copy.play.wins(winners.map(nameOf))
        : copy.play.draw;

  const myTurn = !status.over && status.turn === room.you;
  const playingLine =
    line ??
    (status.turn === room.you ? copy.room.yourTurn : copy.room.thinking(nameOf(status.turn)));
  // what to do next, shown under "your turn" for the games that use the default line
  const nextHint = !line && myTurn ? copy.room.yourMove[room.game] : undefined;

  // when the tab is in the background, the title says it's your turn
  const gameTitle = copy.games[room.game].title;
  useEffect(() => {
    if (!myTurn) return;
    document.title = `${copy.room.turnTitle} · ${gameTitle} · ${copy.name}`;
    return () => {
      document.title = `${gameTitle} · ${copy.name}`;
    };
  }, [myTurn, gameTitle]);

  // taking a move back: the mover asks from the dock, the others answer here
  const takebackGame = TAKEBACK_GAMES.includes(room.game);
  const ask = match.takeback;
  const iAsked = ask?.by === room.you;
  const toAnswer = ask !== null && !iAsked && match.players.includes(room.you);

  const slot = status.over
    ? 'again'
    : toAnswer
      ? 'answer'
      : iAsked
        ? 'asked'
        : below
          ? 'below'
          : null;

  const isReconnecting = connection === 'reconnecting';

  return (
    <MyTurn.Provider value={myTurn}>
      <GameScreen
        accent={GAME_ACCENT[room.game]}
        title={copy.games[room.game].title}
        subtitle={subtitleFor(room, connection)}
        rules={room.game}
        {...(undo
          ? { onUndo: undo.run, canUndo: undo.can }
          : takebackGame
            ? {
                onUndo: () => send({ t: 'takeback' }),
                canUndo: match.canTakeBack,
                undoLabel: copy.room.askTakeBack,
              }
            : {})}
      >
        {/* reconnecting overlay: subtle top banner so the board stays visible */}
        {isReconnecting ? (
          <div className="w-full max-w-md rounded-md bg-paper-soft px-4 py-2 text-center mb-2">
            <p className="meta">{copy.room.reconnecting}</p>
          </div>
        ) : null}

        <PlayerRow
          seats={seats}
          active={status.over ? undefined : status.turn}
          winners={status.winner}
          compact={seats.length > 4}
        />

        {status.over && hasWinner ? (
          <StatusLine big text={result} sub={copy.play.goodGame} />
        ) : status.over && status.draw ? (
          <StatusLine big text={copy.play.draw} sub={copy.play.fairEnough} />
        ) : status.over && !line ? (
          // over with no winner and no draw, and the game has no ending line of its own
          <StatusLine big text={copy.play.gameOver} sub={copy.play.goodGame} />
        ) : typeof playingLine === 'string' ? (
          <StatusLine text={playingLine} sub={nextHint} />
        ) : (
          <div className="flex min-h-[84px] w-full items-center justify-center">{playingLine}</div>
        )}

        {children}

        <BelowBoard show={slot}>
          {slot === 'again' ? (
            <AfterGame room={room} send={send} />
          ) : slot === 'answer' ? (
            <>
              <p className="w-full text-center text-[15px] font-medium text-ink">
                {copy.room.wantsTakeBack(nameOf(ask!.by))}
              </p>
              <PillButton onClick={() => send({ t: 'answer', accept: true })}>
                {copy.room.letThem}
              </PillButton>
              <PillButton variant="quiet" onClick={() => send({ t: 'answer', accept: false })}>
                {copy.room.keepIt}
              </PillButton>
            </>
          ) : slot === 'asked' ? (
            <p className="text-[15px] text-ink">{copy.room.asked}</p>
          ) : (
            below
          )}
        </BelowBoard>
      </GameScreen>
    </MyTurn.Provider>
  );
}

/**
 * what everyone sees under a finished game. "Again?" is a yes, not a command:
 * the others see who is up for it, and the next round starts as soon as
 * everyone has said so, or whoever is waiting can start it anyway. anyone can
 * also go back and suggest a different game. nobody has to join again.
 */
export function AfterGame({ room, send }: { room: RoomView; send: Send }) {
  const here = room.seats.filter((s) => s.connected);
  const iAmIn = room.ready.includes(room.you);
  const others = here.filter((s) => s.id !== room.you);
  const upForIt = others.filter((s) => room.ready.includes(s.id)).map((s) => s.name);
  const waitingOn = others.filter((s) => !room.ready.includes(s.id)).map((s) => s.name);
  // on your own there is nobody to ask
  const alone = here.length < 2;

  return (
    <div className="flex w-full flex-col items-center gap-3">
      {iAmIn && waitingOn.length > 0 ? (
        <p className="text-center text-[15px] text-ink">{copy.room.waitingOn(waitingOn)}</p>
      ) : !iAmIn && upForIt.length > 0 ? (
        <p className="text-center text-[15px] text-ink">{copy.room.upForAnother(upForIt)}</p>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {iAmIn && !alone ? (
          <PillButton onClick={() => send({ t: 'start' })}>{copy.room.startNow}</PillButton>
        ) : (
          <PillButton onClick={() => send(alone ? { t: 'start' } : { t: 'ready', ready: true })}>
            {copy.play.again}
          </PillButton>
        )}
        <PillButton variant="quiet" onClick={() => send({ t: 'lobby' })}>
          {copy.room.pickAnother}
        </PillButton>
      </div>
    </div>
  );
}

/** for anyone in the room who isn't in this round */
export function Watching() {
  return <p className="meta max-w-[30ch] text-center">{copy.room.watchingRound}</p>;
}
