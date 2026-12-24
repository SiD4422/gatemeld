-- Challenges, leaderboard, certificates: access control, integrity, privacy.  (needs helpers.sql; runs after rls.test.sql)
truncate auth.users cascade;
insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'ann@example.test',  '{"display_name":"Ann"}'),
  ('a2000000-0000-0000-0000-000000000002', 'bob@example.test',  '{"display_name":"Bob"}'),
  ('a3000000-0000-0000-0000-000000000003', 'cy@example.test',   '{"display_name":"Cy"}'),
  ('a4000000-0000-0000-0000-000000000004', 'dee@example.test',  '{"display_name":"Dee"}'),
  ('a5000000-0000-0000-0000-000000000005', 'eve@example.test',  '{"display_name":"Eve"}');
create or replace function t.svc() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '{"role":"service_role"}', true); execute 'set local role service_role'; end $$;
create or replace function t.solve(u uuid, ch text, gates int default 3) returns jsonb language sql as $$ select public.record_challenge_solution(u, ch, gates, 4, t.circuit(2)) $$;
create or replace function t.ids(n int) returns text[] language sql as $$ select array_agg(id) from (select id from public.challenges order by position limit n) x $$;

-- ============================== structure and privileges ==============================
do $$ declare a constant uuid := 'a1000000-0000-0000-0000-000000000001'; begin
  perform t.ok('the catalogue was seeded from challenges.json (18 challenges, 6 per tier)', (select count(*) from public.challenges) = 18 and (select count(*) from public.challenges where tier = 'bronze') = 6 and (select count(*) from public.challenges where tier = 'gold') = 6);
  perform t.ok('points come from the tier (10 / 25 / 50)', (select min(points) from public.challenges where tier = 'bronze') = 10 and (select max(points) from public.challenges where tier = 'silver') = 25 and (select min(points) from public.challenges where tier = 'gold') = 50);
  perform t.ok('RLS is on for every new table', (select bool_and(relrowsecurity) from pg_class where oid in ('public.challenges'::regclass, 'public.challenge_submissions'::regclass, 'public.certificates'::regclass, 'public.submission_log'::regclass)));
  perform t.ok('nobody but the server can write submissions, certificates or the log',
    not (has_table_privilege('authenticated', 'public.challenge_submissions', 'insert') or has_table_privilege('authenticated', 'public.challenge_submissions', 'update') or has_table_privilege('authenticated', 'public.challenge_submissions', 'delete')
      or has_table_privilege('anon', 'public.challenge_submissions', 'insert') or has_table_privilege('authenticated', 'public.certificates', 'insert') or has_table_privilege('authenticated', 'public.certificates', 'update')
      or has_table_privilege('authenticated', 'public.submission_log', 'select') or has_table_privilege('authenticated', 'public.challenges', 'insert') or has_table_privilege('anon', 'public.challenges', 'update')));
  perform t.ok('anonymous visitors cannot read submissions or certificates tables', not (has_table_privilege('anon', 'public.challenge_submissions', 'select') or has_table_privilege('anon', 'public.certificates', 'select')));
  perform t.ok('record_challenge_solution / check_submission_rate are server-only',
    not (has_function_privilege('authenticated', 'public.record_challenge_solution(uuid,text,int,int,jsonb)', 'execute') or has_function_privilege('anon', 'public.record_challenge_solution(uuid,text,int,int,jsonb)', 'execute')
      or has_function_privilege('authenticated', 'public.check_submission_rate(uuid,int,interval)', 'execute')) and has_function_privilege('service_role', 'public.record_challenge_solution(uuid,text,int,int,jsonb)', 'execute'));
  perform t.ok('leaderboard, public profile and certificate check are readable by anonymous visitors', has_function_privilege('anon', 'public.get_leaderboard(int,int,text)', 'execute') and has_function_privilege('anon', 'public.get_public_profile(uuid)', 'execute') and has_function_privilege('anon', 'public.verify_certificate(text)', 'execute'));
  perform t.ok('issuing a certificate needs a signed-in user', not has_function_privilege('anon', 'public.issue_certificate(text,text)', 'execute') and has_function_privilege('authenticated', 'public.issue_certificate(text,text)', 'execute'));
  perform t.ok('new profile columns default to private and empty', (select leaderboard_public = false and share_solutions = false and solved_count = 0 and rank_points = 0 and tier is null and public_id is not null from public.profiles where id = a));
  perform t.ok('counters / tier / public_id cannot be edited by users', not (has_column_privilege('authenticated', 'public.profiles', 'solved_count', 'update') or has_column_privilege('authenticated', 'public.profiles', 'rank_points', 'update') or has_column_privilege('authenticated', 'public.profiles', 'tier', 'update') or has_column_privilege('authenticated', 'public.profiles', 'public_id', 'update')));
  perform t.ok('users CAN edit the two opt-in flags', has_column_privilege('authenticated', 'public.profiles', 'leaderboard_public', 'update') and has_column_privilege('authenticated', 'public.profiles', 'share_solutions', 'update'));
  perform t.anon();
  perform t.ok('the catalogue is public', t.n('select 1 from public.challenges') = 18);
  perform t.raises('the catalogue cannot be edited through the API', $q$update public.challenges set points = 1000$q$, '42501');
  perform t.admin();
end $$;

-- ============================== submissions cannot be forged from a browser ==============================
do $$ declare a constant uuid := 'a1000000-0000-0000-0000-000000000001'; begin
  perform t.become(a);
  perform t.raises('a signed-in user cannot INSERT a submission (the leaderboard cannot be forged)', format($q$insert into public.challenge_submissions (user_id, challenge_id, gate_count, wire_count, circuit, points) values (%L, 'half-adder', 2, 2, %L, 10)$q$, a, t.circuit(1)::text), '42501');
  perform t.raises('...nor UPDATE one', $q$update public.challenge_submissions set points = 1000$q$, '42501');
  perform t.raises('...nor call the recording function', format($q$select public.record_challenge_solution(%L, 'half-adder', 2, 2, %L)$q$, a, t.circuit(1)::text), '42501');
  perform t.raises('...nor promote themselves by writing the counters', $q$update public.profiles set solved_count = 18, rank_points = 9999, tier = 'gold'$q$, '42501');
  perform t.admin(); perform t.anon();
  perform t.raises('anonymous visitors cannot read submissions', 'select * from public.challenge_submissions', '42501');
  perform t.raises('anonymous visitors cannot call the recording function', format($q$select public.record_challenge_solution(%L, 'half-adder', 2, 2, %L)$q$, a, t.circuit(1)::text), '42501');
  perform t.admin();
end $$;

-- ============================== recording, points, tiers ==============================
do $$ declare a constant uuid := 'a1000000-0000-0000-0000-000000000001'; ids text[] := t.ids(18); r jsonb; i int; begin
  perform t.svc();
  r := t.solve(a, ids[1], 5);
  perform t.ok('first solve is recorded: new, points from the catalogue (not from the caller)', (r ->> 'new')::boolean and (r ->> 'points')::int = (select points from public.challenges where id = ids[1]) and (r ->> 'solved_count')::int = 1, r::text);
  perform t.ok('the profile counters were updated by the trigger', (select solved_count = 1 and rank_points = (select points from public.challenges where id = ids[1]) from public.profiles where id = a));
  r := t.solve(a, ids[1], 7);
  perform t.ok('solving the same challenge again gives NO extra points and does not improve a worse gate count', not (r ->> 'new')::boolean and not (r ->> 'improved')::boolean and (select solved_count = 1 and rank_points = (select points from public.challenges where id = ids[1]) from public.profiles where id = a) and (r ->> 'best_gate_count')::int = 5);
  r := t.solve(a, ids[1], 3);
  perform t.ok('a smaller design replaces the stored one (best gate count), still no extra points', (r ->> 'improved')::boolean and (select gate_count = 3 and attempts = 3 from public.challenge_submissions where user_id = a and challenge_id = ids[1]) and (select rank_points from public.profiles where id = a) = (select points from public.challenges where id = ids[1]));
  perform t.raises('an unknown challenge is refused', format($q$select public.record_challenge_solution(%L, 'does-not-exist', 1, 1, %L)$q$, a, t.circuit(1)::text), 'unknown challenge');
  perform t.raises('an unknown user is refused', format($q$select public.record_challenge_solution(gen_random_uuid(), %L, 1, 1, %L)$q$, ids[2], t.circuit(1)::text), 'unknown user');
  perform t.raises('an oversized circuit is refused by the table constraints', format($q$select public.record_challenge_solution(%L, %L, 1, 1, %L)$q$, a, ids[2], t.circuit(1501)::text), '23514');
  perform t.raises('an absurd gate count is refused', format($q$select public.record_challenge_solution(%L, %L, 99999, 1, %L)$q$, a, ids[2], t.circuit(1)::text), '23514');
  for i in 2..4 loop perform t.solve(a, ids[i]); end loop;
  perform t.ok('4 solved: no tier yet', (select tier is null and solved_count = 4 from public.profiles where id = a));
  perform t.solve(a, ids[5]);
  perform t.ok('5 solved: BRONZE', (select tier = 'bronze' from public.profiles where id = a));
  for i in 6..14 loop perform t.solve(a, ids[i]); end loop;
  perform t.ok('14 solved: still bronze', (select tier = 'bronze' and solved_count = 14 from public.profiles where id = a));
  perform t.solve(a, ids[15]);
  perform t.ok('15 solved: SILVER', (select tier = 'silver' from public.profiles where id = a));
  for i in 16..17 loop perform t.solve(a, ids[i]); end loop;
  perform t.ok('17 of 18 solved: still silver (gold needs EVERY challenge)', (select tier = 'silver' and solved_count = 17 from public.profiles where id = a));
  r := t.solve(a, ids[18]);
  perform t.ok('all 18 solved: GOLD, points = sum of the whole catalogue', (r ->> 'tier') = 'gold' and (select rank_points from public.profiles where id = a) = (select sum(points) from public.challenges), r::text);
  perform t.admin();
  delete from public.challenge_submissions where user_id = a and challenge_id = ids[18];
  perform t.ok('removing a submission recomputes counters and tier (gold -> silver)', (select tier = 'silver' and solved_count = 17 from public.profiles where id = a));
  perform t.become(a);
  perform t.ok('the owner can read their own submissions', t.n('select 1 from public.challenge_submissions') = 17);
  perform t.admin(); perform t.become('a2000000-0000-0000-0000-000000000002');
  perform t.ok('another user cannot read them', t.n('select 1 from public.challenge_submissions') = 0);
  perform t.admin();
end $$;

-- ============================== leaderboard privacy and ordering ==============================
do $$ declare a constant uuid := 'a1000000-0000-0000-0000-000000000001'; b constant uuid := 'a2000000-0000-0000-0000-000000000002'; c constant uuid := 'a3000000-0000-0000-0000-000000000003'; d constant uuid := 'a4000000-0000-0000-0000-000000000004'; e constant uuid := 'a5000000-0000-0000-0000-000000000005'; ids text[] := t.ids(18); i int; pid uuid; lb jsonb; pp jsonb; bobpid uuid; begin
  select public_id into bobpid from public.profiles where id = b;     -- fetched as admin: profiles is private to anon by design
  perform t.svc();
  for i in 1..6 loop perform t.solve(b, ids[i]); end loop;      -- Bob solves 6 (private)
  for i in 1..6 loop perform t.solve(c, ids[i]); end loop;      -- Cy solves the same 6 -> same points as Bob
  for i in 1..2 loop perform t.solve(e, ids[i]); end loop;      -- Eve solves 2
  perform t.admin();
  perform t.anon();
  perform t.ok('by default NOBODY is on the public leaderboard (opt-in)', t.n('select * from public.get_leaderboard()') = 0);
  perform t.admin();
  perform t.become(a); update public.profiles set leaderboard_public = true; perform t.admin();
  perform t.become(c); update public.profiles set leaderboard_public = true, share_solutions = true; perform t.admin();
  perform t.become(d); update public.profiles set leaderboard_public = true; perform t.admin();   -- Dee solved nothing
  perform t.become(e); update public.profiles set leaderboard_public = true; perform t.admin();
  perform t.become(b); perform t.ok('a user cannot opt SOMEONE ELSE in (0 rows)', t.upd($q$update public.profiles set leaderboard_public = true where id = 'a3000000-0000-0000-0000-000000000003'$q$) = 0); perform t.admin();
  perform t.anon();
  perform t.ok('only opted-in users with at least one solve are listed (Ann, Cy, Eve; not private Bob, not zero-solve Dee)', (select array_agg(display_name order by display_name) from public.get_leaderboard()) = array['Ann', 'Cy', 'Eve']);
  perform t.ok('ordered by points: Ann (17 solved) first', (select display_name from public.get_leaderboard() limit 1) = 'Ann' and (select rank from public.get_leaderboard() where display_name = 'Ann') = 1);
  perform t.ok('competition ranking: Cy is 2nd, Eve 3rd', (select rank from public.get_leaderboard() where display_name = 'Cy') = 2 and (select rank from public.get_leaderboard() where display_name = 'Eve') = 3);
  perform t.ok('the tier filter works', (select array_agg(display_name) from public.get_leaderboard(100, 0, 'silver')) = array['Ann'] and t.n($q$select 1 from public.get_leaderboard(100, 0, 'gold')$q$) = 0);
  perform t.ok('limit / offset page through the list; absurd limits are clamped', t.n('select 1 from public.get_leaderboard(1, 0)') = 1 and (select display_name from public.get_leaderboard(1, 1)) = 'Cy' and t.n('select 1 from public.get_leaderboard(-5, -3)') = 1 and t.n('select 1 from public.get_leaderboard(1000000, 0)') = 3);
  select to_jsonb(l) into lb from public.get_leaderboard(1) l;
  perform t.ok('a leaderboard row has exactly the documented keys (no e-mail, no account id)', (select array_agg(k order by k) from jsonb_object_keys(lb) k) = array['display_name', 'public_id', 'rank', 'rank_points', 'solved_count', 'tier'] and lb::text not like '%a1000000-0000%' and lb::text not like '%example.test%');
  select public_id into pid from public.get_leaderboard() where display_name = 'Cy';
  pp := public.get_public_profile(pid);
  perform t.ok('public profile of an opted-in user: name, counters, solved list, rank', pp ->> 'display_name' = 'Cy' and (pp ->> 'solved_count')::int = 6 and jsonb_array_length(pp -> 'solved') = 6 and (pp ->> 'rank')::int = 2);
  perform t.ok('...Cy chose to share solutions, so the circuits are included', (pp ->> 'solutions_shared')::boolean and jsonb_array_length(pp -> 'circuits') = 6);
  perform t.ok('the profile JSON never contains the account id or e-mail', pp::text not like '%a3000000-0000%' and pp::text not like '%cy@example.test%' and pp::text not like '%user_id%');
  select public_id into pid from public.get_leaderboard() where display_name = 'Ann';
  pp := public.get_public_profile(pid);
  perform t.ok('without share_solutions the circuits are NOT revealed (no copying of answers)', not (pp ->> 'solutions_shared')::boolean and pp -> 'circuits' = 'null'::jsonb and pp::text not like '%"circuit"%');
  perform t.ok('a private user (Bob) looks exactly like an unknown id: null', public.get_public_profile(bobpid) is null and public.get_public_profile(gen_random_uuid()) is null);
  perform t.admin(); perform t.become(a); update public.profiles set leaderboard_public = false; perform t.admin(); perform t.anon();
  perform t.ok('opting out removes the person from the list immediately', (select array_agg(display_name order by display_name) from public.get_leaderboard()) = array['Cy', 'Eve']);
  perform t.admin();
end $$;

-- ============================== certificates ==============================
do $$ declare a constant uuid := 'a1000000-0000-0000-0000-000000000001'; e constant uuid := 'a5000000-0000-0000-0000-000000000005'; b constant uuid := 'a2000000-0000-0000-0000-000000000002'; c constant uuid := 'a3000000-0000-0000-0000-000000000003'; cert jsonb; again jsonb; v jsonb; begin
  perform t.become(e);
  perform t.raises('Eve (2 solved) cannot get a bronze certificate yet', $q$select public.issue_certificate('bronze', 'Eve E')$q$, 'not eligible');
  perform t.admin(); perform t.anon();
  perform t.raises('anonymous visitors cannot issue certificates', $q$select public.issue_certificate('bronze', 'X')$q$, '42501');
  perform t.admin(); perform t.become(a);
  perform t.raises('an empty name is refused', $q$select public.issue_certificate('silver', '   ')$q$, 'name must be');
  perform t.raises('a 61-character name is refused', $q$select public.issue_certificate('silver', repeat('n', 61))$q$, 'name must be');
  perform t.raises('an unknown tier is refused', $q$select public.issue_certificate('platinum', 'Ann')$q$, 'unknown tier');
  perform t.raises('Ann (17 of 18) cannot get GOLD', $q$select public.issue_certificate('gold', 'Ann A')$q$, 'not eligible');
  cert := public.issue_certificate('silver', '  Ann Example  ');
  perform t.ok('silver certificate issued with a server-made id NX-<year>-<12 hex>, trimmed name', cert ->> 'id' ~ '^NX-[0-9]{4}-[0-9A-F]{12}$' and cert ->> 'holder_name' = 'Ann Example' and cert ->> 'tier' = 'silver' and jsonb_array_length(cert -> 'challenge_ids') = 17 and not (cert ->> 'existing')::boolean, cert::text);
  again := public.issue_certificate('silver', 'A Different Name');
  perform t.ok('asking again returns the SAME certificate (id and name unchanged)', again ->> 'id' = cert ->> 'id' and again ->> 'holder_name' = 'Ann Example' and (again ->> 'existing')::boolean);
  perform t.ok('a lower tier is also available to someone who qualifies', public.issue_certificate('bronze', 'Ann Example') ->> 'tier' = 'bronze');
  perform t.ok('the holder can read their own certificates', t.n('select 1 from public.certificates') = 2);
  perform t.raises('certificates cannot be written directly', format($q$insert into public.certificates (id, user_id, tier, holder_name, challenge_ids) values ('NX-2026-AAAAAAAAAAAA', %L, 'gold', 'Fake', '{}')$q$, a), '42501');
  perform t.admin(); perform t.become(b);
  perform t.ok('someone else cannot read Ann''s certificates', t.n('select 1 from public.certificates') = 0);
  perform t.admin(); perform t.anon();
  v := public.verify_certificate(cert ->> 'id');
  perform t.ok('anyone can verify the certificate id: holder, tier, date and the list of challenges', (v ->> 'valid')::boolean and v ->> 'holder_name' = 'Ann Example' and v ->> 'tier' = 'silver' and jsonb_array_length(v -> 'challenges') = 17 and (v -> 'challenges' -> 0) ? 'title');
  perform t.ok('verification ignores case and surrounding spaces', (public.verify_certificate('  ' || lower(cert ->> 'id') || ' ') ->> 'valid')::boolean);
  perform t.ok('the verification result never reveals the account id or e-mail', v::text not like '%a1000000-0000%' and v::text not like '%ann@example.test%' and v::text not like '%user_id%');
  perform t.ok('an invented id is simply invalid', not (public.verify_certificate('NX-2026-000000000000') ->> 'valid')::boolean and not (public.verify_certificate('garbage') ->> 'valid')::boolean and not (public.verify_certificate(null) ->> 'valid')::boolean and not (public.verify_certificate('%') ->> 'valid')::boolean);
  perform t.admin();
  perform t.svc(); perform t.solve(a, (select id from public.challenges order by position desc limit 1)); perform t.admin();
  perform t.become(a); perform t.ok('after the last challenge Ann can get GOLD', public.issue_certificate('gold', 'Ann Example') ->> 'tier' = 'gold'); perform t.admin();
  perform t.become(c); perform t.ok('Cy has 6 solves: bronze is available', public.issue_certificate('bronze', 'Cy C') ->> 'tier' = 'bronze'); perform t.raises('...silver is not', $q$select public.issue_certificate('silver', 'Cy C')$q$, 'not eligible'); perform t.admin();
end $$;

-- ============================== rate limit ==============================
do $$ declare e constant uuid := 'a5000000-0000-0000-0000-000000000005'; ok_count int := 0; i int; begin
  perform t.svc();
  for i in 1..12 loop if public.check_submission_rate(e) then ok_count := ok_count + 1; end if; end loop;
  perform t.ok('12 attempts per minute are allowed', ok_count = 12);
  perform t.ok('the 13th is refused', not public.check_submission_rate(e));
  perform t.ok('other users are not affected', public.check_submission_rate('a4000000-0000-0000-0000-000000000004'));
  perform t.admin(); update public.submission_log set at = now() - interval '2 minutes' where user_id = e; perform t.svc();
  perform t.ok('after the window passes the user may submit again', public.check_submission_rate(e));
  perform t.admin();
end $$;

-- ============================== privacy: export and deletion ==============================
do $$ declare a constant uuid := 'a1000000-0000-0000-0000-000000000001'; c constant uuid := 'a3000000-0000-0000-0000-000000000003'; x jsonb; cid text; begin
  perform t.become(c); x := public.export_my_data();
  perform t.ok('"download my data" now includes challenge submissions and certificates', jsonb_array_length(x -> 'challenge_submissions') = 6 and jsonb_array_length(x -> 'certificates') = 1 and x #>> '{profile,leaderboard_public}' = 'true');
  perform t.ok('...and still only the caller''s own', not exists (select 1 from jsonb_array_elements(x -> 'challenge_submissions') s where s ->> 'user_id' <> c::text));
  perform t.admin(); select id into cid from public.certificates where user_id = c; perform t.become(c);
  perform public.delete_my_account(); perform t.admin();
  perform t.ok('deleting the account removes submissions, certificates and the log', not exists (select 1 from public.challenge_submissions where user_id = c) and not exists (select 1 from public.certificates where user_id = c) and not exists (select 1 from public.submission_log where user_id = c));
  perform t.anon();
  perform t.ok('...the certificate id no longer verifies and the person leaves the leaderboard', not (public.verify_certificate(cid) ->> 'valid')::boolean and not exists (select 1 from public.get_leaderboard() where display_name = 'Cy'));
  perform t.admin();
  perform t.ok('other people''s certificates are untouched', exists (select 1 from public.certificates where user_id = a));
end $$;
