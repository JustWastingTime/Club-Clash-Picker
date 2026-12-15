import type { Catalog } from '../data/catalog';
import { memberKey, type ClubMember } from '../state/club';
import type { ConflictMap } from '../state/conflicts';
import type { Team } from '../state/model';
import type { RosterAction } from '../state/rosterStore';
import type { PreviousPlacement } from '../state/rounds';
import { SlotCard } from './SlotCard';
import type { SlotDrag } from './useSlotDrag';

interface BoardProps {
  team: Team;
  catalog: Catalog;
  /** Conflicts for this team only; other teams never block picks here. */
  conflicts: ConflictMap;
  /** Slot ids flagged by the board-level issue scan. */
  issueSlotIds: Set<string>;
  dispatch: (action: RosterAction) => void;
  onOpenPicker: (slotId: string) => void;
  drag: SlotDrag;
  membersByName: Map<string, ClubMember>;
  memberListId: string;
  /** Last round's placements by slot id; undefined in the first round. */
  previous?: Map<string, PreviousPlacement>;
}

export function Board({
  team,
  catalog,
  conflicts,
  issueSlotIds,
  dispatch,
  onOpenPicker,
  drag,
  membersByName,
  memberListId,
  previous,
}: BoardProps) {
  return (
    <div className="board">
      {team.lanes.map((lane) => (
        <section className="lane" key={lane.id}>
          <div className="lane-header">
            <input
              className="lane-name-input"
              value={lane.name}
              onChange={(event) =>
                dispatch({ type: 'setLaneName', laneId: lane.id, name: event.target.value })
              }
              aria-label="Group name"
            />
            {lane.tag && <span className="lane-tag">{lane.tag}</span>}
          </div>

          <div className="lane-slots">
            {lane.slots.map((slot, index) => (
              <SlotCard
                key={slot.id}
                slot={slot}
                index={index}
                laneTag={lane.tag}
                catalog={catalog}
                conflicts={conflicts}
                hasIssue={issueSlotIds.has(slot.id)}
                dispatch={dispatch}
                onOpenPicker={() => onOpenPicker(slot.id)}
                canRemove={lane.slots.length > 1}
                onRemove={() => dispatch({ type: 'removeSlot', laneId: lane.id, slotId: slot.id })}
                member={membersByName.get(memberKey(slot.player))}
                memberListId={memberListId}
                dragging={drag.draggingId === slot.id}
                dropTarget={drag.overId === slot.id}
                onDragStart={(event) => drag.startDrag(slot.id, event)}
                previous={previous ? (previous.get(slot.id) ?? null) : undefined}
              />
            ))}
          </div>

          <button
            className="btn btn-sm btn-ghost lane-add"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => dispatch({ type: 'addSlot', laneId: lane.id })}
          >
            + Add player
          </button>
        </section>
      ))}
    </div>
  );
}
