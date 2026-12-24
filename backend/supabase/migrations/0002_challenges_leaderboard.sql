-- Nodexi Phase 3: circuit challenges, leaderboard, verifiable certificates.   Requires 0001.
-- SECURITY MODEL
--   * Solutions are verified by a SERVER function (backend/supabase/functions/submit-challenge) that re-runs the real simulator.
--     Browsers can NOT insert submissions: the table has no INSERT/UPDATE/DELETE privilege for anon/authenticated.
--   * `profiles` stays private (owner-only). The leaderboard is a separate, opt-in, read-only view of a few columns
--     (display name, counts, tier) keyed by a random public_id — never the e-mail or the auth user id.
--   * Certificates get their identifier from the server, so a certificate URL can be checked by anyone but cannot be forged.

-- ---------------------------------------------------------------- catalogue (seeded by 0003, generated from challenges.json)
create table if not exists public.challenges (
  id       text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  title    text not null check (char_length(title) between 1 and 120),
  tier     text not null check (tier in ('bronze', 'silver', 'gold')),
  points   int  not null check (points between 1 and 1000),
  position int  not null default 0
);
alter table public.challenges enable row level security;
revoke all on public.challenges from anon, authenticated, public;
grant select on public.challenges to anon, authenticated;
drop policy if exists challenges_read on public.challenges;
create policy challenges_read on public.challenges for select to anon, authenticated using (true);

-- ---------------------------------------------------------------- profile additions
alter table public.profiles
  add column if not exists solved_count       int  not null default 0 check (solved_count >= 0),
  add column if not exists rank_points        int  not null default 0 check (rank_points >= 0),
  add column if not exists tier               text check (tier in ('bronze', 'silver', 'gold')),
  add column if not exists public_id          uuid not null default gen_random_uuid(),
  add column if not exists leaderboard_public boolean not null default false,   -- opt-in: nobody appears publicly by default
  add column if not exists share_solutions    boolean not null default false;   -- opt-in: show my circuits on my public page
create unique index if not exists profiles_public_id on public.profiles (public_id);
create index if not exists profiles_leaderboard on public.profiles (rank_points desc, solved_count desc) where leaderboard_public;
-- people may change ONLY these two new flags (counters / tier / public_id are server-controlled)
grant update (leaderboard_public, share_solutions) on public.profiles to authenticated;

-- ---------------------------------------------------------------- submissions (written ONLY by the server function)
create table if not exists public.challenge_submissions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  challenge_id text not null references public.challenges(id),
  gate_count   int  not null check (gate_count between 0 and 200),
  wire_count   int  not null check (wire_count between 0 and 2000),
  circuit      jsonb not null check (public.nx_valid_circuit(circuit)),
  points       int  not null check (points > 0),
  attempts     int  not null default 1,
  completed_at timestamptz not null default now(),    -- first time it was solved
  updated_at   timestamptz not null default now(),
  unique (user_id, challenge_id)
);
create index if not exists submissions_user on public.challenge_submissions (user_id);
alter table public.challenge_submissions enable row level security;
revoke all on public.challenge_submissions from anon, authenticated, public;
grant select on public.challenge_submissions to authenticated;
drop policy if exists submissions_select on public.challenge_submissions;
create policy submissions_select on public.challenge_submissions for select to authenticated using (user_id = (select auth.uid()));

-- keep the denormalised counters in step with the submissions (server-side, cannot be forged)
create or replace function public.nx_tier(solved int, total int) returns text language sql immutable as $$
  select case when total > 0 and solved >= total then 'gold' when solved >= 15 then 'silver' when solved >= 5 then 'bronze' end
$$;
create or replace function public.refresh_profile_progress(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int; pts int; total int;
begin
  select count(*), coalesce(sum(points), 0) into n, pts from public.challenge_submissions where user_id = p_user;
  select count(*) into total from public.challenges;
  update public.profiles set solved_count = n, rank_points = pts, tier = public.nx_tier(n, total) where id = p_user;
end $$;
create or replace function public.submissions_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.refresh_profile_progress(coalesce(new.user_id, old.user_id)); return null; end $$;
drop trigger if exists submissions_after on public.challenge_submissions;
create trigger submissions_after after insert or update or delete on public.challenge_submissions for each row execute function public.submissions_after();
revoke execute on function public.refresh_profile_progress(uuid), public.nx_tier(int, int) from public, anon, authenticated;

-- ---------------------------------------------------------------- server-only functions
create table if not exists public.submission_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists submission_log_user on public.submission_log (user_id, at desc);
alter table public.submission_log enable row level security;
revoke all on public.submission_log from anon, authenticated, public;

-- true = allowed (and the attempt is counted); false = too many attempts in the window
create or replace function public.check_submission_rate(p_user uuid, p_max int default 12, p_window interval default interval '1 minute') returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.submission_log where user_id = p_user and at < now() - interval '1 hour';
  select count(*) into n from public.submission_log where user_id = p_user and at > now() - p_window;
  if n >= p_max then return false; end if;
  insert into public.submission_log (user_id) values (p_user); return true;
end $$;

-- Records a solution that the server function has ALREADY verified. Points come from the catalogue, never from the caller.
create or replace function public.record_challenge_solution(p_user uuid, p_challenge text, p_gate_count int, p_wire_count int, p_circuit jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ch record; prev record; is_new boolean := false; improved boolean := false; pr record; best int;
begin
  select * into ch from public.challenges where id = p_challenge;
  if not found then raise exception 'unknown challenge' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'unknown user' using errcode = 'P0002'; end if;
  select * into prev from public.challenge_submissions where user_id = p_user and challenge_id = p_challenge for update;
  if not found then
    insert into public.challenge_submissions (user_id, challenge_id, gate_count, wire_count, circuit, points) values (p_user, p_challenge, p_gate_count, p_wire_count, p_circuit, ch.points);
    is_new := true; best := p_gate_count;
  else
    best := prev.gate_count;
    if p_gate_count < prev.gate_count then
      update public.challenge_submissions set gate_count = p_gate_count, wire_count = p_wire_count, circuit = p_circuit, attempts = attempts + 1, updated_at = now() where id = prev.id; improved := true; best := p_gate_count;
    else update public.challenge_submissions set attempts = attempts + 1, updated_at = now() where id = prev.id; end if;
  end if;
  select solved_count, rank_points, tier into pr from public.profiles where id = p_user;
  return jsonb_build_object('new', is_new, 'improved', improved, 'points', ch.points, 'best_gate_count', best, 'solved_count', pr.solved_count, 'rank_points', pr.rank_points, 'tier', pr.tier);
end $$;
revoke execute on function public.check_submission_rate(uuid, int, interval), public.record_challenge_solution(uuid, text, int, int, jsonb) from public, anon, authenticated;
grant  execute on function public.check_submission_rate(uuid, int, interval), public.record_challenge_solution(uuid, text, int, int, jsonb) to service_role;

-- ---------------------------------------------------------------- public, opt-in read access
create or replace function public.get_leaderboard(p_limit int default 100, p_offset int default 0, p_tier text default null)
returns table (rank bigint, public_id uuid, display_name text, solved_count int, rank_points int, tier text)
language sql stable security definer set search_path = public as $$
  select * from (
    select rank() over (order by p.rank_points desc, p.solved_count desc) as rank, p.public_id, coalesce(p.display_name, 'Anonymous') as display_name, p.solved_count, p.rank_points, p.tier
    from public.profiles p where p.leaderboard_public and p.solved_count > 0) r
  where p_tier is null or r.tier = p_tier
  order by r.rank, r.display_name, r.public_id
  limit least(greatest(coalesce(p_limit, 100), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
$$;

create or replace function public.get_public_profile(p_public_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p record; solved jsonb; circuits jsonb; rk bigint;
begin
  select * into p from public.profiles where public_id = p_public_id and leaderboard_public;
  if not found then return null; end if;          -- unknown and private look the same: no enumeration
  select jsonb_agg(jsonb_build_object('challenge_id', s.challenge_id, 'title', c.title, 'tier', c.tier, 'points', s.points, 'gate_count', s.gate_count, 'completed_at', s.completed_at) order by s.completed_at)
    into solved from public.challenge_submissions s join public.challenges c on c.id = s.challenge_id where s.user_id = p.id;
  select count(*) + 1 into rk from public.profiles q where q.leaderboard_public and q.solved_count > 0 and (q.rank_points > p.rank_points or (q.rank_points = p.rank_points and q.solved_count > p.solved_count));
  if p.share_solutions then
    select jsonb_agg(jsonb_build_object('challenge_id', s.challenge_id, 'circuit', s.circuit) order by s.completed_at) into circuits from public.challenge_submissions s where s.user_id = p.id;
  end if;
  return jsonb_build_object('display_name', coalesce(p.display_name, 'Anonymous'), 'solved_count', p.solved_count, 'rank_points', p.rank_points, 'tier', p.tier, 'rank', rk,
    'solved', coalesce(solved, '[]'::jsonb), 'solutions_shared', p.share_solutions, 'circuits', case when p.share_solutions then coalesce(circuits, '[]'::jsonb) end);
end $$;

-- ---------------------------------------------------------------- certificates
create table if not exists public.certificates (
  id            text primary key check (id ~ '^NX-[0-9]{4}-[0-9A-F]{12}$'),
  user_id       uuid not null references auth.users(id) on delete cascade,
  tier          text not null check (tier in ('bronze', 'silver', 'gold')),
  holder_name   text not null check (char_length(holder_name) between 1 and 60),   -- as typed by the holder; identity is NOT verified
  issued_at     timestamptz not null default now(),
  challenge_ids text[] not null,
  unique (user_id, tier)
);
alter table public.certificates enable row level security;
revoke all on public.certificates from anon, authenticated, public;
grant select on public.certificates to authenticated;
drop policy if exists certificates_select on public.certificates;
create policy certificates_select on public.certificates for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.issue_certificate(p_tier text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n int; total int; need int; ids text[]; c record; nm text := btrim(coalesce(p_name, '')); cid text; tries int := 0;
begin
  if uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if p_tier not in ('bronze', 'silver', 'gold') then raise exception 'unknown tier' using errcode = 'P0001'; end if;
  select count(*), coalesce(array_agg(challenge_id order by challenge_id), '{}') into n, ids from public.challenge_submissions where user_id = uid;
  select count(*) into total from public.challenges;
  need := case p_tier when 'bronze' then 5 when 'silver' then 15 else total end;
  if total = 0 or n < need then raise exception 'not eligible yet: % of % challenges solved', n, need using errcode = 'P0001'; end if;
  select * into c from public.certificates where user_id = uid and tier = p_tier;
  if found then return jsonb_build_object('id', c.id, 'tier', c.tier, 'holder_name', c.holder_name, 'issued_at', c.issued_at, 'challenge_ids', to_jsonb(c.challenge_ids), 'existing', true); end if;
  if char_length(nm) not between 1 and 60 then raise exception 'name must be 1 to 60 characters' using errcode = '22023'; end if;
  loop
    cid := 'NX-' || to_char(now(), 'YYYY') || '-' || upper(encode(gen_random_bytes(6), 'hex'));
    begin
      insert into public.certificates (id, user_id, tier, holder_name, challenge_ids) values (cid, uid, p_tier, nm, ids) returning * into c; exit;
    exception when unique_violation then
      if exists (select 1 from public.certificates where user_id = uid and tier = p_tier) then select * into c from public.certificates where user_id = uid and tier = p_tier; exit; end if;
      tries := tries + 1; if tries > 5 then raise; end if;
    end;
  end loop;
  return jsonb_build_object('id', c.id, 'tier', c.tier, 'holder_name', c.holder_name, 'issued_at', c.issued_at, 'challenge_ids', to_jsonb(c.challenge_ids), 'existing', false);
end $$;

create or replace function public.verify_certificate(p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c record; list jsonb;
begin
  select * into c from public.certificates where id = upper(btrim(coalesce(p_id, '')));
  if not found then return jsonb_build_object('valid', false); end if;
  select jsonb_agg(jsonb_build_object('id', ch.id, 'title', ch.title, 'tier', ch.tier) order by ch.position, ch.id) into list from public.challenges ch where ch.id = any (c.challenge_ids);
  return jsonb_build_object('valid', true, 'id', c.id, 'holder_name', c.holder_name, 'tier', c.tier, 'issued_at', c.issued_at, 'challenges', coalesce(list, '[]'::jsonb));
end $$;

revoke execute on function public.get_leaderboard(int, int, text), public.get_public_profile(uuid), public.verify_certificate(text), public.issue_certificate(text, text) from public, anon, authenticated;
grant  execute on function public.get_leaderboard(int, int, text), public.get_public_profile(uuid), public.verify_certificate(text) to anon, authenticated;
grant  execute on function public.issue_certificate(text, text) to authenticated;

-- ---------------------------------------------------------------- privacy: the data export now includes these tables
create or replace function public.export_my_data() returns jsonb
language sql stable security invoker as $$
  select jsonb_build_object(
    'exported_at', now(),
    'profile',  (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'circuits', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.circuits c where c.owner_id = auth.uid()), '[]'::jsonb),
    'challenge_submissions', coalesce((select jsonb_agg(to_jsonb(s) order by s.completed_at) from public.challenge_submissions s where s.user_id = auth.uid()), '[]'::jsonb),
    'certificates', coalesce((select jsonb_agg(to_jsonb(x) order by x.issued_at) from public.certificates x where x.user_id = auth.uid()), '[]'::jsonb))
$$;
revoke execute on function public.export_my_data() from public, anon;
grant  execute on function public.export_my_data() to authenticated;
