import { useSyncExternalStore } from 'react';
import {
  MAX_TEAMS,
  cloneTeamLayout,
  makeLane,
  makeSlot,
  type Lane,
  type Roster,
  type Slot,
  type Team,
} from './model';
import type { LaneTag } from '../data/catalog';
import type { UniqueMode } from './model';

export type RosterAction =
  | { type: 'replace'; roster: Roster }
  | { type: 'setTitle'; title: string }
  | { type: 'setUniqueMode'; mode: UniqueMode }
  | { type: 'setPlayer'; slotId: string; player: string }
  | { type: 'setNote'; slotId: string; note: string }
  | { type: 'swapSlots'; fromSlotId: string; toSlotId: string }
  | { type: 'addTeam' }
  | { type: 'removeTeam'; teamId: string }
  | { type: 'setTeamName'; teamId: string; name: string }
  | { type: 'addPick'; slotId: string; cardId: string }
  | { type: 'removePick'; slotId: string; cardId: string }
  | { type: 'setPicks'; slotId: string; cardIds: string[] }
  | { type: 'clearSlot'; slotId: string }
  | { type: 'setLaneName'; laneId: string; name: string }
  | { type: 'setLaneTag'; laneId: string; tag?: LaneTag }
  | { type: 'addLane'; teamId: string }
  | { type: 'removeLane'; teamId: string; laneId: string }
  | { type: 'addSlot'; laneId: string }
  | { type: 'removeSlot'; laneId: string; slotId: string }
  | { type: 'setLaneSlotCount'; laneId: string; count: number };

const MAX_SLOTS_PER_LANE = 30;
const MAX_LANES = 12;

function mapTeam(roster: Roster, teamId: string, fn: (team: Team) => Team): Roster {
  return { ...roster, teams: roster.teams.map((team) => (team.id === teamId ? fn(team) : team)) };
}

function mapLanes(roster: Roster, fn: (lane: Lane) => Lane): Roster {
  return { ...roster, teams: roster.teams.map((team) => ({ ...team, lanes: team.lanes.map(fn) })) };
}

function findSlot(roster: Roster, slotId: string): Slot | undefined {
  for (const team of roster.teams) {
    for (const lane of team.lanes) {
      const slot = lane.slots.find((candidate) => candidate.id === slotId);
      if (slot) return slot;
    }
  }
  return undefined;
}

/** What moves when a player card is dragged: everything except the slot's position. */
function slotContents(slot: Slot): Pick<Slot, 'player' | 'picks' | 'note'> {
  return { player: slot.player, picks: slot.picks, note: slot.note };
}

function mapSlot(roster: Roster, slotId: string, fn: (slot: Slot) => Slot): Roster {
  return mapLanes(roster, (lane) =>
    lane.slots.some((slot) => slot.id === slotId)
      ? { ...lane, slots: lane.slots.map((slot) => (slot.id === slotId ? fn(slot) : slot)) }
      : lane,
  );
}

function resizeSlots(slots: Slot[], count: number): Slot[] {
  const target = Math.max(1, Math.min(MAX_SLOTS_PER_LANE, Math.floor(count)));
  if (target === slots.length) return slots;
  if (target < slots.length) return slots.slice(0, target);
  return [...slots, ...Array.from({ length: target - slots.length }, makeSlot)];
}

export function rosterReducer(roster: Roster, action: RosterAction): Roster {
  switch (action.type) {
    case 'replace':
      return action.roster;

    case 'setTitle':
      return { ...roster, title: action.title };

    case 'setUniqueMode':
      return { ...roster, settings: { ...roster.settings, uniqueMode: action.mode } };

    case 'setPlayer':
      return mapSlot(roster, action.slotId, (slot) => ({ ...slot, player: action.player }));

    case 'setNote':
      return mapSlot(roster, action.slotId, (slot) => ({ ...slot, note: action.note }));

    case 'swapSlots': {
      if (action.fromSlotId === action.toSlotId) return roster;
      const from = findSlot(roster, action.fromSlotId);
      const to = findSlot(roster, action.toSlotId);
      if (!from || !to) return roster;
      const fromContents = slotContents(from);
      const toContents = slotContents(to);
      return mapLanes(roster, (lane) =>
        lane.slots.some((slot) => slot.id === from.id || slot.id === to.id)
          ? {
              ...lane,
              slots: lane.slots.map((slot) =>
                slot.id === from.id
                  ? { ...slot, ...toContents }
                  : slot.id === to.id
                    ? { ...slot, ...fromContents }
                    : slot,
              ),
            }
          : lane,
      );
    }

    case 'addTeam': {
      if (roster.teams.length >= MAX_TEAMS) return roster;
      const template = roster.teams[0];
      const name = `Team ${roster.teams.length + 1}`;
      return { ...roster, teams: [...roster.teams, cloneTeamLayout(template, name)] };
    }

    case 'removeTeam':
      if (roster.teams.length <= 1) return roster;
      return { ...roster, teams: roster.teams.filter((team) => team.id !== action.teamId) };

    case 'setTeamName':
      return mapTeam(roster, action.teamId, (team) => ({ ...team, name: action.name }));

    case 'addPick':
      return mapSlot(roster, action.slotId, (slot) =>
        slot.picks.includes(action.cardId)
          ? slot
          : { ...slot, picks: [...slot.picks, action.cardId] },
      );

    case 'removePick':
      return mapSlot(roster, action.slotId, (slot) => ({
        ...slot,
        picks: slot.picks.filter((cardId) => cardId !== action.cardId),
      }));

    case 'setPicks':
      return mapSlot(roster, action.slotId, (slot) => ({
        ...slot,
        picks: [...new Set(action.cardIds)],
      }));

    case 'clearSlot':
      return mapSlot(roster, action.slotId, (slot) => ({ ...slot, player: '', picks: [], note: '' }));

    case 'setLaneName':
      return mapLanes(roster, (lane) =>
        lane.id === action.laneId ? { ...lane, name: action.name } : lane,
      );

    case 'setLaneTag':
      return mapLanes(roster, (lane) =>
        lane.id === action.laneId ? { ...lane, tag: action.tag } : lane,
      );

    case 'addLane':
      return mapTeam(roster, action.teamId, (team) => {
        if (team.lanes.length >= MAX_LANES) return team;
        const slotCount = team.lanes.at(-1)?.slots.length ?? 3;
        return { ...team, lanes: [...team.lanes, makeLane('New group', slotCount)] };
      });

    case 'removeLane':
      return mapTeam(roster, action.teamId, (team) =>
        // Keep at least one lane so there is always somewhere to put a player.
        team.lanes.length <= 1
          ? team
          : { ...team, lanes: team.lanes.filter((lane) => lane.id !== action.laneId) },
      );

    case 'addSlot':
      return mapLanes(roster, (lane) =>
        lane.id === action.laneId && lane.slots.length < MAX_SLOTS_PER_LANE
          ? { ...lane, slots: [...lane.slots, makeSlot()] }
          : lane,
      );

    case 'removeSlot':
      return mapLanes(roster, (lane) =>
        lane.id === action.laneId && lane.slots.length > 1
          ? { ...lane, slots: lane.slots.filter((slot) => slot.id !== action.slotId) }
          : lane,
      );

    case 'setLaneSlotCount':
      return mapLanes(roster, (lane) =>
        lane.id === action.laneId ? { ...lane, slots: resizeSlots(lane.slots, action.count) } : lane,
      );
  }
}

/**
 * Single owner of the roster. Every mutation goes through `dispatch`, which is what lets a
 * future real-time adapter observe and broadcast changes without the UI knowing about it.
 */
export class RosterStore {
  private roster: Roster;
  private listeners = new Set<() => void>();

  constructor(initial: Roster) {
    this.roster = initial;
  }

  getState = (): Roster => this.roster;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  dispatch = (action: RosterAction): void => {
    const next = rosterReducer(this.roster, action);
    if (next === this.roster) return;
    this.roster = next;
    for (const listener of this.listeners) listener();
  };
}

export function useRoster(store: RosterStore): Roster {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
