import { useState } from 'react';
import {
  playerLook,
  tictactoe,
  tictactoeBot,
  type Player,
  type TicTacToeVariant,
} from '@lull/game-logic';
import { CatDoodle } from '../../components/doodles';
import { OpponentPicker } from '../../components/OpponentPicker';
import { PillButton } from '../../components/PillButton';
import { PlayerRow, type SeatView } from '../../components/PlayerRow';
import { Segmented } from '../../components/Segmented';
import { Tally } from '../../components/Tally';
import { copy } from '../../copy';
import { useGameSounds } from '../../lib/gameSounds';
import { nudge } from '../../lib/nudge';
import { navigate } from '../../lib/router';
import { useComputer, type Opponent } from '../../lib/useComputer';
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
    // the board draws and sounds each mark itself
    moveSound: null,
  });
  useGameSounds(status, vs.vsComputer ? vs.you : undefined);

  // who took each game, kept as tally marks while this screen is open. a new opponent or a
  // new board is a new series. undoing a win takes its mark back.
  const [taken, setTaken] = useState<Record<number, string | null>>({});
  const winner = status.winner?.[0] ?? null;
  if ((taken[game.round] ?? null) !== winner) setTaken({ ...taken, [game.round]: winner });
  const winsOf = (id: string) => Object.values(taken).filter((w) => w === id).length;

  const again = () => game.restart(fresh(variant));
  const changeVariant = (v: TicTacToeVariant) => {
    setVariant(v);
    setTaken({});
    game.restart(fresh(v));
  };
  const changeOpponent = (next: Opponent) => {
    vs.setOpponent(next);
    setTaken({});
  };

  const onCell = (cell: number, el: HTMLElement) => {
    // a taken square, a finished game or the bot's turn: a quiet nudge. the board does the drawing.
    if (status.over || vs.computerTurn || game.play({ cell })) nudge(el);
  };

  const name = (id: string | undefined) =>
    vs.nameOf(id, PLAYERS.find((p) => p.id === id)?.name ?? '');
  const seats: SeatView[] = PLAYERS.map((p, i) => ({
    ...p,
    name: name(p.id),
    ...playerLook('tictactoe', i),
    caption: <Tally count={winsOf(p.id)} />,
    captionLabel: copy.tictactoe.wins(name(p.id), winsOf(p.id)),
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
            <OpponentPicker value={vs.opponent} onChange={changeOpponent} />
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
          <StatusLine
            big
            text={copy.play.draw}
            sub={copy.tictactoe.catsGame}
            doodle={<CatDoodle />}
          />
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
