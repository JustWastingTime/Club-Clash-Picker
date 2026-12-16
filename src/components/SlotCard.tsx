import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Catalog, LaneTag } from '../data/catalog';
import type { ClubMember } from '../state/club';
import { statusFor, type ConflictMap } from '../state/conflicts';
import { isLockedIn, type Slot } from '../state/model';
import type { RosterAction } from '../state/rosterStore';
import type { PreviousPlacement } from '../state/rounds';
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
  /**
   * From the second round on: what this player did last round (null when the card has no
   * player). Left undefined in the first round, where the line isn't shown at all.
   */
  previous?: PreviousPlacement | null;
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
  previous,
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

      {/* Always rendered, even when empty, so every card on the board lines up. */}
      <div className="member-hint" title={member?.notes || undefined}>
        {member?.likes.map((tag) => (
          <span key={tag} className={tag === laneTag ? 'like-chip like-chip-match' : 'like-chip'}>
            {tag}
          </span>
        ))}
        {member?.notes && <span className="member-hint-notes">{member.notes}</span>}
      </div>

      {cards.length === 0 ? (
        <button className="picks picks-empty" onClick={onOpenPicker}>
          No uma picked
        </button>
      ) : (
        <div
          className={
            cards.length > 3
              ? 'picks picks-multi picks-many'
              : cards.length === 3
                ? 'picks picks-multi picks-3'
                : cards.length === 2
                  ? 'picks picks-multi'
                  : 'picks'
          }
        >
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

      {/* One line, always present, so a warning never makes a card taller than its neighbours. */}
      {(() => {
        const usedIn =
          locked && hasIssue ? conflicts.otherRounds.get(slot.picks[0])?.roundName : undefined;
        const status = usedIn
          ? { kind: 'conflict', text: `Already used in ${usedIn}` }
          : hasIssue
          ? { kind: 'conflict', text: 'Clashes with another locked-in pick' }
          : tentative && takenCount > 0
            ? {
                kind: 'conflict',
                text: `${takenCount === 1 ? '1 option' : `${takenCount} options`} locked in by someone else`,
              }
            : tentative && contestedCount > 0
              ? {
                  kind: 'maybe',
                  text: `${contestedCount === 1 ? '1 option' : `${contestedCount} options`} also on someone else's maybes`,
                }
              : tentative
                ? { kind: 'maybe', text: `Undecided: ${cards.length} options` }
                : null;
        // From the second round on, a card with nothing to warn about shows last round instead.
        if (!status && previous) {
          return (
            <div className="slot-status">
              <PreviousLine previous={previous} catalog={catalog} />
            </div>
          );
        }
        return (
          <div
            className={status ? `slot-status slot-status-${status.kind}` : 'slot-status'}
            title={status?.text}
          >
            {status?.text}
          </div>
        );
      })()}

      {/* Note and actions share a row to keep the card short. */}
      <div className="slot-actions">
        {editingNote ? (
          <input
            className="slot-note-input slot-note-inline"
            value={slot.note}
            placeholder="Note for this clash"
            autoFocus
            onChange={(event) =>
              dispatch({ type: 'setNote', slotId: slot.id, note: event.target.value })
            }
            onBlur={() => setEditingNote(false)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
            }}
          />
        ) : (
          <button
            className={slot.note ? 'slot-note' : 'slot-note slot-note-empty'}
            onClick={() => setEditingNote(true)}
            title={slot.note || 'Add a note'}
          >
            {slot.note || '+ Note'}
          </button>
        )}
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
      </div>
    </div>
  );
}

/** "Round 1: Special Week", plus where they played if they've moved. */
function PreviousLine({
  previous,
  catalog,
}: {
  previous: PreviousPlacement;
  catalog: Catalog;
}) {
  if (previous.absent) {
    return (
      <div className="prev-round">
        <span className="prev-chip prev-chip-new">Not in {previous.roundName}</span>
      </div>
    );
  }
  const cards = previous.picks
    .map((cardId) => catalog.byCardId.get(cardId))
    .filter((card) => card != null);
  const text =
    cards.length === 0
      ? 'no pick'
      : cards.length === 1
        ? cards[0].characterName
        : `maybe ${cards.map((card) => card.characterName).join(' / ')}`;
  return (
    <div
      className="prev-round"
      title={`${previous.roundName}: ${text}${previous.movedFrom ? ` (${previous.movedFrom})` : ''}`}
    >
      <span className="prev-label">{previous.roundName}:</span>
      {cards.length === 1 && <Portrait card={cards[0]} className="prev-portrait" />}
      <span className="prev-text">{text}</span>
      {previous.movedFrom && (
        <span className="prev-chip prev-chip-moved">from {previous.movedFrom}</span>
      )}
    </div>
  );
}
