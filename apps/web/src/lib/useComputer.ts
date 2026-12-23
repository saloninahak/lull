import { useEffect, useState } from 'react';
import type { BotLevel, BotOptions, Player, Status } from '@lull/game-logic';
import { copy } from '../copy';
import { play as sound, type Cue } from './sound';

/** who you're playing on this screen: a friend beside you, or the computer at a level */
export type Opponent = 'friend' | BotLevel;

/** a short pause before the computer moves, so its move reads as a move */
const THINK_MS = 550;

type Game<S, M> = {
  state: S;
  status: Status;
  play: (move: M, by?: string) => string | null;
  undo: (until?: unknown) => void;
  restart: (fresh: S) => void;
};

/**
 * the computer for a two-player game on one screen. you are the first
 * player, the computer is the second. it moves on its own turn, and undo
 * goes back to your last move.
 */
export function useComputer<S, M>({
  game,
  players,
  status: statusOf,
  think,
  fresh,
  moveSound = 'tick',
}: {
  game: Game<S, M>;
  players: readonly Player[];
  /** the game's own status, to look back through earlier states on undo */
  status: (state: S) => Status;
  think: (state: S, me: string, level: BotLevel, options: BotOptions) => M | null;
  /** a new game, for when the opponent changes */
  fresh: () => S;
  /** what the computer's move sounds like. null when the board makes its own sound. */
  moveSound?: Cue | null;
}) {
  const [opponent, setOpponentState] = useState<Opponent>('friend');
  const vsComputer = opponent !== 'friend';
  const you = players[0]!.id;
  const computer = players[1]!.id;
  const { state, status, play } = game;

  const computerTurn = vsComputer && !status.over && status.turn === computer;
  const yourTurn = vsComputer && !status.over && status.turn === you;

  useEffect(() => {
    if (!computerTurn || !vsComputer) return;
    const level = opponent as BotLevel;
    const timer = window.setTimeout(() => {
      const move = think(state, computer, level, {
        random: Math.random,
        now: () => performance.now(),
      });
      if (move === null) return;
      if (play(move) === null && moveSound) {
        sound(moveSound);
      }
    }, THINK_MS);
    return () => window.clearTimeout(timer);
    // `think` and `moveSound` are fixed per screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computerTurn, vsComputer, opponent, state, computer, play]);

  const setOpponent = (next: Opponent) => {
    setOpponentState(next);
    game.restart(fresh());
  };

  /** a player's name as this screen shows it */
  const nameOf = (id: string | undefined, plain: string) =>
    !vsComputer ? plain : id === computer ? copy.bot.name : id === you ? copy.room.you : plain;

  /** the line for the current turn, or null to keep the screen's own */
  const turnLine = computerTurn ? copy.bot.thinking : yourTurn ? copy.room.yourTurn : null;

  /** the big result line: "you win" rather than "you wins" */
  const resultLine = (winner: readonly string[]) =>
    vsComputer && winner.length === 1
      ? winner[0] === you
        ? copy.room.youWin
        : copy.bot.wins
      : null;

  const undo = vsComputer ? () => game.undo((s: S) => statusOf(s).turn === you) : () => game.undo();

  return {
    opponent,
    setOpponent,
    vsComputer,
    computerTurn,
    yourTurn,
    you,
    computer,
    nameOf,
    turnLine,
    resultLine,
    undo,
  };
}
