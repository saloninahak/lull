import { useState } from 'react';
import { BOT_LEVELS, type BotLevel } from '@lull/game-logic';
import { copy } from '../copy';
import type { Opponent } from '../lib/useComputer';
import { Segmented } from './Segmented';

const SIDES: ReadonlyArray<{ value: 'friend' | 'computer'; label: string }> = [
  { value: 'friend', label: copy.bot.friend },
  { value: 'computer', label: copy.bot.computer },
];

const LEVELS: ReadonlyArray<{ value: BotLevel; label: string }> = BOT_LEVELS.map((l) => ({
  value: l,
  label: copy.bot.levels[l],
}));

/** a friend on this screen, or the computer. the level shows once it's the computer. */
export function OpponentPicker({
  value,
  onChange,
}: {
  value: Opponent;
  onChange: (next: Opponent) => void;
}) {
  // the level last picked, so switching back to the computer keeps it
  const [level, setLevel] = useState<BotLevel>(value === 'friend' ? 'medium' : value);
  return (
    <>
      <Segmented
        label={copy.bot.opponent}
        options={SIDES}
        value={value === 'friend' ? 'friend' : 'computer'}
        onChange={(side) => onChange(side === 'friend' ? 'friend' : level)}
      />
      {value !== 'friend' ? (
        <Segmented
          label={copy.bot.level}
          options={LEVELS}
          value={value}
          onChange={(next) => {
            setLevel(next);
            onChange(next);
          }}
        />
      ) : null}
    </>
  );
}
