import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import { LANE_TAGS, type LaneTag } from '../data/catalog';
import {
  MAX_ROUNDS,
  makeLane,
  makeRound,
  makeTeam,
  newId,
  type Lane,
  type Roster,
  type Slot,
  type Team,
} from '../state/model';
import type { UniqueMode } from '../state/model';

// A share link has to survive being pasted into Discord, so the roster is squeezed into
// positional arrays before compression. Slot ids are dropped and regenerated on load —
// they only identify a slot within one browser session.
//
// Version 1 had a single board and no notes. Version 2 adds teams and per-slot notes;
// version 1 links still open, as a one-team board. Version 3 adds rounds (each with its own
// teams) and the lock-across-rounds setting; version 2 links open as a one-round board.

const FORMAT_VERSION = 3;

const UNIQUE_MODES: UniqueMode[] = ['character', 'outfit', 'off'];

/** The note is omitted when empty so note-less boards cost nothing extra. */
type EncodedSlot = [player: string, picks: string, note?: string];
type EncodedLane = [name: string, tag: number, slots: EncodedSlot[]];
type EncodedTeam = [name: string, lanes: EncodedLane[]];
type EncodedRound = [name: string, teams: EncodedTeam[]];
type EncodedRoster = [
  version: number,
  title: string,
  uniqueMode: number,
  rounds: EncodedRound[],
  lockAcrossRounds?: 1,
];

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
  const encoded: EncodedRoster = [
    FORMAT_VERSION,
    roster.title,
    Math.max(0, UNIQUE_MODES.indexOf(roster.settings.uniqueMode)),
    roster.rounds.map((round): EncodedRound => [
      round.name,
      round.teams.map((team): EncodedTeam => [team.name, team.lanes.map(encodeLane)]),
    ]),
  ];
  if (roster.settings.lockAcrossRounds) encoded.push(1);
  return encoded;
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

function decodeTeams(raw: unknown): Team[] {
  return (Array.isArray(raw) ? raw : [])
    .map((rawTeam, index) => {
      const [name, lanes] = Array.isArray(rawTeam) ? rawTeam : [];
      return makeTeam(typeof name === 'string' ? name : `Team ${index + 1}`, decodeLanes(lanes));
    })
    .filter((team) => team.lanes.length > 0);
}

function decodeRoster(raw: unknown): Roster | null {
  if (!Array.isArray(raw)) return null;
  const [version, title, uniqueMode, body, lock] = raw as unknown[];

  let rounds;
  if (version === 1) {
    const lanes = decodeLanes(body);
    rounds = lanes.length > 0 ? [makeRound('Round 1', [makeTeam('Team 1', lanes)])] : [];
  } else if (version === 2) {
    rounds = [makeRound('Round 1', decodeTeams(body))];
  } else if (version === 3 && Array.isArray(body)) {
    rounds = body.slice(0, MAX_ROUNDS).map((rawRound, index) => {
      const [name, teams] = Array.isArray(rawRound) ? rawRound : [];
      return makeRound(typeof name === 'string' ? name : `Round ${index + 1}`, decodeTeams(teams));
    });
  } else {
    return null;
  }
  rounds = rounds.filter((round) => round.teams.length > 0);
  if (rounds.length === 0) return null;
  // Teams line up by position across rounds, so every round needs the same number of them.
  const teamCount = Math.min(...rounds.map((round) => round.teams.length));
  for (const round of rounds) round.teams = round.teams.slice(0, teamCount);

  return {
    title: typeof title === 'string' ? title : 'Our Team',
    rounds,
    settings: {
      uniqueMode: UNIQUE_MODES[uniqueMode as number] ?? 'character',
      lockAcrossRounds: lock === 1,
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
