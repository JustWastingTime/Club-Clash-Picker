import { memberKey } from './club';
import { isLockedIn, type Round, type Roster } from './model';

/** Where a player was in the round before, shown on their card in the current round. */
export interface PreviousPlacement {
  roundName: string;
  /** Their picks last round; empty if they hadn't picked. */
  picks: string[];
  /** Set when they were in a different group (or team) last round, e.g. "Mile #1". */
  movedFrom?: string;
  /** True when the player wasn't on this team last round. */
  absent?: boolean;
}

interface Placement {
  teamIndex: number;
  teamName: string;
  laneName: string;
  slotIndex: number;
  picks: string[];
}

function placementsByPlayer(round: Round): Map<string, Placement> {
  const map = new Map<string, Placement>();
  round.teams.forEach((team, teamIndex) => {
    for (const lane of team.lanes) {
      lane.slots.forEach((slot, slotIndex) => {
        const key = memberKey(slot.player);
        if (!key || map.has(key)) return;
        map.set(key, {
          teamIndex,
          teamName: team.name,
          laneName: lane.name,
          slotIndex,
          picks: slot.picks,
        });
      });
    }
  });
  return map;
}

/**
 * For each named card in `roster.rounds[roundIndex]`, where that player was the round before.
 * Empty for the first round.
 */
export function previousPlacements(
  roster: Roster,
  roundIndex: number,
): Map<string, PreviousPlacement> {
  const result = new Map<string, PreviousPlacement>();
  const round = roster.rounds[roundIndex];
  const previous = roster.rounds[roundIndex - 1];
  if (!round || !previous) return result;
  const before = placementsByPlayer(previous);
  const multiTeam = round.teams.length > 1;

  round.teams.forEach((team, teamIndex) => {
    for (const lane of team.lanes) {
      for (const slot of lane.slots) {
        const key = memberKey(slot.player);
        if (!key) continue;
        const was = before.get(key);
        if (!was) {
          result.set(slot.id, { roundName: previous.name, picks: [], absent: true });
          continue;
        }
        const otherTeam = was.teamIndex !== teamIndex;
        const moved = otherTeam || was.laneName !== lane.name;
        result.set(slot.id, {
          roundName: previous.name,
          picks: was.picks,
          movedFrom: moved
            ? `${otherTeam && multiTeam ? `${was.teamName} ` : ''}${was.laneName} #${was.slotIndex + 1}`
            : undefined,
        });
      }
    }
  });
  return result;
}

export interface OverviewCell {
  slotId: string;
  place: string;
  picks: string[];
  locked: boolean;
}

export interface OverviewRow {
  name: string;
  /** One entry per round; null when the player isn't on this team that round. */
  cells: (OverviewCell | null)[];
}

/**
 * One row per named player on team `teamIndex`, one column per round. Players are listed in
 * board order for `focusRound`, then anyone who only plays in other rounds.
 */
export function overviewRows(roster: Roster, teamIndex: number, focusRound: number): OverviewRow[] {
  const order: string[] = [];
  const names = new Map<string, string>();
  const perRound = roster.rounds.map((round) => {
    const map = new Map<string, OverviewCell>();
    const team = round.teams[teamIndex];
    if (!team) return map;
    for (const lane of team.lanes) {
      lane.slots.forEach((slot, index) => {
        const key = memberKey(slot.player);
        if (!key || map.has(key)) return;
        map.set(key, {
          slotId: slot.id,
          place: `${lane.name} #${index + 1}`,
          picks: slot.picks,
          locked: isLockedIn(slot),
        });
        if (!names.has(key)) names.set(key, slot.player.trim());
      });
    }
    return map;
  });

  const visit = (index: number) => {
    for (const key of perRound[index]?.keys() ?? []) if (!order.includes(key)) order.push(key);
  };
  visit(focusRound);
  perRound.forEach((_, index) => visit(index));

  return order.map((key) => ({
    name: names.get(key) ?? key,
    cells: perRound.map((map) => map.get(key) ?? null),
  }));
}
