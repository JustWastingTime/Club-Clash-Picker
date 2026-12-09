import type { LaneTag } from '../data/catalog';

export interface Slot {
  id: string;
  /** Free-text; there is no sign-in, so this is the only identity a pick has. */
  player: string;
  /** Card ids. Exactly one means the pick is locked in; several mean "maybe one of these". */
  picks: string[];
  /** Free-text note about this player for this clash (strategy, availability, ...). */
  note: string;
}

export interface Lane {
  id: string;
  name: string;
  /** Optional aptitude hint for slots in this lane. */
  tag?: LaneTag;
  slots: Slot[];
}

/**
 * How strictly an uma may be reused across the team.
 * - `character`: locking in any outfit claims every outfit of that uma (the usual rule)
 * - `outfit`: only the exact outfit is claimed
 * - `off`: no restriction
 */
export type UniqueMode = 'character' | 'outfit' | 'off';

export interface Settings {
  uniqueMode: UniqueMode;
}

/**
 * One independent board. Unique-uma rules apply within a team only, so Team 2 can run the
 * same umas as Team 1 without either flagging a clash.
 */
export interface Team {
  id: string;
  name: string;
  lanes: Lane[];
}

export interface Roster {
  title: string;
  teams: Team[];
  settings: Settings;
}

export const MAX_TEAMS = 4;

export function isLockedIn(slot: Slot): boolean {
  return slot.picks.length === 1;
}

export function isTentative(slot: Slot): boolean {
  return slot.picks.length > 1;
}

export function allLanes(roster: Roster): Lane[] {
  return roster.teams.flatMap((team) => team.lanes);
}

export function totalSlots(lanes: Lane[]): number {
  return lanes.reduce((sum, lane) => sum + lane.slots.length, 0);
}

export function filledSlots(lanes: Lane[]): number {
  return lanes.reduce(
    (sum, lane) => sum + lane.slots.filter((slot) => slot.picks.length > 0).length,
    0,
  );
}

let idCounter = 0;

export function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}`;
}

export function makeSlot(): Slot {
  return { id: newId('s'), player: '', picks: [], note: '' };
}

export function makeLane(name: string, slotCount: number, tag?: LaneTag): Lane {
  return {
    id: newId('l'),
    name,
    tag,
    slots: Array.from({ length: slotCount }, makeSlot),
  };
}

export function makeTeam(name: string, lanes: Lane[]): Team {
  return { id: newId('t'), name, lanes };
}

/** An empty team with the same groups, categories and slot counts as `template`. */
export function cloneTeamLayout(template: Team, name: string): Team {
  return makeTeam(
    name,
    template.lanes.map((lane) => makeLane(lane.name, lane.slots.length, lane.tag)),
  );
}
