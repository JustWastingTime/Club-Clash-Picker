import { withIdSeed } from '../../state/model';
import type { ReducerStore } from '../../state/store';
import { RoomNotFoundError, type RoomKind, type RoomOp, type RoomTransport } from './transport';

/**
 * - `connecting`: loading the room
 * - `live`: in sync and receiving edits as they happen
 * - `offline`: can't reach the server; edits are kept and sent when it's back
 * - `missing`: the link points at a room that doesn't exist
 */
export type LiveStatus = 'connecting' | 'live' | 'offline' | 'missing';

export interface LiveInfo {
  status: LiveStatus;
  /** Open copies of this room, this one included. */
  peers: number;
  /** Edits made here that the server hasn't confirmed yet. */
  unsent: number;
}

/** How one kind of document is edited and checked. */
export interface DocSpec<S, A> {
  kind: RoomKind;
  reduce(state: S, action: A): S;
  parseState(raw: unknown): S | null;
  parseAction(raw: unknown): A | null;
  /** Folds two consecutive unsent edits into one, or returns null to keep both. */
  merge?(previous: A, next: A): A | null;
}

interface PendingOp<A> {
  opId: string;
  action: A;
  /** queued: not sent yet. sending: request in flight. sent: stored, waiting to come back. */
  state: 'queued' | 'sending' | 'sent';
  seq?: number;
}

const SNAPSHOT_EVERY = 25;
const POLL_MS = 30_000;
const MAX_RETRY_MS = 30_000;

let opCounter = 0;

function newOpId(clientId: string): string {
  opCounter += 1;
  return `${clientId}-${Date.now().toString(36)}-${opCounter.toString(36)}`;
}

/**
 * Keeps a store in step with a room.
 *
 * The room is an ordered log of edits. Every copy applies the same edits in the same order
 * with the same reducer, so every copy ends up identical. Edits made here are applied at once
 * on top of the last confirmed state (so typing never waits on the network), sent one at a
 * time, and dropped from the pending list when they come back from the server in their final
 * position. Edits that create slots or groups take their ids from the edit's own id, so the
 * new things have the same ids on every device.
 */
export class LiveDoc<S, A> {
  private readonly spec: DocSpec<S, A>;
  private readonly transport: RoomTransport;
  private readonly store: ReducerStore<S, A>;
  private readonly clientId: string;

  private confirmed: S;
  private confirmedSeq = 0;
  private snapshotSeq = 0;
  private loaded = false;
  private buffered: RoomOp[] = [];
  private pending: PendingOp<A>[] = [];

  private info: LiveInfo = { status: 'connecting', peers: 1, unsent: 0 };
  private listeners = new Set<() => void>();
  private cleanups: (() => void)[] = [];
  private stopped = false;
  private sending = false;
  private retryMs = 1000;
  private retryTimer: number | undefined;
  private snapshotTimer: number | undefined;
  private catchUpRunning: Promise<void> | null = null;

  constructor(spec: DocSpec<S, A>, transport: RoomTransport, store: ReducerStore<S, A>, clientId: string) {
    this.spec = spec;
    this.transport = transport;
    this.store = store;
    this.clientId = clientId;
    this.confirmed = store.getState();
  }

  getInfo = (): LiveInfo => this.info;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async start(): Promise<void> {
    this.cleanups.push(this.store.intercept((action) => this.dispatch(action)));
    this.cleanups.push(
      this.transport.connect({
        onOp: (op) => this.receive(op),
        onConnected: (connected) => {
          if (connected) {
            // Edits may have been missed while disconnected.
            if (this.loaded) void this.catchUp();
            this.flush();
          } else if (this.loaded && this.info.status === 'live') {
            this.setInfo({ status: 'offline' });
          }
        },
        onPeers: (peers) => this.setInfo({ peers: Math.max(1, peers) }),
      }),
    );

    const poll = window.setInterval(() => {
      if (this.loaded) void this.catchUp();
      else void this.load();
    }, POLL_MS);
    const wake = () => {
      if (document.visibilityState === 'hidden') return;
      if (this.loaded) void this.catchUp();
      else void this.load();
      this.flush();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    this.cleanups.push(() => {
      window.clearInterval(poll);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    });

    await this.load();
  }

  /** Stops syncing. The store keeps the board as it is now, as a local copy. */
  stop(): void {
    this.stopped = true;
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.snapshotTimer);
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.listeners.clear();
  }

  private setInfo(patch: Partial<LiveInfo>) {
    const next = { ...this.info, ...patch, unsent: this.pending.length };
    if (
      next.status === this.info.status &&
      next.peers === this.info.peers &&
      next.unsent === this.info.unsent
    ) {
      return;
    }
    this.info = next;
    for (const listener of this.listeners) listener();
  }

  /** Loads (or reloads) the room from its snapshot plus the edits after it. */
  private async load(): Promise<void> {
    if (this.stopped) return;
    try {
      const room = await this.transport.fetchSnapshot();
      if (this.stopped) return;
      if (!room || room.kind !== this.spec.kind) {
        this.setInfo({ status: 'missing' });
        return;
      }
      const ops = await this.transport.fetchOps(room.snapshotSeq);
      if (this.stopped) return;

      this.confirmed = this.spec.parseState(room.snapshot) ?? this.confirmed;
      this.confirmedSeq = room.snapshotSeq;
      this.snapshotSeq = room.snapshotSeq;
      // Edits of ours that the snapshot already contains must not be applied a second time.
      this.pending = this.pending.filter(
        (op) => op.state !== 'sent' || (op.seq ?? 0) > room.snapshotSeq,
      );
      this.loaded = true;
      for (const op of [...ops, ...this.buffered.splice(0)].sort((a, b) => a.seq - b.seq)) {
        if (op.seq === this.confirmedSeq + 1) this.apply(op);
      }
      this.publish();
      this.setInfo({ status: 'live' });
      this.flush();
    } catch {
      if (!this.stopped) this.setInfo({ status: 'offline' });
    }
  }

  private receive(op: RoomOp) {
    if (!this.loaded) {
      this.buffered.push(op);
      return;
    }
    if (op.seq <= this.confirmedSeq) return;
    if (op.seq > this.confirmedSeq + 1) {
      void this.catchUp();
      return;
    }
    this.apply(op);
    this.publish();
    if (this.info.status !== 'live') this.setInfo({ status: 'live' });
  }

  /** Fetches whatever was missed. Falls back to a full reload if history was trimmed. */
  private catchUp(): Promise<void> {
    this.catchUpRunning ??= (async () => {
      try {
        const ops = await this.transport.fetchOps(this.confirmedSeq);
        if (this.stopped) return;
        if (ops.length > 0 && ops[0].seq !== this.confirmedSeq + 1) {
          await this.load();
          return;
        }
        for (const op of ops) {
          if (op.seq === this.confirmedSeq + 1) this.apply(op);
        }
        this.publish();
        this.setInfo({ status: 'live' });
        this.flush();
      } catch {
        if (!this.stopped) this.setInfo({ status: 'offline' });
      } finally {
        this.catchUpRunning = null;
      }
    })();
    return this.catchUpRunning;
  }

  private apply(op: RoomOp) {
    const action = this.spec.parseAction(op.action);
    if (action) this.confirmed = this.reduce(this.confirmed, op.opId, action);
    this.confirmedSeq = op.seq;
    const mine = this.pending.findIndex((pending) => pending.opId === op.opId);
    if (mine >= 0) this.pending.splice(mine, 1);
    this.scheduleSnapshot();
  }

  private reduce(state: S, opId: string, action: A): S {
    try {
      return withIdSeed(opId, () => this.spec.reduce(state, action)) ?? state;
    } catch {
      // A bad edit from someone else's device is skipped rather than breaking the board.
      return state;
    }
  }

  /** Shows the confirmed state with this device's unconfirmed edits on top. */
  private publish() {
    let state = this.confirmed;
    for (const op of this.pending) {
      state = this.reduce(state, op.opId, op.action);
    }
    this.store.setState(state);
    this.setInfo({});
  }

  private dispatch(action: A) {
    const last = this.pending.at(-1);
    const merged = last?.state === 'queued' && this.spec.merge?.(last.action, action);
    if (last && merged) {
      last.action = merged;
    } else {
      this.pending.push({ opId: newOpId(this.clientId), action, state: 'queued' });
    }
    this.publish();
    this.flush();
  }

  /** Sends queued edits one at a time, in order, retrying with backoff when offline. */
  private flush() {
    if (this.sending || this.stopped || !this.loaded) return;
    const next = this.pending.find((op) => op.state === 'queued');
    if (!next) return;
    this.sending = true;
    next.state = 'sending';
    void this.transport
      .pushOp(next.opId, next.action)
      .then((seq) => {
        next.state = 'sent';
        next.seq = seq;
        this.retryMs = 1000;
        if (this.info.status === 'offline') this.setInfo({ status: 'live' });
        if (seq <= this.confirmedSeq) {
          // A retry of an edit that was stored before and is already in the loaded snapshot.
          const index = this.pending.indexOf(next);
          if (index >= 0) this.pending.splice(index, 1);
          this.publish();
          return;
        }
        // The edit normally comes straight back over the live stream. If it hasn't shortly,
        // the stream may be down, so fetch it.
        window.setTimeout(() => {
          if (!this.stopped && this.confirmedSeq < seq) void this.catchUp();
        }, 2000);
      })
      .catch((error: unknown) => {
        next.state = 'queued';
        if (error instanceof RoomNotFoundError) {
          this.setInfo({ status: 'missing' });
          return;
        }
        this.setInfo({ status: 'offline' });
        window.clearTimeout(this.retryTimer);
        this.retryTimer = window.setTimeout(() => this.flush(), this.retryMs);
        this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
      })
      .finally(() => {
        this.sending = false;
        if (this.info.status !== 'offline' && this.info.status !== 'missing') this.flush();
      });
  }

  /** Saves the whole room now and then, so new visitors don't replay a long history. */
  private scheduleSnapshot() {
    if (this.confirmedSeq - this.snapshotSeq < SNAPSHOT_EVERY) return;
    if (this.snapshotTimer !== undefined) return;
    // A random delay so several open copies don't all save the same snapshot at once.
    this.snapshotTimer = window.setTimeout(() => {
      this.snapshotTimer = undefined;
      if (this.stopped || this.confirmedSeq - this.snapshotSeq < SNAPSHOT_EVERY) return;
      const seq = this.confirmedSeq;
      this.snapshotSeq = seq;
      this.transport.saveSnapshot(this.confirmed, seq).catch(() => {
        // Another copy will save one later; nothing is lost.
      });
    }, 2000 + Math.random() * 8000);
  }
}
