import { useSyncExternalStore } from 'react';
import type { ReducerStore } from '../../state/store';
import { LiveDoc, type DocSpec, type LiveInfo } from './liveDoc';
import { isRoomId } from './rooms';
import { createRoom, openTransport } from './transport';

export interface SessionInfo extends LiveInfo {
  /** The room this device is in, or null when working locally. */
  roomId: string | null;
}

const OFFLINE: SessionInfo = { roomId: null, status: 'connecting', peers: 1, unsent: 0 };

const CLIENT_KEY = 'ccp.client';

/** A random id per browser, used for presence and to tag this device's edits. */
function clientId(): string {
  try {
    let id = localStorage.getItem(CLIENT_KEY);
    if (!id) {
      id = crypto.randomUUID().slice(0, 8);
      localStorage.setItem(CLIENT_KEY, id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

/**
 * Which live room (if any) a store is connected to, remembered across visits so a reload
 * rejoins it.
 */
export class LiveSession<S, A> {
  private readonly spec: DocSpec<S, A>;
  private readonly store: ReducerStore<S, A>;
  private readonly storageKey: string;
  private doc: LiveDoc<S, A> | null = null;
  private unsubscribeDoc: (() => void) | null = null;
  private info: SessionInfo = OFFLINE;
  private listeners = new Set<() => void>();

  constructor(spec: DocSpec<S, A>, store: ReducerStore<S, A>, storageKey: string) {
    this.spec = spec;
    this.store = store;
    this.storageKey = storageKey;
  }

  getInfo = (): SessionInfo => this.info;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get roomId(): string | null {
    return this.info.roomId;
  }

  /** The room remembered from the last visit. */
  savedRoomId(): string | null {
    try {
      const id = localStorage.getItem(this.storageKey);
      return isRoomId(id) ? id : null;
    } catch {
      return null;
    }
  }

  /** Puts the current state into a new room and joins it. Returns the room id. */
  async create(): Promise<string> {
    const roomId = await createRoom(this.spec.kind, this.store.getState());
    this.join(roomId);
    return roomId;
  }

  /** Joins a room. `onLoaded` runs once, the first time the room has loaded. */
  join(roomId: string, onLoaded?: () => void): void {
    if (this.info.roomId === roomId) return;
    this.leave();
    this.remember(roomId);
    this.emit({ ...OFFLINE, roomId });

    void openTransport(roomId, clientId()).then(
      (transport) => {
        if (this.info.roomId !== roomId) return;
        const doc = new LiveDoc(this.spec, transport, this.store, clientId());
        this.doc = doc;
        let loaded = false;
        this.unsubscribeDoc = doc.subscribe(() => {
          const info = doc.getInfo();
          this.emit({ ...info, roomId });
          if (!loaded && info.status === 'live') {
            loaded = true;
            onLoaded?.();
          }
        });
        void doc.start();
      },
      () => this.emit({ ...OFFLINE, roomId, status: 'offline' }),
    );
  }

  /** Stops syncing; the current state stays on this device. */
  leave(): void {
    this.unsubscribeDoc?.();
    this.unsubscribeDoc = null;
    this.doc?.stop();
    this.doc = null;
    this.remember(null);
    if (this.info.roomId) this.emit(OFFLINE);
  }

  private remember(roomId: string | null) {
    try {
      if (roomId) localStorage.setItem(this.storageKey, roomId);
      else localStorage.removeItem(this.storageKey);
    } catch {
      // Without storage the room just isn't rejoined automatically next visit.
    }
  }

  private emit(info: SessionInfo) {
    this.info = info;
    for (const listener of this.listeners) listener();
  }
}

const noSubscribe = () => () => {};
const noInfo = () => OFFLINE;

/** The session's status, or a not-in-a-room status when live sync is off (null). */
export function useSession<S, A>(session: LiveSession<S, A> | null): SessionInfo {
  return useSyncExternalStore(
    session?.subscribe ?? noSubscribe,
    session?.getInfo ?? noInfo,
    session?.getInfo ?? noInfo,
  );
}
