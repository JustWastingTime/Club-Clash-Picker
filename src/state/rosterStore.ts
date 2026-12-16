import { ReducerStore, useStore } from './store';
import { memberKey } from './club';
import {
  MAX_ROUNDS,
  MAX_TEAMS,
  parseRoster,
  cloneTeamLayout,
  copyTeam,
  makeLane,
  makeRound,
  makeSlot,
  roundLanes,
  type Lane,
  type Roster,
  type Round,
  type Slot,
  type Team,
} from './model';
import { LANE_TAGS, type LaneTag } from '../data/catalog';
import type { UniqueMode } from './model';

export type RosterAction =
  | { type: 'replace'; roster: Roster }
  | { type: 'setTitle'; title: string }
  | { type: 'setUniqueMode'; mode: UniqueMode }
  | { type: 'setLockAcrossRounds'; lock: boolean }
  /** Adds a round after the last one, copying the last round's groups and players (not picks). */
  | { type: 'addRound' }
  | { type: 'removeRound'; roundId: string }
  | { type: 'setRoundName'; roundId: string; name: string }
  /** Replaces a round's teams with a copy of another round's groups and players (not picks). */
  | { type: 'copyRound'; roundId: string; fromRoundId: string }
  | { type: 'setClubRoom'; roomId: string }
  | { type: 'setPlayer'; slotId: string; player: string }
  | { type: 'setNote'; slotId: string; note: string }
  | { type: 'swapSlots'; fromSlotId: string; toSlotId: string }
  /** Like `swapSlots`, but an empty card that gets swapped out is deleted instead of left behind. */
  | { type: 'moveSlot'; fromSlotId: string; toSlotId: string }
  /** Puts a club member on a card, moving their existing card there if they're already placed. */
  | { type: 'placeMember'; slotId: string; player: string }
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

function mapTeams(roster: Roster, fn: (team: Team, index: number) => Team): Roster {
  return {
    ...roster,
    rounds: roster.rounds.map((round) => ({ ...round, teams: round.teams.map(fn) })),
  };
}

function mapTeam(roster: Roster, teamId: string, fn: (team: Team) => Team): Roster {
  return mapTeams(roster, (team) => (team.id === teamId ? fn(team) : team));
}

function mapLanes(roster: Roster, fn: (lane: Lane) => Lane): Roster {
  return mapTeams(roster, (team) => ({ ...team, lanes: team.lanes.map(fn) }));
}

/** Position of a team within its round; the same position is the same team in every round. */
function teamIndex(roster: Roster, teamId: string): number {
  for (const round of roster.rounds) {
    const index = round.teams.findIndex((team) => team.id === teamId);
    if (index >= 0) return index;
  }
  return -1;
}

function findSlot(roster: Roster, slotId: string): Slot | undefined {
  for (const lane of roster.rounds.flatMap(roundLanes)) {
    const slot = lane.slots.find((candidate) => candidate.id === slotId);
    if (slot) return slot;
  }
  return undefined;
}

function roundOfSlot(roster: Roster, slotId: string): Round | undefined {
  return roster.rounds.find((round) =>
    roundLanes(round).some((lane) => lane.slots.some((slot) => slot.id === slotId)),
  );
}

/** What moves when a player card is dragged: everything except the slot's position. */
function slotContents(slot: Slot): Pick<Slot, 'player' | 'picks' | 'note'> {
  return { player: slot.player, picks: slot.picks, note: slot.note };
}

function isBlank(slot: Slot): boolean {
  return !slot.player.trim() && slot.picks.length === 0 && !slot.note.trim();
}

function swapContents(roster: Roster, from: Slot, to: Slot): Roster {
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

/**
 * Moves a card onto another. If the card it lands on was blank (no name, umas or note), that
 * blank card is deleted rather than left where the moved card used to be, as long as its group
 * keeps at least one slot.
 */
function moveSlot(roster: Roster, fromSlotId: string, toSlotId: string): Roster {
  if (fromSlotId === toSlotId) return roster;
  const from = findSlot(roster, fromSlotId);
  const to = findSlot(roster, toSlotId);
  if (!from || !to) return roster;
  const swapped = swapContents(roster, from, to);
  if (!isBlank(to)) return swapped;
  return mapLanes(swapped, (lane) =>
    lane.slots.length > 1 && lane.slots.some((slot) => slot.id === from.id)
      ? { ...lane, slots: lane.slots.filter((slot) => slot.id !== from.id) }
      : lane,
  );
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

    case 'setClubRoom':
      return roster.clubRoomId === action.roomId ? roster : { ...roster, clubRoomId: action.roomId };

    case 'setUniqueMode':
      return { ...roster, settings: { ...roster.settings, uniqueMode: action.mode } };

    case 'setLockAcrossRounds':
      return { ...roster, settings: { ...roster.settings, lockAcrossRounds: action.lock } };

    case 'addRound': {
      if (roster.rounds.length >= MAX_ROUNDS) return roster;
      const last = roster.rounds[roster.rounds.length - 1];
      const round = makeRound(
        `Round ${roster.rounds.length + 1}`,
        last.teams.map((team) => copyTeam(team, true)),
      );
      return { ...roster, rounds: [...roster.rounds, round] };
    }

    case 'removeRound':
      if (roster.rounds.length <= 1) return roster;
      return { ...roster, rounds: roster.rounds.filter((round) => round.id !== action.roundId) };

    case 'setRoundName':
      return {
        ...roster,
        rounds: roster.rounds.map((round) =>
          round.id === action.roundId ? { ...round, name: action.name } : round,
        ),
      };

    case 'copyRound': {
      const from = roster.rounds.find((round) => round.id === action.fromRoundId);
      if (!from || action.fromRoundId === action.roundId) return roster;
      return {
        ...roster,
        rounds: roster.rounds.map((round) =>
          round.id === action.roundId
            ? { ...round, teams: from.teams.map((team) => copyTeam(team, true)) }
            : round,
        ),
      };
    }

    case 'setPlayer':
      return mapSlot(roster, action.slotId, (slot) => ({ ...slot, player: action.player }));

    case 'setNote':
      return mapSlot(roster, action.slotId, (slot) => ({ ...slot, note: action.note }));

    case 'swapSlots': {
      if (action.fromSlotId === action.toSlotId) return roster;
      const from = findSlot(roster, action.fromSlotId);
      const to = findSlot(roster, action.toSlotId);
      if (!from || !to) return roster;
      return swapContents(roster, from, to);
    }

    case 'moveSlot':
      return moveSlot(roster, action.fromSlotId, action.toSlotId);

    case 'placeMember': {
      const target = findSlot(roster, action.slotId);
      const key = memberKey(action.player);
      if (!target || !key) return roster;
      if (memberKey(target.player) === key) return roster;
      // Already on the board somewhere this round: move that card, umas and note included.
      // Other rounds are separate line-ups, so the player stays where they are there.
      const round = roundOfSlot(roster, target.id);
      const existing = (round ? roundLanes(round) : [])
        .flatMap((lane) => lane.slots)
        .find((slot) => memberKey(slot.player) === key);
      if (existing) return moveSlot(roster, existing.id, target.id);
      // A card with someone else's name on it is theirs, so their umas and note go with them.
      return mapSlot(roster, target.id, (slot) =>
        slot.player.trim()
          ? { ...slot, player: action.player, picks: [], note: '' }
          : { ...slot, player: action.player },
      );
    }

    case 'addTeam': {
      const count = roster.rounds[0].teams.length;
      if (count >= MAX_TEAMS) return roster;
      const name = `Team ${count + 1}`;
      return {
        ...roster,
        rounds: roster.rounds.map((round) => ({
          ...round,
          teams: [...round.teams, cloneTeamLayout(round.teams[0], name)],
        })),
      };
    }

    // Teams line up by position across rounds, so removing or renaming one does it everywhere.
    case 'removeTeam': {
      const index = teamIndex(roster, action.teamId);
      if (index < 0 || roster.rounds[0].teams.length <= 1) return roster;
      return {
        ...roster,
        rounds: roster.rounds.map((round) => ({
          ...round,
          teams: round.teams.filter((_, i) => i !== index),
        })),
      };
    }

    case 'setTeamName': {
      const index = teamIndex(roster, action.teamId);
      if (index < 0) return roster;
      return mapTeams(roster, (team, i) => (i === index ? { ...team, name: action.name } : team));
    }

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

/** The roster's store. Every mutation goes through `dispatch`, so live sync can take it over. */
export class RosterStore extends ReducerStore<Roster, RosterAction> {
  constructor(initial: Roster) {
    super(initial, rosterReducer);
  }
}

export function useRoster(store: RosterStore): Roster {
  return useStore(store);
}

/**
 * Checks an edit that arrived from another device. Anyone with a live link can write to the
 * room, so a malformed action is dropped instead of being fed to the reducer.
 */
export function parseRosterAction(raw: unknown): RosterAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const isStr = (key: string) => typeof a[key] === 'string';
  const has = (...keys: string[]) => keys.every(isStr);
  switch (a.type) {
    case 'replace': {
      const roster = parseRoster(a.roster);
      return roster ? { type: 'replace', roster } : null;
    }
    case 'setUniqueMode':
      return ['character', 'outfit', 'off'].includes(a.mode as string)
        ? (a as unknown as RosterAction)
        : null;
    case 'setLaneTag':
      return isStr('laneId') && (a.tag === undefined || LANE_TAGS.includes(a.tag as LaneTag))
        ? { type: 'setLaneTag', laneId: a.laneId as string, tag: a.tag as LaneTag | undefined }
        : null;
    case 'setPicks':
      return isStr('slotId') && Array.isArray(a.cardIds) && a.cardIds.every((id) => typeof id === 'string')
        ? (a as unknown as RosterAction)
        : null;
    case 'setLaneSlotCount':
      return isStr('laneId') && typeof a.count === 'number' && Number.isFinite(a.count)
        ? (a as unknown as RosterAction)
        : null;
    case 'addTeam':
      return { type: 'addTeam' };
    case 'addRound':
      return { type: 'addRound' };
    case 'setLockAcrossRounds':
      return typeof a.lock === 'boolean' ? { type: 'setLockAcrossRounds', lock: a.lock } : null;
    case 'removeRound':
      return has('roundId') ? (a as unknown as RosterAction) : null;
    case 'setRoundName':
      return has('roundId', 'name') ? (a as unknown as RosterAction) : null;
    case 'copyRound':
      return has('roundId', 'fromRoundId') ? (a as unknown as RosterAction) : null;
    case 'setClubRoom':
      return typeof a.roomId === 'string' && /^[0-9a-f-]{36}$/i.test(a.roomId)
        ? { type: 'setClubRoom', roomId: a.roomId }
        : null;
    case 'setTitle':
      return has('title') ? (a as unknown as RosterAction) : null;
    case 'setPlayer':
      return has('slotId', 'player') ? (a as unknown as RosterAction) : null;
    case 'setNote':
      return has('slotId', 'note') ? (a as unknown as RosterAction) : null;
    case 'swapSlots':
    case 'moveSlot':
      return has('fromSlotId', 'toSlotId') ? (a as unknown as RosterAction) : null;
    case 'placeMember':
      return has('slotId', 'player') ? (a as unknown as RosterAction) : null;
    case 'removeTeam':
    case 'addLane':
      return has('teamId') ? (a as unknown as RosterAction) : null;
    case 'setTeamName':
      return has('teamId', 'name') ? (a as unknown as RosterAction) : null;
    case 'addPick':
    case 'removePick':
      return has('slotId', 'cardId') ? (a as unknown as RosterAction) : null;
    case 'clearSlot':
      return has('slotId') ? (a as unknown as RosterAction) : null;
    case 'setLaneName':
      return has('laneId', 'name') ? (a as unknown as RosterAction) : null;
    case 'removeLane':
      return has('teamId', 'laneId') ? (a as unknown as RosterAction) : null;
    case 'addSlot':
      return has('laneId') ? (a as unknown as RosterAction) : null;
    case 'removeSlot':
      return has('laneId', 'slotId') ? (a as unknown as RosterAction) : null;
    default:
      return null;
  }
}

/**
 * Two edits that can be folded into one while the first is still waiting to be sent, so
 * typing a name sends the finished word rather than one request per keystroke.
 */
export function mergeRosterActions(previous: RosterAction, next: RosterAction): RosterAction | null {
  if (previous.type !== next.type) return null;
  switch (next.type) {
    case 'setTitle':
      return next;
    case 'setPlayer':
    case 'setNote':
    case 'setPicks':
      return (previous as typeof next).slotId === next.slotId ? next : null;
    case 'setTeamName':
      return (previous as typeof next).teamId === next.teamId ? next : null;
    case 'setRoundName':
      return (previous as typeof next).roundId === next.roundId ? next : null;
    case 'setLaneName':
    case 'setLaneSlotCount':
      return (previous as typeof next).laneId === next.laneId ? next : null;
    default:
      return null;
  }
}
