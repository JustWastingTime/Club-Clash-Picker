import { ReducerStore, useStore } from './store';
import { LANE_TAGS, type LaneTag } from '../data/catalog';
import { newId } from './model';

/**
 * Someone in the club, kept across clashes. Saved on this device, and optionally shared with
 * other officers through a live club room (or the older JSON export/import).
 */
export interface ClubMember {
  id: string;
  name: string;
  /** Race categories they like or are built for. */
  likes: LaneTag[];
  /** Card ids of umas they like to run or have well built. */
  favorites: string[];
  notes: string;
}

const STORAGE_KEY = 'ccp.club.v1';
const EXPORT_KIND = 'club-clash-picker/club';

export function memberKey(name: string): string {
  return name.trim().toLowerCase();
}

export function makeMember(name = ''): ClubMember {
  return { id: newId('m'), name, likes: [], favorites: [], notes: '' };
}

function sanitizeMember(raw: unknown): ClubMember | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.name !== 'string') return null;
  return {
    id: newId('m'),
    name: value.name,
    likes: Array.isArray(value.likes)
      ? LANE_TAGS.filter((tag) => (value.likes as unknown[]).includes(tag))
      : [],
    favorites: Array.isArray(value.favorites)
      ? [...new Set(value.favorites.filter((id): id is string => typeof id === 'string'))]
      : [],
    notes: typeof value.notes === 'string' ? value.notes : '',
  };
}

function parseMembers(raw: unknown): ClubMember[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { members?: unknown }).members)
      ? (raw as { members: unknown[] }).members
      : [];
  return list.map(sanitizeMember).filter((member) => member != null);
}

export type ClubAction =
  | { type: 'add'; member: ClubMember }
  | { type: 'update'; id: string; patch: Partial<Omit<ClubMember, 'id'>> }
  | { type: 'remove'; id: string }
  /** Members whose name already exists are updated rather than duplicated. */
  | { type: 'merge'; members: ClubMember[] };

export function clubReducer(members: ClubMember[], action: ClubAction): ClubMember[] {
  switch (action.type) {
    case 'add':
      return members.some((member) => member.id === action.member.id)
        ? members
        : [...members, action.member];
    case 'update':
      return members.map((member) =>
        member.id === action.id ? { ...member, ...action.patch, id: member.id } : member,
      );
    case 'remove':
      return members.filter((member) => member.id !== action.id);
    case 'merge': {
      const next = [...members];
      for (const member of action.members) {
        const index = next.findIndex(
          (existing) => memberKey(existing.name) === memberKey(member.name),
        );
        if (index >= 0) next[index] = { ...member, id: next[index].id };
        else next.push(member);
      }
      return next;
    }
    default:
      return members;
  }
}

/** Reads a member list stored as JSON (local save or live snapshot), keeping ids. */
export function parseClub(raw: unknown): ClubMember[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      const member = sanitizeMember(entry);
      const id = (entry as { id?: unknown }).id;
      return member && typeof id === 'string' && id ? { ...member, id } : member;
    })
    .filter((member) => member != null);
}

/** Checks an edit that arrived from another device; anyone with the link can write. */
export function parseClubAction(raw: unknown): ClubAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case 'add': {
      const [member] = parseClub([a.member]);
      return member ? { type: 'add', member } : null;
    }
    case 'update': {
      if (typeof a.id !== 'string' || !a.patch || typeof a.patch !== 'object') return null;
      const raw = a.patch as Record<string, unknown>;
      // Run the patch through the member sanitizer, then keep only the fields it carried.
      const clean = sanitizeMember({ name: '', ...raw });
      if (!clean) return null;
      const patch: Partial<Omit<ClubMember, 'id'>> = {};
      if ('name' in raw) patch.name = clean.name;
      if ('likes' in raw) patch.likes = clean.likes;
      if ('favorites' in raw) patch.favorites = clean.favorites;
      if ('notes' in raw) patch.notes = clean.notes;
      return { type: 'update', id: a.id, patch };
    }
    case 'remove':
      return typeof a.id === 'string' ? { type: 'remove', id: a.id } : null;
    case 'merge': {
      const members = parseClub(a.members);
      return members.length > 0 ? { type: 'merge', members } : null;
    }
    default:
      return null;
  }
}

/** Folds repeated edits to the same member's text while the first is still unsent. */
export function mergeClubActions(previous: ClubAction, next: ClubAction): ClubAction | null {
  if (previous.type !== 'update' || next.type !== 'update' || previous.id !== next.id) return null;
  return { type: 'update', id: next.id, patch: { ...previous.patch, ...next.patch } };
}

export class ClubStore extends ReducerStore<ClubMember[], ClubAction> {
  constructor() {
    super(ClubStore.load(), clubReducer);
    // Saved on every change, whether it was made here or arrived from a live room, so the
    // list is still there when offline.
    this.subscribe(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.getState()));
      } catch {
        // Private-mode browsers block writes; the list still works for this visit.
      }
    });
  }

  private static load(): ClubMember[] {
    try {
      const json = localStorage.getItem(STORAGE_KEY);
      return json ? parseClub(JSON.parse(json)) : [];
    } catch {
      return [];
    }
  }

  add(member: ClubMember) {
    this.dispatch({ type: 'add', member });
  }

  update(id: string, patch: Partial<Omit<ClubMember, 'id'>>) {
    this.dispatch({ type: 'update', id, patch });
  }

  remove(id: string) {
    this.dispatch({ type: 'remove', id });
  }

  exportJson(): string {
    const members = this.getState().map(({ id: _id, ...rest }) => rest);
    return JSON.stringify({ kind: EXPORT_KIND, version: 1, members }, null, 2);
  }

  /**
   * Merges an exported list in. A member whose name already exists is updated rather than
   * duplicated. Returns how many entries were read, or null if the file wasn't a club list.
   */
  importJson(json: string): number | null {
    let incoming: ClubMember[];
    try {
      incoming = parseMembers(JSON.parse(json));
    } catch {
      return null;
    }
    if (incoming.length === 0) return null;
    this.dispatch({ type: 'merge', members: incoming });
    return incoming.length;
  }
}

export function useClub(store: ClubStore): ClubMember[] {
  return useStore(store);
}

/** Members by lowercased, trimmed name, for matching a slot's free-text player name. */
export function indexMembers(members: ClubMember[]): Map<string, ClubMember> {
  const byName = new Map<string, ClubMember>();
  for (const member of members) {
    const key = memberKey(member.name);
    if (key && !byName.has(key)) byName.set(key, member);
  }
  return byName;
}
