-- Club Clash Picker: live sync schema.
-- Paste this whole file into Supabase > SQL Editor > New query, and click Run.
-- Safe to run again: everything is created only if missing.
--
-- How sync works: each live board (or club roster) is a "room". Every edit is appended to
-- room_ops with the next sequence number for that room, and every open copy of the room
-- applies the edits in that order, so everyone ends up with the same board. A snapshot of
-- the whole room is saved now and then so a new visitor doesn't have to replay every edit.
--
-- Access is by link: whoever knows a room's id can read and edit it. There is no sign-in.

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('board', 'club')),
  snapshot jsonb not null,
  snapshot_seq bigint not null default 0,
  head_seq bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_snapshot_size check (pg_column_size(snapshot) < 512 * 1024)
);

create table if not exists public.room_ops (
  room_id uuid not null references public.rooms (id) on delete cascade,
  seq bigint not null,
  op_id text not null,
  action jsonb not null,
  created_at timestamptz not null default now(),
  primary key (room_id, seq),
  constraint room_ops_op_id unique (room_id, op_id),
  constraint room_ops_action_size check (pg_column_size(action) < 256 * 1024)
);

alter table public.rooms enable row level security;
alter table public.room_ops enable row level security;

-- Anyone may read (they still need the room's id, which is a random UUID in the link).
-- Writes go through the functions below only, so nobody can rewrite or delete history.
drop policy if exists "rooms are readable" on public.rooms;
create policy "rooms are readable" on public.rooms for select to anon, authenticated using (true);
drop policy if exists "ops are readable" on public.room_ops;
create policy "ops are readable" on public.room_ops for select to anon, authenticated using (true);

grant select on public.rooms, public.room_ops to anon, authenticated;
revoke insert, update, delete on public.rooms, public.room_ops from anon, authenticated;

-- Creates a room and returns its id.
create or replace function public.create_room(p_kind text, p_snapshot jsonb)
returns uuid
language sql
security definer
set search_path = public
as $$
  insert into public.rooms (kind, snapshot) values (p_kind, p_snapshot) returning id;
$$;

-- Appends one edit and returns its sequence number. Locking the room row while numbering
-- means edits commit in sequence order, so clients can spot a missed edit by a gap.
-- Sending the same op_id twice (a retry after a dropped connection) returns the first seq.
create or replace function public.push_op(p_room uuid, p_op_id text, p_action jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq bigint;
begin
  select seq into v_seq from public.room_ops where room_id = p_room and op_id = p_op_id;
  if found then
    return v_seq;
  end if;

  update public.rooms
     set head_seq = head_seq + 1, updated_at = now()
   where id = p_room
   returning head_seq into v_seq;
  if v_seq is null then
    raise exception 'room not found' using errcode = 'P0002';
  end if;

  insert into public.room_ops (room_id, seq, op_id, action)
  values (p_room, v_seq, p_op_id, p_action);
  return v_seq;
end;
$$;

-- Saves the whole room as of edit p_seq. Older snapshots never overwrite newer ones.
-- Edits already in a snapshot are cleared out after a day to keep the table small.
create or replace function public.save_snapshot(p_room uuid, p_snapshot jsonb, p_seq bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.rooms
     set snapshot = p_snapshot, snapshot_seq = p_seq
   where id = p_room and p_seq > snapshot_seq and p_seq <= head_seq;
  if found then
    delete from public.room_ops
     where room_id = p_room and seq <= p_seq and created_at < now() - interval '1 day';
  end if;
end;
$$;

revoke all on function public.create_room(text, jsonb) from public;
revoke all on function public.push_op(uuid, text, jsonb) from public;
revoke all on function public.save_snapshot(uuid, jsonb, bigint) from public;
grant execute on function public.create_room(text, jsonb) to anon, authenticated;
grant execute on function public.push_op(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.save_snapshot(uuid, jsonb, bigint) to anon, authenticated;

-- Stream new edits to everyone in the room.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_ops'
  ) then
    alter publication supabase_realtime add table public.room_ops;
  end if;
end;
$$;
