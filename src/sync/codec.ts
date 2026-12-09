import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import { LANE_TAGS, type LaneTag } from '../data/catalog';
import { makeLane, makeTeam, newId, type Lane, type Roster, type Slot } from '../state/model';
import type { UniqueMode } from '../state/model';

// A share link has to survive being pasted into Discord, so the roster is squeezed into
// positional arrays before compression. Slot ids are dropped and regenerated on load —
// they only identify a slot within one browser session.
//
// Version 1 had a single board and no notes. Version 2 adds teams and per-slot notes;
// version 1 links still open, as a one-team board.

const FORMAT_VERSION = 2;

const UNIQUE_MODES: UniqueMode[] = ['character', 'outfit', 'off'];

/** The note is omitted when empty so note-less boards cost nothing extra. */
type EncodedSlot = [player: string, picks: string, note?: string];
type EncodedLane = [name: string, tag: number, slots: EncodedSlot[]];
type EncodedTeam = [name: string, lanes: EncodedLane[]];
type EncodedRoster = [version: number, title: string, uniqueMode: number, teams: EncodedTeam[]];

function encodeLane(lane: Lane): EncodedLane {
  return [
    lane.name,
    lane.tag ? LANE_TAGS.indexOf(lane.tag) : -1,
    lane.slots.map((slot): EncodedSlot => {
      const picks = slot.picks.join(',');
      return slot.note ? [slot.player, picks, slot.note] : [slot.player, picks];
    }),
  ];
}

function encodeRoster(roster: Roster): EncodedRoster {
  return [
    FORMAT_VERSION,
    roster.title,
    Math.max(0, UNIQUE_MODES.indexOf(roster.settings.uniqueMode)),
    roster.teams.map((team): EncodedTeam => [team.name, team.lanes.map(encodeLane)]),
  ];
}

function decodeSlot(raw: unknown): Slot {
  const [player, picks, note] = Array.isArray(raw) ? raw : [];
  return {
    id: newId('s'),
    player: typeof player === 'string' ? player : '',
    picks:
      typeof picks === 'string' && picks
        ? [...new Set(picks.split(',').filter((id) => /^\d{4,}$/.test(id)))]
        : [],
    note: typeof note === 'string' ? note : '',
  };
}

function decodeLanes(raw: unknown): Lane[] {
  const lanes = Array.isArray(raw) ? raw : [];
  return lanes.map((rawLane) => {
    const [name, tagIndex, slots] = Array.isArray(rawLane) ? rawLane : [];
    const tag: LaneTag | undefined =
      typeof tagIndex === 'number' && tagIndex >= 0 && tagIndex < LANE_TAGS.length
        ? LANE_TAGS[tagIndex]
        : undefined;
    const lane = makeLane(typeof name === 'string' ? name : 'Group', 0, tag);
    lane.slots = (Array.isArray(slots) ? slots : []).map(decodeSlot);
    if (lane.slots.length === 0) lane.slots = makeLane('', 1).slots;
    return lane;
  });
}

function decodeRoster(raw: unknown): Roster | null {
  if (!Array.isArray(raw)) return null;
  const [version, title, uniqueMode, body] = raw as [unknown, unknown, unknown, unknown];

  let teams;
  if (version === 1) {
    const lanes = decodeLanes(body);
    teams = lanes.length > 0 ? [makeTeam('Team 1', lanes)] : [];
  } else if (version === 2 && Array.isArray(body)) {
    teams = body
      .map((rawTeam, index) => {
        const [name, lanes] = Array.isArray(rawTeam) ? rawTeam : [];
        return makeTeam(
          typeof name === 'string' ? name : `Team ${index + 1}`,
          decodeLanes(lanes),
        );
      })
      .filter((team) => team.lanes.length > 0);
  } else {
    return null;
  }
  if (teams.length === 0) return null;

  return {
    title: typeof title === 'string' ? title : 'Our Team',
    teams,
    settings: {
      uniqueMode: UNIQUE_MODES[uniqueMode as number] ?? 'character',
    },
  };
}

export function serializeRoster(roster: Roster): string {
  return compressToEncodedURIComponent(JSON.stringify(encodeRoster(roster)));
}

export function deserializeRoster(payload: string): Roster | null {
  try {
    const json = decompressFromEncodedURIComponent(payload);
    if (!json) return null;
    return decodeRoster(JSON.parse(json));
  } catch {
    return null;
  }
}
