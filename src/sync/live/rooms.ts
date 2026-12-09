import { clubReducer, mergeClubActions, parseClub, parseClubAction, type ClubAction, type ClubMember } from '../../state/club';
import { parseRoster, type Roster } from '../../state/model';
import { mergeRosterActions, parseRosterAction, rosterReducer, type RosterAction } from '../../state/rosterStore';
import type { DocSpec } from './liveDoc';

export const boardSpec: DocSpec<Roster, RosterAction> = {
  kind: 'board',
  reduce: rosterReducer,
  parseState: parseRoster,
  parseAction: parseRosterAction,
  merge: mergeRosterActions,
};

export const clubSpec: DocSpec<ClubMember[], ClubAction> = {
  kind: 'club',
  reduce: clubReducer,
  parseState: parseClub,
  parseAction: parseClubAction,
  merge: mergeClubActions,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isRoomId(value: string | null | undefined): value is string {
  return !!value && UUID.test(value);
}

export const BOARD_ROOM_KEY = 'ccp.room.board';
export const CLUB_ROOM_KEY = 'ccp.room.club';

/**
 * Live links look like `#room=<board id>&club=<club id>`; either part may be missing.
 * Snapshot share links (`#b=...`) are handled separately by the URL adapter.
 */
export interface LiveLink {
  board: string | null;
  club: string | null;
}

export function readLiveLink(hash = window.location.hash): LiveLink | null {
  if (!hash.startsWith('#room=') && !hash.startsWith('#club=')) return null;
  const params = new URLSearchParams(hash.slice(1));
  const board = params.get('room');
  const club = params.get('club');
  const link = { board: isRoomId(board) ? board : null, club: isRoomId(club) ? club : null };
  return link.board || link.club ? link : null;
}

export function buildLiveUrl(link: LiveLink): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}${liveHash(link)}`;
}

function liveHash(link: LiveLink): string {
  const params = new URLSearchParams();
  if (link.board) params.set('room', link.board);
  if (link.club) params.set('club', link.club);
  const query = params.toString();
  return query ? `#${query}` : '';
}

/** Keeps the address bar pointing at the live rooms, so a reload or a copied URL rejoins them. */
export function showLiveLinkInAddressBar(link: LiveLink): void {
  const { origin, pathname, search, hash } = window.location;
  // Never overwrite a snapshot link someone just opened.
  if (hash.startsWith('#b=')) return;
  const next = liveHash(link);
  if (next !== hash) window.history.replaceState(null, '', `${origin}${pathname}${search}${next}`);
}
