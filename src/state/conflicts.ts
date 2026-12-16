import type { Catalog, UmaCard } from '../data/catalog';
import { isLockedIn, type Settings, type Slot, type Team } from './model';

export interface ClaimRef {
  slotId: string;
  laneName: string;
  /** The slot's player name, or a positional fallback like "Mile #2" when it's blank. */
  who: string;
  /** The exact card that produced this claim, which may be an alt of the one asked about. */
  cardId: string;
  /** Set when the claim comes from another round of the tourney. */
  roundName?: string;
}

export type PickStatus =
  /** Free to take. */
  | { kind: 'available' }
  /** Locked in by another slot; selecting it elsewhere is blocked. */
  | { kind: 'taken'; by: ClaimRef }
  /** Locked in by this very slot. */
  | { kind: 'mine' }
  /** Only on maybe-lists, in more than one slot. Never blocks — it's a nudge to talk. */
  | { kind: 'contested'; by: ClaimRef[] };

export interface ConflictMap {
  /** Card id -> the slot that locked it in (directly or via another outfit of the same uma). */
  claims: Map<string, ClaimRef>;
  /** Card id -> every slot listing it as a maybe. */
  maybes: Map<string, ClaimRef[]>;
  /**
   * Card id -> where this team locked it in during another round. Only filled when the board
   * locks umas across rounds. Blocks picks just like `claims`.
   */
  otherRounds: Map<string, ClaimRef>;
}

/** The same team in another round, for locking umas across rounds. */
export interface OtherRound {
  roundName: string;
  team: Team;
}

function describeSlot(slot: Slot, laneName: string, index: number): string {
  const player = slot.player.trim();
  return player || `${laneName} #${index + 1}`;
}

/**
 * Which card ids a single card claims. In `character` mode a locked-in pick claims every
 * outfit of the same uma, since alts normally count as the same character.
 */
function claimedIds(card: UmaCard, settings: Settings, catalog: Catalog): string[] {
  if (settings.uniqueMode === 'outfit') return [card.cardId];
  const alts = catalog.byCharacterId.get(card.characterId);
  return alts && alts.length > 0 ? alts.map((alt) => alt.cardId) : [card.cardId];
}

/**
 * Claims within one team. Each team is its own board, so a pick in Team 1 never blocks or
 * flags the same uma in Team 2.
 */
export function buildConflictMap(
  team: Team,
  settings: Settings,
  catalog: Catalog,
  otherRounds: OtherRound[] = [],
): ConflictMap {
  const claims = new Map<string, ClaimRef>();
  const maybes = new Map<string, ClaimRef[]>();
  const used = new Map<string, ClaimRef>();
  const result = { claims, maybes, otherRounds: used };

  // An uma used in another round is gone for the whole tourney, even when the per-round rule
  // is off. In 'off' mode only that exact outfit is blocked.
  if (settings.lockAcrossRounds) {
    const roundSettings: Settings =
      settings.uniqueMode === 'off' ? { ...settings, uniqueMode: 'outfit' } : settings;
    for (const other of otherRounds) {
      for (const lane of other.team.lanes) {
        lane.slots.forEach((slot, index) => {
          if (!isLockedIn(slot)) return;
          const card = catalog.byCardId.get(slot.picks[0]);
          if (!card) return;
          const ref: ClaimRef = {
            slotId: slot.id,
            laneName: lane.name,
            who: `${describeSlot(slot, lane.name, index)} in ${other.roundName}`,
            cardId: card.cardId,
            roundName: other.roundName,
          };
          for (const cardId of claimedIds(card, roundSettings, catalog)) {
            if (!used.has(cardId)) used.set(cardId, ref);
          }
        });
      }
    }
  }

  if (settings.uniqueMode === 'off') return result;

  for (const lane of team.lanes) {
    lane.slots.forEach((slot, index) => {
      const ref = (cardId: string): ClaimRef => ({
        slotId: slot.id,
        laneName: lane.name,
        who: describeSlot(slot, lane.name, index),
        cardId,
      });

      if (isLockedIn(slot)) {
        const card = catalog.byCardId.get(slot.picks[0]);
        if (!card) return;
        for (const cardId of claimedIds(card, settings, catalog)) {
          // First lock-in wins, so a later duplicate is reported against the original.
          if (!claims.has(cardId)) claims.set(cardId, ref(card.cardId));
        }
        return;
      }

      for (const cardId of slot.picks) {
        const existing = maybes.get(cardId);
        if (existing) existing.push(ref(cardId));
        else maybes.set(cardId, [ref(cardId)]);
      }
    });
  }

  return result;
}

/** Status of `cardId` as seen from `slotId` (pass null for a neutral, board-wide view). */
export function statusFor(
  conflicts: ConflictMap,
  cardId: string,
  slotId: string | null,
): PickStatus {
  const used = conflicts.otherRounds.get(cardId);
  if (used) return { kind: 'taken', by: used };

  const claim = conflicts.claims.get(cardId);
  if (claim) return claim.slotId === slotId ? { kind: 'mine' } : { kind: 'taken', by: claim };

  const listedBy = conflicts.maybes.get(cardId);
  if (listedBy && listedBy.length > 1) return { kind: 'contested', by: listedBy };

  return { kind: 'available' };
}

/**
 * Whether a slot may add this card. Only hard claims block; a contested maybe never does,
 * because the whole point of a maybe-list is to let people overlap while they decide.
 */
export function canPick(conflicts: ConflictMap, cardId: string, slotId: string): boolean {
  const status = statusFor(conflicts, cardId, slotId);
  return status.kind !== 'taken';
}

export interface BoardIssue {
  slotId: string;
  message: string;
}

/** Problems worth surfacing at the top of the board. */
export function boardIssues(
  team: Team,
  settings: Settings,
  catalog: Catalog,
  conflicts: ConflictMap,
): BoardIssue[] {
  const issues: BoardIssue[] = [];

  for (const lane of team.lanes) {
    lane.slots.forEach((slot, index) => {
      if (!isLockedIn(slot)) return;
      const card = catalog.byCardId.get(slot.picks[0]);
      if (!card) return;
      const used = conflicts.otherRounds.get(card.cardId);
      if (used) {
        const who = describeSlot(slot, lane.name, index);
        issues.push({
          slotId: slot.id,
          message: `${who} locked in ${card.characterName}, already used by ${used.who}.`,
        });
        return;
      }
      if (settings.uniqueMode === 'off') return;
      const claim = conflicts.claims.get(card.cardId);
      // A lock-in that someone else already claimed: two players ended up on the same uma.
      if (claim && claim.slotId !== slot.id) {
        const who = describeSlot(slot, lane.name, index);
        const sameCard = claim.cardId === card.cardId;
        issues.push({
          slotId: slot.id,
          message: sameCard
            ? `${who} and ${claim.who} both locked in ${card.characterName}.`
            : `${who} locked in an alt of ${card.characterName}, already taken by ${claim.who}.`,
        });
      }
    });
  }

  return issues;
}
