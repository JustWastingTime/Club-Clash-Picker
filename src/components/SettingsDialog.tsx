import { useState } from 'react';
import { LANE_TAGS, type LaneTag } from '../data/catalog';
import { PRESETS, TOURNEY_FORMATS, rosterFromPreset, type Preset } from '../config/presets';
import {
  allLanes,
  roundLanes,
  totalSlots,
  type Roster,
  type UniqueMode,
} from '../state/model';
import type { RosterAction } from '../state/rosterStore';
import { Modal } from './Modal';

interface SettingsDialogProps {
  roster: Roster;
  /** The round on screen; its groups are the ones edited here. */
  roundIndex: number;
  dispatch: (action: RosterAction) => void;
  onClose: () => void;
}

const UNIQUE_MODE_OPTIONS: { mode: UniqueMode; title: string; desc: string }[] = [
  {
    mode: 'character',
    title: 'One per character',
    desc: 'Alternate outfits count as the same uma. This is the usual tournament rule.',
  },
  {
    mode: 'outfit',
    title: 'One per outfit',
    desc: 'Two players may run the same uma as long as they use different versions.',
  },
  {
    mode: 'off',
    title: 'No restriction',
    desc: 'Anyone can run anything. Nothing is locked out and nothing is flagged.',
  },
];

export function SettingsDialog({ roster, roundIndex, dispatch, onClose }: SettingsDialogProps) {
  const [showPresets, setShowPresets] = useState(false);
  const round = roster.rounds[Math.min(roundIndex, roster.rounds.length - 1)];
  const multiRound = roster.rounds.length > 1;
  const lanes = roundLanes(round);

  const applyPreset = (presetId: string) => {
    const preset = PRESETS.find((candidate) => candidate.id === presetId);
    if (!preset) return;
    const filled = allLanes(roster).some((lane) =>
      lane.slots.some((slot) => slot.picks.length > 0 || slot.player.trim()),
    );
    if (
      filled &&
      !window.confirm(
        'Applying a format rebuilds the board, in every round, and clears every player and pick. Continue?',
      )
    ) {
      return;
    }
    dispatch({
      type: 'replace',
      roster: rosterFromPreset(
        preset,
        roster.title,
        round.teams.map((team) => team.name),
        roster.settings,
      ),
    });
    setShowPresets(false);
  };

  function renderPreset(preset: Preset) {
    return (
      <button className="preset-option" key={preset.id} onClick={() => applyPreset(preset.id)}>
        <span className="preset-title" style={{ display: 'block' }}>
          {preset.label}
        </span>
        <span className="preset-desc">{preset.description}</span>
      </button>
    );
  }

  return (
    <Modal
      title="Tournament settings"
      onClose={onClose}
      footer={
        <>
          <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>
            {totalSlots(lanes)} slots across {lanes.length} {lanes.length === 1 ? 'group' : 'groups'}
            {round.teams.length > 1 && ` in ${round.teams.length} teams`}
            {multiRound && `, ${roster.rounds.length} rounds`}
          </span>
          <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="field">
        <span className="field-label">Start from a format</span>
        {showPresets ? (
          <div className="preset-list">
            <span className="preset-group-label">Tourney formats</span>
            {TOURNEY_FORMATS.map(renderPreset)}
            <span className="preset-group-label">Other layouts (1 round)</span>
            {PRESETS.filter((preset) => !TOURNEY_FORMATS.includes(preset)).map(renderPreset)}
          </div>
        ) : (
          <button className="btn btn-sm" onClick={() => setShowPresets(true)}>
            Choose a format...
          </button>
        )}
        <p className="field-help">
          Applying a format rebuilds the board and clears every player and pick. Your unique-uma
          rule is kept; the format decides the rounds and whether umas lock between them.
        </p>
      </div>
      <div className="field">
        <span className="field-label">Unique uma rule</span>
        <div className="mode-options">
          {UNIQUE_MODE_OPTIONS.map((option) => (
            <label
              key={option.mode}
              className={
                roster.settings.uniqueMode === option.mode
                  ? 'mode-option mode-option-active'
                  : 'mode-option'
              }
            >
              <input
                type="radio"
                name="unique-mode"
                checked={roster.settings.uniqueMode === option.mode}
                onChange={() => dispatch({ type: 'setUniqueMode', mode: option.mode })}
              />
              <span>
                <span className="mode-option-title">{option.title}</span>
                <span className="mode-option-desc" style={{ display: 'block' }}>
                  {option.desc}
                </span>
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="field-label">Rounds</span>
        <div className="lane-editor">
          {roster.rounds.map((r, index) => (
            <div className="lane-row round-row" key={r.id}>
              <input
                type="text"
                value={r.name}
                placeholder={`Round ${index + 1}`}
                onChange={(event) =>
                  dispatch({ type: 'setRoundName', roundId: r.id, name: event.target.value })
                }
                aria-label="Round name"
              />
              <span className="round-row-count">
                {totalSlots(roundLanes(r))} slots
              </span>
              <button
                className="btn btn-sm btn-ghost btn-danger"
                disabled={!multiRound}
                onClick={() => {
                  const used = roundLanes(r).some((lane) =>
                    lane.slots.some((slot) => slot.player.trim() || slot.picks.length > 0),
                  );
                  if (!used || window.confirm(`Delete ${r.name || 'this round'} and its picks?`)) {
                    dispatch({ type: 'removeRound', roundId: r.id });
                  }
                }}
              >
                Delete
              </button>
            </div>
          ))}
        </div>
        <button
          className="btn btn-sm"
          style={{ marginTop: 8 }}
          onClick={() => dispatch({ type: 'addRound' })}
        >
          + Add round
        </button>
        <label className="check-row">
          <input
            type="checkbox"
            checked={roster.settings.lockAcrossRounds}
            onChange={(event) =>
              dispatch({ type: 'setLockAcrossRounds', lock: event.target.checked })
            }
          />
          <span>
            <span className="mode-option-title">Lock umas between rounds</span>
            <span className="mode-option-desc" style={{ display: 'block' }}>
              An uma a team locks in for one round can't be picked by that team in any other
              round (Nuzlocke). Off means every round starts fresh.
            </span>
          </span>
        </label>
      </div>

      {round.teams.map((team) => (
        <div className="field" key={team.id}>
          <span className="field-label">
            {round.teams.length > 1 ? `${team.name || 'Team'} groups` : 'Groups'}
            {multiRound && ` in ${round.name || `Round ${roundIndex + 1}`}`}
          </span>
          <div className="lane-editor">
            {team.lanes.map((lane) => (
              <div className="lane-row" key={lane.id}>
                <input
                  type="text"
                  value={lane.name}
                  onChange={(event) =>
                    dispatch({ type: 'setLaneName', laneId: lane.id, name: event.target.value })
                  }
                  aria-label="Group name"
                />
                <select
                  value={lane.tag ?? ''}
                  onChange={(event) =>
                    dispatch({
                      type: 'setLaneTag',
                      laneId: lane.id,
                      tag: (event.target.value || undefined) as LaneTag | undefined,
                    })
                  }
                  aria-label="Race category"
                >
                  <option value="">No category</option>
                  {LANE_TAGS.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
                <div className="count-control">
                  <button
                    onClick={() =>
                      dispatch({
                        type: 'setLaneSlotCount',
                        laneId: lane.id,
                        count: lane.slots.length - 1,
                      })
                    }
                    disabled={lane.slots.length <= 1}
                    aria-label="Remove a slot"
                  >
                    &minus;
                  </button>
                  <span className="count-value">{lane.slots.length}</span>
                  <button
                    onClick={() =>
                      dispatch({
                        type: 'setLaneSlotCount',
                        laneId: lane.id,
                        count: lane.slots.length + 1,
                      })
                    }
                    aria-label="Add a slot"
                  >
                    +
                  </button>
                </div>
                <button
                  className="btn btn-sm btn-ghost btn-danger"
                  onClick={() => dispatch({ type: 'removeLane', teamId: team.id, laneId: lane.id })}
                  disabled={team.lanes.length <= 1}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
          <button
            className="btn btn-sm"
            style={{ marginTop: 8 }}
            onClick={() => dispatch({ type: 'addLane', teamId: team.id })}
          >
            + Add group
          </button>
        </div>
      ))}

      <div className="field">
        <p className="field-help">
          A category makes each slot show that uma's aptitude grade for the distance. It's a hint
          only and never blocks a pick.
        </p>
      </div>

    </Modal>
  );
}
