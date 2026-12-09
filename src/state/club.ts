import { useSyncExternalStore } from 'react';
import { LANE_TAGS, type LaneTag } from '../data/catalog';
import { newId } from './model';

/**
 * Someone in the club, kept across clashes. Lives on this device only (there's no server),
 * with JSON export/import so officers can hand the list to each other.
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

export class ClubStore {
  private members: ClubMember[];
  private listeners = new Set<() => void>();

  constructor() {
    this.members = ClubStore.load();
  }

  private static load(): ClubMember[] {
    try {
      const json = localStorage.getItem(STORAGE_KEY);
      return json ? parseMembers(JSON.parse(json)) : [];
    } catch {
      return [];
    }
  }

  getState = (): ClubMember[] => this.members;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(next: ClubMember[]) {
    this.members = next;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private-mode browsers block writes; the list still works for this visit.
    }
    for (const listener of this.listeners) listener();
  }

  add(member: ClubMember) {
    this.set([...this.members, member]);
  }

  update(id: string, patch: Partial<Omit<ClubMember, 'id'>>) {
    this.set(this.members.map((member) => (member.id === id ? { ...member, ...patch } : member)));
  }

  remove(id: string) {
    this.set(this.members.filter((member) => member.id !== id));
  }

  exportJson(): string {
    const members = this.members.map(({ id: _id, ...rest }) => rest);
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

    const next = [...this.members];
    for (const member of incoming) {
      const index = next.findIndex((existing) => memberKey(existing.name) === memberKey(member.name));
      if (index >= 0) next[index] = { ...member, id: next[index].id };
      else next.push(member);
    }
    this.set(next);
    return incoming.length;
  }
}

export function useClub(store: ClubStore): ClubMember[] {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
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
