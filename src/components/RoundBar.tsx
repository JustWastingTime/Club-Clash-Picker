import type { ReactNode } from 'react';
import { MAX_ROUNDS, filledSlots, roundLanes, totalSlots, type Roster } from '../state/model';
import type { RosterAction } from '../state/rosterStore';

export type BoardView = 'board' | 'overview';

interface RoundBarProps {
  roster: Roster;
  roundIndex: number;
  onSelect: (index: number) => void;
  view: BoardView;
  onViewChange: (view: BoardView) => void;
  dispatch: (action: RosterAction) => void;
  /** Extra controls for the round on screen, shown at the right end of the bar. */
  side?: ReactNode;
}

/** Tabs for the rounds of a tourney, plus the switch to the all-rounds overview. */
export function RoundBar({
  roster,
  roundIndex,
  onSelect,
  view,
  onViewChange,
  dispatch,
  side,
}: RoundBarProps) {
  const multiRound = roster.rounds.length > 1;
  return (
    <div className="round-bar">
      <div className="round-tabs" role="tablist" aria-label="Rounds">
        {roster.rounds.map((round, index) => {
          const lanes = roundLanes(round);
          const filled = filledSlots(lanes);
          const total = totalSlots(lanes);
          const active = view === 'board' && index === roundIndex;
          return (
            <button
              key={round.id}
              role="tab"
              aria-selected={active}
              className={active ? 'round-tab round-tab-active' : 'round-tab'}
              onClick={() => {
                onSelect(index);
                onViewChange('board');
              }}
            >
              <span className="round-tab-name">{round.name || `Round ${index + 1}`}</span>
              <span
                className={
                  filled === total ? 'round-tab-count round-tab-done' : 'round-tab-count'
                }
              >
                {filled === 0 ? 'Not started' : `${filled} / ${total} picked`}
              </span>
            </button>
          );
        })}
        {roster.rounds.length < MAX_ROUNDS && (
          <button
            className="round-tab round-tab-add"
            onClick={() => {
              dispatch({ type: 'addRound' });
              onSelect(roster.rounds.length);
              onViewChange('board');
            }}
            title="Adds a round with the same groups and players as the last one, with no picks"
          >
            + Add round
          </button>
        )}
      </div>
      <div className="round-bar-side">
        {side}
      {multiRound && (
        <div className="view-toggle" role="group" aria-label="View">
          <button
            className={view === 'board' ? 'view-toggle-on' : ''}
            onClick={() => onViewChange('board')}
          >
            Board
          </button>
          <button
            className={view === 'overview' ? 'view-toggle-on' : ''}
            onClick={() => onViewChange('overview')}
          >
            All rounds
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
