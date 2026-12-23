import { SPRINT_GUESSES, type WordSprintView } from '@lull/game-logic';
import { copy } from '../../copy';
import { OnlineFrame, type RoomGameProps } from '../rooms/OnlineFrame';
import { WordSprintBoard } from './WordSprintBoard';

/**
 * a word sprint race. everyone gets the same hints and the same word. the
 * others only ever hear how many guesses you've used, never which words.
 */
export default function WordSprintRoom(props: RoomGameProps) {
  const { room, send } = props;
  const match = room.match!;
  const view = match.view as WordSprintView;
  const playing = view.mine !== null;

  const line = view.over
    ? copy.wordsprint.over
    : !playing
      ? copy.room.watchingRound
      : (view.mine?.length ?? 0) >= SPRINT_GUESSES
        ? copy.wordsprint.waitOthers
        : copy.wordsprint.race;

  const used = (id: string) => view.used[id] ?? 0;

  return (
    <OnlineFrame
      {...props}
      line={line}
      caption={(id) =>
        view.found[id] ? copy.wordsprint.foundShort : `${used(id)}/${SPRINT_GUESSES}`
      }
      captionLabel={(id, name) =>
        copy.wordsprint.progress(name, used(id), SPRINT_GUESSES, view.found[id] === true)
      }
      score={(id) => (view.found[id] ? 1 : 0)}
    >
      <WordSprintBoard
        key={match.round}
        hints={view.hints}
        hintTotal={view.hintTotal}
        guesses={view.mine}
        answer={view.answer}
        refused={props.refusal}
        open={playing && !view.over && (view.mine?.length ?? 0) < SPRINT_GUESSES}
        onGuess={(word) => send({ t: 'move', move: { type: 'guess', word } })}
      />
    </OnlineFrame>
  );
}
