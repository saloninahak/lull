import { connect4, connect4Bot, landingRow, playerLook, type Player } from '@lull/game-logic';
import { OpponentPicker } from '../../components/OpponentPicker';
import { PillButton } from '../../components/PillButton';
import { PlayerRow, type SeatView } from '../../components/PlayerRow';
import { copy } from '../../copy';
import { useGameSounds } from '../../lib/gameSounds';
import { nudge } from '../../lib/nudge';
import { navigate } from '../../lib/router';
import { useComputer } from '../../lib/useComputer';
import { usePassAndPlay } from '../../lib/usePassAndPlay';
import { BelowBoard, GameScreen } from '../game/GameScreen';
import { MyTurn, StatusLine } from '../game/StatusLine';
import { Connect4Board } from './Connect4Board';

/** on one screen the players are 1 and 2. 1 goes first. */
const PLAYERS: Player[] = [
  { id: '1', name: '1' },
  { id: '2', name: '2' },
];

const LOOKS = [playerLook('connect4', 0), playerLook('connect4', 1)] as const;
const COLORS = [LOOKS[0].color, LOOKS[1].color] as const;

const fresh = () => connect4.init(PLAYERS);

export default function Connect4Screen() {
  const game = usePassAndPlay(connect4, fresh);
  const { state, status } = game;
  const vs = useComputer({
    game,
    players: PLAYERS,
    status: connect4.status,
    think: connect4Bot,
    fresh,
    // the board ticks as each disc lands
    moveSound: null,
  });
  useGameSounds(status, vs.vsComputer ? vs.you : undefined);

  const again = () => game.restart(fresh());

  const name = (id: string | undefined) =>
    vs.nameOf(id, PLAYERS.find((p) => p.id === id)?.name ?? '');
  const seats: SeatView[] = PLAYERS.map((p, i) => ({ ...p, name: name(p.id), ...LOOKS[i]! }));

  // whose seat index is it? 0 = player 1, 1 = player 2. no ghost disc on the computer's go.
  const activeSeat =
    status.over || vs.computerTurn
      ? null
      : (PLAYERS.findIndex((p) => p.id === status.turn) as 0 | 1);

  return (
    <MyTurn.Provider value={vs.yourTurn}>
      <GameScreen
        accent="red"
        rules="connect4"
        title={copy.games.connect4.title}
        subtitle={vs.vsComputer ? copy.bot.computer : undefined}
        options={
          <>
            <OpponentPicker value={vs.opponent} onChange={vs.setOpponent} />
            <PillButton variant="ghost" onClick={() => navigate('/new?game=connect4')}>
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

        {/* the same board from game to game: starting again tips the discs out of the bottom */}
        <Connect4Board
          state={state}
          colors={COLORS}
          ghost={activeSeat}
          onColumn={(col, el) => {
            if (status.over || vs.computerTurn || landingRow(state.board, col) < 0) {
              return nudge(el);
            }
            if (game.play({ col })) nudge(el);
          }}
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
