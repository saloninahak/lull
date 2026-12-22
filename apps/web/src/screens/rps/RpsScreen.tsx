import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BOT_LEVELS,
  GAME_ACCENT,
  isError,
  playerLook,
  rps,
  rpsBot,
  type BotLevel,
  type Player,
  type RpsHistory,
  type RpsState,
  type RpsView,
  type Throw,
} from '@lull/game-logic';
import { PillButton } from '../../components/PillButton';
import { PlayerRow, type SeatView } from '../../components/PlayerRow';
import { Segmented } from '../../components/Segmented';
import { copy } from '../../copy';
import { useGameSounds } from '../../lib/gameSounds';
import { navigate } from '../../lib/router';
import { play } from '../../lib/sound';
import { YOU } from '../../lib/solo';
import { BelowBoard, GameScreen } from '../game/GameScreen';
import { StatusLine } from '../game/StatusLine';
import { RpsStage, useRpsRound } from './table';

const BOT: Player = { id: 'bot', name: 'bot' };
const PLAYERS = [YOU, BOT];

const LEVELS = BOT_LEVELS.map((l) => ({ value: l, label: copy.bot.levels[l] }));

const fresh = () => rps.init(PLAYERS, { target: 3 });

/** the bot takes a moment to choose, as a person would: long enough to read, not long enough to drag */
const THINK_MS = 450;
const THINK_SPREAD_MS = 450;

const nameOf = (id: string) => (id === YOU.id ? copy.room.you : copy.bot.name);

/**
 * rock paper scissors against the bot, on your own. the same table as in a room,
 * and the same rules: you throw, the bot throws, nobody sees the other's until both
 * are in. the bot only ever reads what was thrown in earlier rounds, never your
 * throw in this one.
 */
export default function RpsScreen() {
  const [level, setLevel] = useState<BotLevel>('medium');
  const [state, setState] = useState<RpsState>(fresh);
  // which game this is, so a new one starts the table from scratch
  const [game, setGame] = useState(0);
  // the latest state, so a timer never acts on an old one
  const latest = useRef(state);
  // what has been thrown, for the bot to read. it keeps this across games with the
  // same level, the way a person would remember you, and forgets when the level changes.
  const past = useRef<RpsHistory>({ you: [], bot: [] });

  const commit = useCallback((next: RpsState) => {
    latest.current = next;
    setState(next);
  }, []);

  const again = () => {
    commit(fresh());
    setGame((g) => g + 1);
  };

  const changeLevel = (next: BotLevel) => {
    past.current = { you: [], bot: [] };
    setLevel(next);
    again();
  };

  const onThrow = (choice: Throw) => {
    const result = rps.apply(latest.current, { type: 'throw', choice }, YOU.id, {
      now: Date.now(),
    });
    if (isError(result)) return;
    play('pop');
    commit(result);
  };

  // once you have thrown, the bot throws too, after a moment
  const botDue =
    state.phase === 'throwing' &&
    !state.winners &&
    Boolean(state.throws[YOU.id]) &&
    !state.throws[BOT.id];
  useEffect(() => {
    if (!botDue) return;
    const timer = window.setTimeout(
      () => {
        const s = latest.current;
        const yours = s.throws[YOU.id];
        if (s.phase !== 'throwing' || !yours || s.throws[BOT.id]) return;
        const choice = rpsBot(past.current, level, {
          random: Math.random,
          now: () => performance.now(),
        });
        const next = rps.apply(s, { type: 'throw', choice }, BOT.id, { now: Date.now() });
        if (isError(next)) return;
        past.current = { you: [...past.current.you, yours], bot: [...past.current.bot, choice] };
        commit(next);
      },
      THINK_MS + Math.random() * THINK_SPREAD_MS,
    );
    return () => window.clearTimeout(timer);
  }, [botDue, level, commit]);

  // after the reveal, the next round
  useEffect(() => {
    if (state.phase !== 'reveal' || state.winners) return;
    const wait = Math.max(0, state.revealUntil - Date.now()) + 30;
    const timer = window.setTimeout(() => {
      const next = rps.tick?.(latest.current, Date.now());
      if (next) commit(next);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [state.phase, state.revealUntil, state.winners, commit]);

  const view = rps.view!(state, YOU.id) as RpsView;
  const mine = (view.throws[YOU.id] ?? null) as Throw | null;
  const round = useRpsRound({
    view,
    you: YOU.id,
    offset: 0,
    mine,
    nameOf,
    waiting: copy.bot.thinking,
  });

  // the ending waits until the hands have opened and the result is read
  const status = rps.status(state);
  const shown = round.hold && status.over ? { over: false } : status;
  useGameSounds(shown, YOU.id);

  const seats: SeatView[] = PLAYERS.map((p, i) => ({
    id: p.id,
    name: nameOf(p.id),
    ...playerLook('rps', i),
    caption: round.caption(p.id),
    captionLabel: round.captionLabel(p.id, nameOf(p.id)),
  }));
  const winners = shown.winner ?? [];

  return (
    <GameScreen
      accent={GAME_ACCENT.rps}
      rules="rps"
      title={copy.games.rps.title}
      subtitle={copy.rps.vsBot}
      options={
        <>
          <Segmented label={copy.bot.level} options={LEVELS} value={level} onChange={changeLevel} />
          <PillButton variant="ghost" onClick={() => navigate('/new?game=rps')}>
            {copy.solo.withFriends}
          </PillButton>
        </>
      }
      onAgain={again}
    >
      <PlayerRow seats={seats} winners={shown.winner} />

      {shown.over && winners.length > 0 ? (
        <StatusLine
          big
          text={winners.includes(YOU.id) ? copy.room.youWin : copy.bot.wins}
          sub={copy.play.goodGame}
        />
      ) : (
        <StatusLine text={round.line} />
      )}

      <RpsStage
        key={game}
        you={YOU.id}
        mine={mine}
        nameOf={nameOf}
        round={round}
        onThrow={onThrow}
      />

      <BelowBoard show={shown.over ? 'again' : 'below'}>
        {shown.over ? (
          <PillButton variant="quiet" onClick={again}>
            {copy.play.again}
          </PillButton>
        ) : (
          <p className="meta">{`${copy.rps.round(view.round)} · ${copy.rps.firstTo(view.target)}`}</p>
        )}
      </BelowBoard>
    </GameScreen>
  );
}
