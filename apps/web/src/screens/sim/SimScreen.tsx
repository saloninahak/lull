import { playerLook, sim, simBot, type Player } from '@lull/game-logic';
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
import { SimBoard } from './SimBoard';

/** on one screen the players are a and b. a goes first. */
const PLAYERS: Player[] = [
  { id: 'a', name: 'a' },
  { id: 'b', name: 'b' },
];
const LOOKS = [playerLook('sim', 0), playerLook('sim', 1)] as const;
const COLORS = [LOOKS[0].color, LOOKS[1].color] as const;

const fresh = () => sim.init(PLAYERS);

export default function SimScreen() {
  const game = usePassAndPlay(sim, fresh);
  const { state, status } = game;
  const vs = useComputer({
    game,
    players: PLAYERS,
    status: sim.status,
    think: simBot,
    fresh,
    // the board draws and sounds each line itself
    moveSound: null,
  });
  useGameSounds(status, vs.vsComputer ? vs.you : undefined);
  const again = () => game.restart(fresh());

  const name = (id: string | undefined) => vs.nameOf(id, id ?? '');
  const seats: SeatView[] = PLAYERS.map((p, i) => {
    const n = state.edges.filter((e) => e === i).length;
    return {
      ...p,
      name: name(p.id),
      ...LOOKS[i]!,
      caption: copy.sim.lines(n),
      captionLabel: `${name(p.id)}, ${copy.sim.lines(n)}`,
    };
  });

  return (
    <MyTurn.Provider value={vs.yourTurn}>
      <GameScreen
        accent="amber"
        rules="sim"
        title={copy.games.sim.title}
        subtitle={vs.vsComputer ? copy.bot.computer : undefined}
        options={
          <>
            <OpponentPicker value={vs.opponent} onChange={vs.setOpponent} />
            <PillButton variant="ghost" onClick={() => navigate('/new?game=sim')}>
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
            sub={copy.sim.closed(name(PLAYERS[state.loser!]!.id))}
          />
        ) : (
          <StatusLine text={vs.turnLine ?? copy.play.turn(name(status.turn))} />
        )}

        <SimBoard
          key={game.round}
          state={state}
          colors={COLORS}
          round={game.round}
          mover={status.over || vs.computerTurn ? null : state.turn}
          onEdge={(edge, el) => {
            // the bot's turn, a dot with nowhere to go, a drawn line: a quiet nudge
            if (vs.computerTurn || edge < 0 || game.play({ edge })) nudge(el);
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
