-- Nodexi Phase 1: accounts + cloud saving.  Target: Supabase (Postgres 15+ with the standard `auth` schema).
-- Security model: every table has row-level security; students can only ever see their own rows.
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run once; see docs/SUPABASE_SETUP.md.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- limits (mirror circuit.js)
create or replace function public.nx_valid_circuit(d jsonb) returns boolean
language sql immutable as $$
  -- CASE keeps the checks in order: SQL `AND` does not short-circuit, so a scalar "gates" must be rejected before its length is read.
  select coalesce(
    case
      when jsonb_typeof(d) is distinct from 'object' then false
      when jsonb_typeof(d -> 'gates') is distinct from 'array' then false
      when jsonb_array_length(d -> 'gates') > 1500 then false
      when d -> 'connections' is not null and jsonb_typeof(d -> 'connections') is distinct from 'array' then false
      when d -> 'connections' is not null and jsonb_array_length(d -> 'connections') > 6000 then false
      when octet_length(d::text) > 3000000 then false
      else true
    end, false)
$$;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 60),
  role         text not null default 'student' check (role in ('student', 'teacher')),   -- teachers are granted by an administrator, never self-service
  consent_at   timestamptz,                                                               -- when the person accepted the privacy notice / terms
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, consent_at)
  values (new.id,
          nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1)), 60), ''),
          case when (new.raw_user_meta_data ->> 'consent_at') ~ '^\d{4}-\d{2}-\d{2}T' then (new.raw_user_meta_data ->> 'consent_at')::timestamptz end)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.profiles_bu() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists profiles_bu on public.profiles;
create trigger profiles_bu before update on public.profiles for each row execute function public.profiles_bu();

-- ---------------------------------------------------------------- circuits
create table if not exists public.circuits (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  data        jsonb not null check (public.nx_valid_circuit(data)),
  gate_count  int  not null default 0,          -- derived by trigger; clients cannot set it
  wire_count  int  not null default 0,
  version     int  not null default 1,          -- optimistic concurrency: bumped by trigger on every update
  client_id   text check (client_id is null or char_length(client_id) <= 80),   -- idempotency key for the one-time import of local saves
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz                       -- soft delete ("trash"); purged after 30 days
);
-- plain (not partial) so that API upserts can use it as a conflict target; NULL client_ids never collide.
alter table public.circuits drop constraint if exists circuits_owner_client_id;
alter table public.circuits add constraint circuits_owner_client_id unique (owner_id, client_id);
create index if not exists circuits_owner_updated on public.circuits (owner_id, updated_at desc);

create or replace function public.circuits_biu() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.circuits c where c.owner_id = new.owner_id and c.deleted_at is null) >= 200 then
      raise exception 'circuit quota reached (200 saved circuits)' using errcode = 'P0001';
    end if;
    new.version := 1; new.created_at := now();
  else
    if new.owner_id is distinct from old.owner_id then raise exception 'owner cannot be changed' using errcode = 'P0001'; end if;
    new.id := old.id; new.created_at := old.created_at; new.version := old.version + 1;
  end if;
  new.updated_at := now();
  -- BEFORE triggers run before CHECK constraints, so this must not fail on malformed data (the CHECK then rejects it cleanly).
  new.gate_count := case when jsonb_typeof(new.data -> 'gates') = 'array' then jsonb_array_length(new.data -> 'gates') else 0 end;
  new.wire_count := case when jsonb_typeof(new.data -> 'connections') = 'array' then jsonb_array_length(new.data -> 'connections') else 0 end;
  return new;
end $$;
drop trigger if exists circuits_biu on public.circuits;
create trigger circuits_biu before insert or update on public.circuits for each row execute function public.circuits_biu();

-- ---------------------------------------------------------------- version history (last 20 snapshots of the circuit data)
create table if not exists public.circuit_versions (
  circuit_id uuid not null references public.circuits(id) on delete cascade,
  version    int  not null,
  name       text not null,
  data       jsonb not null,
  saved_at   timestamptz not null default now(),
  primary key (circuit_id, version)
);
create or replace function public.circuits_snapshot() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.data is distinct from new.data then
    insert into public.circuit_versions (circuit_id, version, name, data) values (old.id, old.version, old.name, old.data) on conflict do nothing;
    delete from public.circuit_versions where circuit_id = old.id and version <= old.version - 20;
  end if;
  return null;
end $$;
drop trigger if exists circuits_snapshot on public.circuits;
create trigger circuits_snapshot after update on public.circuits for each row execute function public.circuits_snapshot();

-- ---------------------------------------------------------------- privileges + row-level security
revoke all on public.profiles, public.circuits, public.circuit_versions from anon, authenticated, public;
grant select on public.profiles to authenticated;
grant update (display_name, consent_at) on public.profiles to authenticated;
grant select, insert, update, delete on public.circuits to authenticated;
grant select on public.circuit_versions to authenticated;

alter table public.profiles         enable row level security;
alter table public.circuits         enable row level security;
alter table public.circuit_versions enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists circuits_select on public.circuits;
create policy circuits_select on public.circuits for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists circuits_insert on public.circuits;
create policy circuits_insert on public.circuits for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists circuits_update on public.circuits;
create policy circuits_update on public.circuits for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists circuits_delete on public.circuits;
create policy circuits_delete on public.circuits for delete to authenticated using (owner_id = (select auth.uid()));

drop policy if exists versions_select on public.circuit_versions;
create policy versions_select on public.circuit_versions for select to authenticated
  using (exists (select 1 from public.circuits c where c.id = circuit_id and c.owner_id = (select auth.uid())));

-- ---------------------------------------------------------------- privacy functions
-- Everything a person has stored, as one JSON document (the "download my data" button).
create or replace function public.export_my_data() returns jsonb
language sql stable security invoker as $$
  select jsonb_build_object(
    'exported_at', now(),
    'profile',  (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'circuits', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.circuits c where c.owner_id = auth.uid()), '[]'::jsonb))
$$;

-- Permanently deletes the calling user's account and everything that belongs to it (cascade).
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- Removes this user's circuits that have been in the trash for more than 30 days.
create or replace function public.purge_my_trash() returns int
language sql security invoker as $$
  with d as (delete from public.circuits where owner_id = auth.uid() and deleted_at < now() - interval '30 days' returning 1) select count(*)::int from d
$$;

revoke execute on function public.export_my_data(), public.delete_my_account(), public.purge_my_trash() from public, anon;
grant  execute on function public.export_my_data(), public.delete_my_account(), public.purge_my_trash() to authenticated;
