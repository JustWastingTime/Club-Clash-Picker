import { LANE_TAGS, type LaneTag } from '../data/catalog';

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
  /**
   * The live club roster that goes with this board. Only set on live boards, so everyone
   * who opens the board is connected to the same roster. Snapshot links don't carry it.
   */
  clubRoomId?: string;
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
let idSeed: { seed: string; count: number } | null = null;

export function newId(prefix: string): string {
  if (idSeed) {
    idSeed.count += 1;
    return `${prefix}${idSeed.seed}.${idSeed.count.toString(36)}`;
  }
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}`;
}

/**
 * Runs `fn` with ids derived from `seed` instead of the clock. Live sync replays the same
 * edit on every device, and an edit that adds a slot or group has to produce the same ids
 * everywhere or later edits to that slot would miss it on the other devices.
 */
export function withIdSeed<T>(seed: string, fn: () => T): T {
  const previous = idSeed;
  idSeed = { seed, count: 0 };
  try {
    return fn();
  } finally {
    idSeed = previous;
  }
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

/**
 * Reads a roster stored as plain JSON (live-sync snapshots), keeping its ids. Anything
 * malformed is repaired or dropped rather than trusted, since anyone with the link can write.
 */
export function parseRoster(raw: unknown): Roster | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
  const id = (v: unknown, prefix: string) => (typeof v === 'string' && v ? v : newId(prefix));
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

  const teams = list(value.teams)
    .map((rawTeam, teamIndex): Team => {
      const team = obj(rawTeam);
      const lanes = list(team.lanes).map((rawLane): Lane => {
        const lane = obj(rawLane);
        const slots = list(lane.slots).map((rawSlot): Slot => {
          const slot = obj(rawSlot);
          return {
            id: id(slot.id, 's'),
            player: str(slot.player),
            picks: [...new Set(list(slot.picks).filter((p): p is string => typeof p === 'string'))],
            note: str(slot.note),
          };
        });
        return {
          id: id(lane.id, 'l'),
          name: str(lane.name, 'Group'),
          tag: LANE_TAGS.includes(lane.tag as LaneTag) ? (lane.tag as LaneTag) : undefined,
          slots: slots.length > 0 ? slots : [makeSlot()],
        };
      });
      return { id: id(team.id, 't'), name: str(team.name, `Team ${teamIndex + 1}`), lanes };
    })
    .filter((team) => team.lanes.length > 0);
  if (teams.length === 0) return null;

  const settings = obj(value.settings);
  const modes: UniqueMode[] = ['character', 'outfit', 'off'];
  return {
    title: str(value.title, 'Our Team'),
    teams,
    settings: {
      uniqueMode: modes.includes(settings.uniqueMode as UniqueMode)
        ? (settings.uniqueMode as UniqueMode)
        : 'character',
    },
    ...(typeof value.clubRoomId === 'string' && /^[0-9a-f-]{36}$/i.test(value.clubRoomId)
      ? { clubRoomId: value.clubRoomId }
      : {}),
  };
}
