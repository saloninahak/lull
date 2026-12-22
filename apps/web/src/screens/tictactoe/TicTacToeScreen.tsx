import { useState } from 'react';
import {
  playerLook,
  tictactoe,
  tictactoeBot,
  type Player,
  type TicTacToeVariant,
} from '@lull/game-logic';
import { OpponentPicker } from '../../components/OpponentPicker';
import { PillButton } from '../../components/PillButton';
import { PlayerRow, type SeatView } from '../../components/PlayerRow';
import { Segmented } from '../../components/Segmented';
import { copy } from '../../copy';
import { useGameSounds } from '../../lib/gameSounds';
import { nudge } from '../../lib/nudge';
import { navigate } from '../../lib/router';
import { play } from '../../lib/sound';
import { useComputer } from '../../lib/useComputer';
import { usePassAndPlay } from '../../lib/usePassAndPlay';
import { BelowBoard, GameScreen } from '../game/GameScreen';
import { MyTurn, StatusLine } from '../game/StatusLine';
import { TicTacToeBoard } from './TicTacToeBoard';

/** on one screen the players are simply x and o. x goes first. */
const PLAYERS: Player[] = [
  { id: 'x', name: 'x' },
  { id: 'o', name: 'o' },
];

const VARIANTS: ReadonlyArray<{ value: TicTacToeVariant; label: string }> = [
  { value: 'classic', label: copy.tictactoe.sizes.classic },
  { value: 'five', label: copy.tictactoe.sizes.five },
];

const fresh = (variant: TicTacToeVariant) => tictactoe.init(PLAYERS, { variant });

export default function TicTacToeScreen() {
  const [variant, setVariant] = useState<TicTacToeVariant>('classic');
  const game = usePassAndPlay(tictactoe, () => fresh('classic'));
  const { state, status } = game;
  const vs = useComputer({
    game,
    players: PLAYERS,
    status: tictactoe.status,
    think: tictactoeBot,
    fresh: () => fresh(variant),
  });
  useGameSounds(status, vs.vsComputer ? vs.you : undefined);

  const again = () => game.restart(fresh(variant));
  const changeVariant = (v: TicTacToeVariant) => {
    setVariant(v);
    game.restart(fresh(v));
  };

  const onCell = (cell: number, el: HTMLElement) => {
    if (status.over || vs.computerTurn) return nudge(el);
    if (game.play({ cell })) nudge(el);
    else play('tick');
  };

  const name = (id: string | undefined) =>
    vs.nameOf(id, PLAYERS.find((p) => p.id === id)?.name ?? '');
  const seats: SeatView[] = PLAYERS.map((p, i) => ({
    ...p,
    name: name(p.id),
    ...playerLook('tictactoe', i),
  }));

  return (
    <MyTurn.Provider value={vs.yourTurn}>
      <GameScreen
        accent="blue"
        rules="tictactoe"
        title={copy.games.tictactoe.title}
        subtitle={vs.vsComputer ? copy.bot.computer : undefined}
        options={
          <>
            <OpponentPicker value={vs.opponent} onChange={vs.setOpponent} />
            <Segmented
              label={copy.tictactoe.size}
              options={VARIANTS}
              value={variant}
              onChange={changeVariant}
            />
            <PillButton variant="ghost" onClick={() => navigate('/new?game=tictactoe')}>
              {copy.solo.withFriends}
            </PillButton>
          </>
        }
        canUndo={game.canUndo}
        onUndo={vs.undo}
        onAgain={again}
      >
        <PlayerRow seats={seats} active={status.turn} winners={status.winner} />

        {status.winner ? (
          <StatusLine
            big
            text={vs.resultLine(status.winner) ?? copy.play.wins(status.winner.map(name))}
            sub={copy.play.goodGame}
          />
        ) : status.draw ? (
          <StatusLine big text={copy.play.draw} sub={copy.play.fairEnough} />
        ) : (
          <StatusLine text={vs.turnLine ?? copy.play.turn(name(status.turn))} />
        )}

        <TicTacToeBoard
          key={state.size}
          state={state}
          round={game.round}
          interactive={!vs.computerTurn}
          onCell={onCell}
        />

        <BelowBoard show={status.over ? 'again' : null}>
          <PillButton variant="quiet" onClick={again}>
            {copy.play.again}
          </PillButton>
        </BelowBoard>
      </GameScreen>
    </MyTurn.Provider>
  );
}
