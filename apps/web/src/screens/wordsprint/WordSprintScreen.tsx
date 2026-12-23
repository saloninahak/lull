import {
  GAME_ACCENT,
  SPRINT_GUESSES,
  wordsprint,
  type WordSprintState,
  type WordSprintView,
} from '@lull/game-logic';
import { PillButton } from '../../components/PillButton';
import { copy } from '../../copy';
import { useGameSounds } from '../../lib/gameSounds';
import { navigate } from '../../lib/router';
import { randomSeed, YOU } from '../../lib/solo';
import { nextSprintPuzzle, useWordList } from '../../lib/sprintWords';
import { usePassAndPlay } from '../../lib/usePassAndPlay';
import { BelowBoard, GameScreen } from '../game/GameScreen';
import { StatusLine } from '../game/StatusLine';
import { WordSprintBoard } from './WordSprintBoard';

/** a new word: every puzzle comes up once before any comes round again */
const fresh = (): WordSprintState =>
  wordsprint.init([YOU], { seed: randomSeed(), puzzle: nextSprintPuzzle() });

/** word sprint on your own: five hints, five guesses, one word */
export default function WordSprintScreen() {
  const game = usePassAndPlay(wordsprint, fresh);
  const words = useWordList();
  const view = wordsprint.view!(game.state, YOU.id) as WordSprintView;
  const mine = view.mine ?? [];
  const found = view.found[YOU.id] === true;
  const ready = words.state === 'ready';
  useGameSounds(game.status, YOU.id);

  const again = () => game.restart(fresh());

  const belowFor = view.over ? 'again' : words.state === 'failed' ? 'retry' : null;

  return (
    <GameScreen
      accent={GAME_ACCENT.wordsprint}
      rules="wordsprint"
      title={copy.games.wordsprint.title}
      subtitle={copy.solo.subtitle}
      options={
        <>
          <PillButton variant="ghost" onClick={again}>
            {copy.solo.newWord}
          </PillButton>
          <PillButton variant="ghost" onClick={() => navigate('/new?game=wordsprint')}>
            {copy.solo.raceFriends}
          </PillButton>
        </>
      }
      onAgain={again}
    >
      {view.over ? (
        <StatusLine
          big
          text={found ? copy.solo.gotIt : copy.solo.outOfGuesses}
          sub={found ? copy.wordsprint.guessesUsed(mine.length) : copy.play.fairEnough}
        />
      ) : words.state === 'failed' ? (
        <StatusLine text={copy.wordsprint.loadFailed} />
      ) : !ready ? (
        <StatusLine text={copy.wordsprint.loading} />
      ) : (
        <StatusLine
          text={copy.wordsprint.left(SPRINT_GUESSES - mine.length)}
          sub={mine.length === 0 ? copy.wordsprint.newHint : undefined}
        />
      )}

      <WordSprintBoard
        key={game.round}
        hints={view.hints}
        hintTotal={view.hintTotal}
        guesses={mine}
        answer={view.answer}
        open={!view.over}
        loading={!ready}
        onGuess={(word) => game.play({ type: 'guess', word }, YOU.id)}
      />

      <BelowBoard show={belowFor}>
        {view.over ? (
          <PillButton variant="quiet" onClick={again}>
            {copy.solo.anotherWord}
          </PillButton>
        ) : (
          <PillButton variant="quiet" onClick={words.retry}>
            {copy.room.tryAgain}
          </PillButton>
        )}
      </BelowBoard>
    </GameScreen>
  );
}
