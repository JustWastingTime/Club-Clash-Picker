import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Catalog, LaneTag } from '../data/catalog';
import type { ClubMember } from '../state/club';
import { statusFor, type ConflictMap } from '../state/conflicts';
import { isLockedIn, type Slot } from '../state/model';
import type { RosterAction } from '../state/rosterStore';
import { AptitudeBadge } from './AptitudeBadge';
import { Portrait } from './Portrait';

interface SlotCardProps {
  slot: Slot;
  index: number;
  laneTag?: LaneTag;
  catalog: Catalog;
  conflicts: ConflictMap;
  hasIssue: boolean;
  dispatch: (action: RosterAction) => void;
  onOpenPicker: () => void;
  canRemove: boolean;
  onRemove: () => void;
  /** The club roster entry matching this slot's player name, if any. */
  member?: ClubMember;
  /** id of the <datalist> of club member names, for autocomplete. */
  memberListId: string;
  dragging: boolean;
  dropTarget: boolean;
  onDragStart: (event: ReactPointerEvent<HTMLElement>) => void;
}

export function SlotCard({
  slot,
  index,
  laneTag,
  catalog,
  conflicts,
  hasIssue,
  dispatch,
  onOpenPicker,
  canRemove,
  onRemove,
  member,
  memberListId,
  dragging,
  dropTarget,
  onDragStart,
}: SlotCardProps) {
  const [editingNote, setEditingNote] = useState(false);
  const locked = isLockedIn(slot);
  const tentative = slot.picks.length > 1;
  const cards = slot.picks.map((cardId) => catalog.byCardId.get(cardId)).filter((c) => c != null);

  const pickStatuses = slot.picks.map((cardId) => statusFor(conflicts, cardId, slot.id).kind);
  const contestedCount = pickStatuses.filter((kind) => kind === 'contested').length;
  const takenCount = pickStatuses.filter((kind) => kind === 'taken').length;

  const className = [
    'slot',
    hasIssue ? 'slot-conflict' : locked ? 'slot-locked' : tentative ? 'slot-tentative' : '',
    dragging ? 'slot-dragging' : '',
    dropTarget ? 'slot-drop-target' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={className} data-slot-id={slot.id}>
      <div className="slot-top">
        <button
          className="drag-handle"
          onPointerDown={onDragStart}
          title="Drag to swap with another slot"
          aria-label="Drag to swap with another slot"
        >
          <span className="slot-index">{index + 1}</span>
          <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true">
            <circle cx="2.5" cy="2.5" r="1.3" />
            <circle cx="7.5" cy="2.5" r="1.3" />
            <circle cx="2.5" cy="7" r="1.3" />
            <circle cx="7.5" cy="7" r="1.3" />
            <circle cx="2.5" cy="11.5" r="1.3" />
            <circle cx="7.5" cy="11.5" r="1.3" />
          </svg>
        </button>
        <input
          className="player-input"
          placeholder="Player name"
          list={memberListId}
          value={slot.player}
          onChange={(event) =>
            dispatch({ type: 'setPlayer', slotId: slot.id, player: event.target.value })
          }
        />
        {canRemove && (
          <button className="pick-remove" onClick={onRemove} title="Remove this slot">
            &times;
          </button>
        )}
      </div>

      {member && (member.likes.length > 0 || member.notes) && (
        <div className="member-hint" title={member.notes || undefined}>
          {member.likes.map((tag) => (
            <span key={tag} className={tag === laneTag ? 'like-chip like-chip-match' : 'like-chip'}>
              {tag}
            </span>
          ))}
          {member.notes && <span className="member-hint-notes">{member.notes}</span>}
        </div>
      )}

      {cards.length === 0 ? (
        <div className="slot-empty">No uma picked</div>
      ) : (
        <div className={cards.length > 1 ? 'picks picks-multi' : 'picks'}>
          {cards.map((card) => {
            const status = statusFor(conflicts, card.cardId, slot.id);
            const conflicted = status.kind === 'taken';
            const pickClass = [
              'pick',
              conflicted
                ? 'pick-conflict'
                : locked
                  ? 'pick-locked'
                  : status.kind === 'contested'
                    ? 'pick-maybe pick-contested'
                    : 'pick-maybe',
            ].join(' ');

            return (
              <div className={pickClass} key={card.cardId}>
                <button
                  className="pick-remove pick-remove-corner"
                  onClick={() =>
                    dispatch({ type: 'removePick', slotId: slot.id, cardId: card.cardId })
                  }
                  title={`Remove ${card.characterName}`}
                >
                  &times;
                </button>
                <Portrait card={card} className="sprite" />
                <span className="pick-name">{card.characterName}</span>
                <span className="pick-meta">
                  {/* Only non-default outfits are worth naming; "Original" is just noise. */}
                  {card.type && card.type !== 'Original' && (
                    <span className="pick-variant">{card.type}</span>
                  )}
                  {laneTag && <AptitudeBadge card={card} tag={laneTag} />}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {tentative && contestedCount === 0 && takenCount === 0 && (
        <div className="maybe-hint">Undecided — {cards.length} options listed</div>
      )}
      {tentative && contestedCount > 0 && (
        <div className="maybe-hint">
          {contestedCount === 1 ? 'One option is' : `${contestedCount} options are`} also on
          someone else's maybe list
        </div>
      )}
      {tentative && takenCount > 0 && (
        <div className="conflict-hint">
          {takenCount === 1 ? 'One option has' : `${takenCount} options have`} been locked in by
          someone else
        </div>
      )}
      {hasIssue && <div className="conflict-hint">Clashes with another locked-in pick</div>}

      {editingNote ? (
        <textarea
          className="slot-note-input"
          value={slot.note}
          placeholder="Note for this clash"
          rows={2}
          autoFocus
          onChange={(event) =>
            dispatch({ type: 'setNote', slotId: slot.id, note: event.target.value })
          }
          onBlur={() => setEditingNote(false)}
        />
      ) : (
        slot.note && (
          <button className="slot-note" onClick={() => setEditingNote(true)} title="Edit note">
            {slot.note}
          </button>
        )
      )}

      <div className="slot-actions">
        <button className="btn btn-sm" onClick={onOpenPicker}>
          {cards.length === 0 ? 'Pick uma' : tentative ? 'Edit maybes' : 'Change'}
        </button>
        {cards.length > 0 && (
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => dispatch({ type: 'setPicks', slotId: slot.id, cardIds: [] })}
          >
            Clear
          </button>
        )}
        {!slot.note && !editingNote && (
          <button
            className="btn btn-sm btn-ghost btn-note"
            onClick={() => setEditingNote(true)}
            title="Add a note"
          >
            Note
          </button>
        )}
      </div>
    </div>
  );
}
