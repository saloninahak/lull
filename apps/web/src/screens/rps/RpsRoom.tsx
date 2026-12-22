import { useState } from 'react';
import type { RpsView, Throw } from '@lull/game-logic';
import { copy } from '../../copy';
import { play } from '../../lib/sound';
import { OnlineFrame, useNames, type RoomGameProps } from '../rooms/OnlineFrame';
import { RpsStage, useRpsRound } from './table';

/**
 * rock paper scissors for the whole room. pick a hand; nobody sees it until
 * the last one is in. then every hand shakes three times together and opens.
 */
export default function RpsRoom(props: RoomGameProps) {
  const { room, send, offset, connection } = props;
  const match = room.match!;
  const view = match.view as RpsView;
  const nameOf = useNames(room);

  const playing = view.players.includes(room.you);
  const revealing = view.phase === 'reveal' && view.last !== null;

  // a tap locks in on this screen straight away, so on a slow line it never
  // feels ignored and can't be sent twice. it's only for this round, and it
  // lets go if the server says no or the connection drops.
  type Pending = { round: number; choice: Throw; refusal: number; connection: string };
  const [pending, setPending] = useState<Pending | null>(null);
  const refusals = props.refusal?.n ?? 0;
  const stillPending =
    pending !== null &&
    playing &&
    !revealing &&
    pending.round === view.round &&
    pending.refusal === refusals &&
    pending.connection === connection;

  // your own throw always comes through; only the others' are hidden
  const confirmed = playing ? ((view.throws[room.you] ?? null) as Throw | null) : null;
  const mine = confirmed ?? (stillPending ? pending.choice : null);

  const round = useRpsRound({
    view,
    you: room.you,
    offset,
    mine,
    nameOf,
    waiting: copy.rps.thrown,
  });

  const onThrow = (choice: Throw) => {
    setPending({ round: view.round, choice, refusal: refusals, connection });
    play('pop');
    send({ t: 'move', move: { type: 'throw', choice } });
  };

  return (
    <OnlineFrame
      {...props}
      line={round.line}
      hold={round.hold}
      below={
        <p className="meta">{`${copy.rps.round(view.round)} · ${copy.rps.firstTo(view.target)}`}</p>
      }
      caption={round.caption}
      captionLabel={round.captionLabel}
    >
      <RpsStage you={room.you} mine={mine} nameOf={nameOf} round={round} onThrow={onThrow} />
    </OnlineFrame>
  );
}
