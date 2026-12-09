import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from './config';

export type RoomKind = 'board' | 'club';

/** One edit in a room's history. `seq` is gap-free per room: 1, 2, 3, ... */
export interface RoomOp {
  seq: number;
  opId: string;
  action: unknown;
}

export interface RoomSnapshot {
  kind: RoomKind;
  snapshot: unknown;
  snapshotSeq: number;
}

export interface TransportHandlers {
  onOp(op: RoomOp): void;
  /** True once subscribed (and again after every reconnect), false when the stream drops. */
  onConnected(connected: boolean): void;
  onPeers(count: number): void;
}

/** Everything the sync engine needs from a backend. Kept small so it can be faked in tests. */
export interface RoomTransport {
  /** Null when the room doesn't exist. */
  fetchSnapshot(): Promise<RoomSnapshot | null>;
  fetchOps(afterSeq: number): Promise<RoomOp[]>;
  pushOp(opId: string, action: unknown): Promise<number>;
  saveSnapshot(snapshot: unknown, seq: number): Promise<void>;
  connect(handlers: TransportHandlers): () => void;
}

export class RoomNotFoundError extends Error {
  constructor() {
    super('Room not found');
  }
}

const PAGE = 1000;

function toOp(row: { seq: unknown; op_id: unknown; action: unknown }): RoomOp {
  return { seq: Number(row.seq), opId: String(row.op_id), action: row.action };
}

export class SupabaseTransport implements RoomTransport {
  private readonly client: SupabaseClient;
  private readonly roomId: string;
  private readonly clientId: string;

  constructor(client: SupabaseClient, roomId: string, clientId: string) {
    this.client = client;
    this.roomId = roomId;
    this.clientId = clientId;
  }

  async fetchSnapshot(): Promise<RoomSnapshot | null> {
    const { data, error } = await this.client
      .from('rooms')
      .select('kind, snapshot, snapshot_seq')
      .eq('id', this.roomId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      kind: data.kind as RoomKind,
      snapshot: data.snapshot,
      snapshotSeq: Number(data.snapshot_seq),
    };
  }

  async fetchOps(afterSeq: number): Promise<RoomOp[]> {
    const ops: RoomOp[] = [];
    let after = afterSeq;
    for (;;) {
      const { data, error } = await this.client
        .from('room_ops')
        .select('seq, op_id, action')
        .eq('room_id', this.roomId)
        .gt('seq', after)
        .order('seq', { ascending: true })
        .limit(PAGE);
      if (error) throw error;
      const page = (data ?? []).map(toOp);
      ops.push(...page);
      if (page.length < PAGE) return ops;
      after = page[page.length - 1].seq;
    }
  }

  async pushOp(opId: string, action: unknown): Promise<number> {
    const { data, error } = await this.client.rpc('push_op', {
      p_room: this.roomId,
      p_op_id: opId,
      p_action: action,
    });
    if (error) {
      if (error.code === 'P0002') throw new RoomNotFoundError();
      throw error;
    }
    return Number(data);
  }

  async saveSnapshot(snapshot: unknown, seq: number): Promise<void> {
    const { error } = await this.client.rpc('save_snapshot', {
      p_room: this.roomId,
      p_snapshot: snapshot,
      p_seq: seq,
    });
    if (error) throw error;
  }

  connect(handlers: TransportHandlers): () => void {
    const channel = this.client.channel(`room:${this.roomId}`, {
      config: { presence: { key: this.clientId } },
    });
    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'room_ops',
          filter: `room_id=eq.${this.roomId}`,
        },
        (payload) => handlers.onOp(toOp(payload.new as { seq: unknown; op_id: unknown; action: unknown })),
      )
      .on('presence', { event: 'sync' }, () => {
        handlers.onPeers(Object.keys(channel.presenceState()).length);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          handlers.onConnected(true);
          void channel.track({ joinedAt: Date.now() });
        } else {
          handlers.onConnected(false);
        }
      });
    return () => {
      void this.client.removeChannel(channel);
    };
  }
}

export async function openTransport(roomId: string, clientId: string): Promise<RoomTransport> {
  return new SupabaseTransport(await getSupabase(), roomId, clientId);
}

export async function createRoom(kind: RoomKind, snapshot: unknown): Promise<string> {
  const client = await getSupabase();
  const { data, error } = await client.rpc('create_room', { p_kind: kind, p_snapshot: snapshot });
  if (error) throw error;
  return String(data);
}
