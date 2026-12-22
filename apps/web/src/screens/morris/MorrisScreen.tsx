import { useState } from 'react';
import {
  counts,
  destinations,
  drawAvailable,
  morris,
  morrisBot,
  playerLook,
  removable as removableOf,
  stageOf,
  type Player,
  type Seat,
} from '@lull/game-logic';
import { OpponentPicker } from '../../components/OpponentPicker';
import { PillButton } from '../../components/PillButton';
import { PlayerRow, type SeatView } from '../../components/PlayerRow';
import { copy } from '../../copy';
import { useGameSounds } from '../../lib/gameSounds';
import { nudge } from '../../lib/nudge';
import { navigate } from '../../lib/router';
import { play } from '../../lib/sound';
import { useComputer } from '../../lib/useComputer';
import { usePassAndPlay } from '../../lib/usePassAndPlay';
import { BelowBoard, GameScreen } from '../game/GameScreen';
import { MyTurn, StatusLine } from '../game/StatusLine';
import { MorrisBoard } from './MorrisBoard';

/** on one screen the players are a and b. a goes first. */
const PLAYERS: Player[] = [
  { id: 'a', name: 'a' },
  { id: 'b', name: 'b' },
];

const LOOKS = [playerLook('morris', 0), playerLook('morris', 1)] as const;

const fresh = () => morris.init(PLAYERS);

export default function MorrisScreen() {
  const game = usePassAndPlay(morris, fresh);
  const { state, status } = game;
  const vs = useComputer({
    game,
    players: PLAYERS,
    status: morris.status,
    think: morrisBot,
    fresh,
  });
  useGameSounds(status, vs.vsComputer ? vs.you : undefined);
  const [picked, setPicked] = useState<number | null>(null);

  const turn = state.turn;
  const stage = stageOf(state, turn);
  const deciding = state.drawOffer !== null;
  const playing = !status.over && !deciding && !vs.computerTurn;

  // a pick only counts while it is still the mover's own piece and they are moving
  const selected =
    playing &&
    !state.removing &&
    stage !== 'placing' &&
    picked !== null &&
    state.board[picked] === turn
      ? picked
      : null;
  const targets = new Set(selected !== null ? destinations(state, selected) : []);
  const removable = new Set(playing ? removableOf(state) : []);

  const name = (id: string | undefined) => vs.nameOf(id, id ?? '');
  const seats = PLAYERS.map((p, i) => ({ name: name(p.id), ...LOOKS[i]! }));
  const boardSeats = [seats[0]!, seats[1]!] as const;

  const seatViews: SeatView[] = PLAYERS.map((p, i) => {
    const c = counts(state, i as Seat);
    return {
      id: p.id,
      ...seats[i]!,
      caption: copy.morris.counts(c.inHand, c.onBoard, c.lost),
      captionLabel: copy.morris.countsLabel(seats[i]!.name, c.inHand, c.onBoard, c.lost),
    };
  });

  const onPoint = (p: number, el: Element) => {
    if (!playing) return;
    if (state.removing) {
      if (game.play({ type: 'remove', at: p })) nudge(el);
      else play('chime'); // a piece taken after a mill
      return;
    }
    if (stage === 'placing') {
      if (game.play({ type: 'place', to: p })) nudge(el);
      // a move that makes a mill leaves you to remove a piece next
      else play(game.state.removing ? 'chime' : 'tick');
      return;
    }
    if (state.board[p] === turn) {
      setPicked(selected === p ? null : p);
      return;
    }
    if (selected !== null && state.board[p] === null) {
      const from = selected;
      if (game.play({ type: 'move', from, to: p })) nudge(el);
      else {
        setPicked(null);
        play(game.state.removing ? 'chime' : 'tick');
      }
      return;
    }
    nudge(el);
  };

  const again = () => {
    setPicked(null);
    game.restart(fresh());
  };
  const undo = () => {
    setPicked(null);
    vs.undo();
  };
  const setOpponent: typeof vs.setOpponent = (next) => {
    setPicked(null);
    vs.setOpponent(next);
  };

  const who = name(PLAYERS[turn]!.id);
  const line = state.removing
    ? copy.morris.remove(who)
    : stage === 'placing'
      ? copy.morris.place(who)
      : stage === 'flying'
        ? copy.morris.fly(who)
        : copy.morris.move(who);

  // against the computer, it answers a draw offer itself
  const below = status.over
    ? 'again'
    : deciding && !vs.vsComputer
      ? 'decide'
      : !vs.computerTurn && !deciding && drawAvailable(state)
        ? 'offer'
        : null;

  return (
    <MyTurn.Provider value={vs.yourTurn}>
      <GameScreen
        accent="red"
        rules="morris"
        title={copy.games.morris.title}
        subtitle={vs.vsComputer ? copy.bot.computer : undefined}
        options={
          <>
            <OpponentPicker value={vs.opponent} onChange={setOpponent} />
            <PillButton variant="ghost" onClick={() => navigate('/new?game=morris')}>
              {copy.solo.withFriends}
            </PillButton>
          </>
        }
        canUndo={game.canUndo}
        onUndo={undo}
        onAgain={again}
      >
        <PlayerRow seats={seatViews} active={status.turn} winners={status.winner} />

        {status.winner ? (
          <StatusLine
            big
            text={vs.resultLine(status.winner) ?? copy.play.wins(status.winner.map(name))}
            sub={copy.play.goodGame}
          />
        ) : status.draw ? (
          <StatusLine big text={copy.play.draw} sub={copy.play.fairEnough} />
        ) : vs.computerTurn ? (
          <StatusLine text={copy.bot.thinking} />
        ) : deciding ? (
          <StatusLine text={copy.morris.drawAsk(name(status.turn))} />
        ) : (
          <StatusLine text={line} />
        )}

        <MorrisBoard
          state={state}
          seats={boardSeats}
          round={game.round}
          selected={selected}
          targets={targets}
          removable={removable}
          inert={!playing}
          onPoint={onPoint}
          onCancel={() => setPicked(null)}
        />

        <BelowBoard show={below}>
          {below === 'again' ? (
            <PillButton variant="quiet" onClick={again}>
              {copy.play.again}
            </PillButton>
          ) : below === 'decide' ? (
            <>
              <PillButton variant="quiet" onClick={() => game.play({ type: 'acceptDraw' })}>
                {copy.morris.accept}
              </PillButton>
              <PillButton variant="ghost" onClick={() => game.play({ type: 'declineDraw' })}>
                {copy.morris.decline}
              </PillButton>
            </>
          ) : below === 'offer' ? (
            <PillButton variant="ghost" onClick={() => game.play({ type: 'offerDraw' })}>
              {copy.morris.offerDraw}
            </PillButton>
          ) : null}
        </BelowBoard>
      </GameScreen>
    </MyTurn.Provider>
  );
}
