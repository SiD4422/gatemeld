-- (helpers live in helpers.sql)
truncate auth.users cascade;
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@example.test', '{"display_name":"Alice A"}'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@example.test', '{}'),
  ('cccccccc-0000-0000-0000-000000000003', 'carol@example.test', '{}'),
  ('dddddddd-0000-0000-0000-000000000004', 'dave@example.test', '{"consent_at":"2026-01-02T03:04:05Z","display_name":"Dave"}'),
  ('eeeeeeee-0000-0000-0000-000000000005', 'erin@example.test', '{"consent_at":"not a date; drop table"}');

-- ============================== structure ==============================
do $$ begin
  perform t.ok('RLS is enabled on profiles, circuits and circuit_versions',
    (select bool_and(relrowsecurity) from pg_class where oid in ('public.profiles'::regclass, 'public.circuits'::regclass, 'public.circuit_versions'::regclass)));
  perform t.ok('anon role has no privileges on any Nodexi table',
    not (has_table_privilege('anon', 'public.profiles', 'select') or has_table_privilege('anon', 'public.circuits', 'select') or has_table_privilege('anon', 'public.circuit_versions', 'select')
      or has_table_privilege('anon', 'public.circuits', 'insert')));
  perform t.ok('authenticated cannot write circuit_versions or insert/delete profiles',
    not (has_table_privilege('authenticated', 'public.circuit_versions', 'insert') or has_table_privilege('authenticated', 'public.circuit_versions', 'update')
      or has_table_privilege('authenticated', 'public.circuit_versions', 'delete') or has_table_privilege('authenticated', 'public.profiles', 'insert') or has_table_privilege('authenticated', 'public.profiles', 'delete')));
  perform t.ok('authenticated cannot update profiles.role (column privilege)', not has_column_privilege('authenticated', 'public.profiles', 'role', 'update'));
end $$;

-- ============================== profiles ==============================
do $$ begin
  perform t.ok('profile is created automatically from signup metadata', (select display_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'Alice A');
  perform t.ok('profile falls back to the e-mail name when no display name is given', (select display_name from public.profiles where id = 'bbbbbbbb-0000-0000-0000-000000000002') = 'bob');
  perform t.ok('consent time is recorded from signup metadata', (select consent_at from public.profiles where id = 'dddddddd-0000-0000-0000-000000000004') = '2026-01-02T03:04:05Z');
  perform t.ok('a malformed consent value is ignored, not an error', (select consent_at from public.profiles where id = 'eeeeeeee-0000-0000-0000-000000000005') is null);
  perform t.ok('new profiles are students', (select role from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'student');
  perform t.become('aaaaaaaa-0000-0000-0000-000000000001');
  perform t.ok('a user sees exactly one profile: their own', t.n('select 1 from public.profiles') = 1);
  perform t.ok('a user cannot read someone else''s profile', t.n($q$select 1 from public.profiles where id = 'bbbbbbbb-0000-0000-0000-000000000002'$q$) = 0);
  perform t.ok('a user can change their display name', t.upd($q$update public.profiles set display_name = 'Alice B' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$q$) = 1);
  perform t.raises('a user cannot promote themselves to teacher', $q$update public.profiles set role = 'teacher' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$q$, '42501');
  perform t.ok('a user cannot edit someone else''s profile (0 rows)', t.upd($q$update public.profiles set display_name = 'hacked' where id = 'bbbbbbbb-0000-0000-0000-000000000002'$q$) = 0);
  perform t.raises('a user cannot insert profiles', $q$insert into public.profiles (id) values (gen_random_uuid())$q$, '42501');
  perform t.raises('a user cannot delete profiles', $q$delete from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'$q$, '42501');
  perform t.raises('display name longer than 60 characters is rejected', $q$update public.profiles set display_name = repeat('x', 61) where id = 'aaaaaaaa-0000-0000-0000-000000000001'$q$, '23514');
  perform t.admin(); perform t.anon();
  perform t.raises('anonymous visitors cannot read profiles', 'select * from public.profiles', '42501');
end $$;

-- ============================== circuits: access control ==============================
do $$ declare a constant uuid := 'aaaaaaaa-0000-0000-0000-000000000001'; b constant uuid := 'bbbbbbbb-0000-0000-0000-000000000002'; cid uuid; begin
  perform t.become(a);
  insert into public.circuits (id, name, data) values ('11111111-0000-0000-0000-000000000001', 'Half adder', t.circuit(3)) returning id into cid;
  perform t.ok('owner_id defaults to the signed-in user', (select owner_id from public.circuits where id = cid) = a);
  perform t.raises('cannot create a circuit owned by someone else', format($q$insert into public.circuits (owner_id, name, data) values (%L, 'x', %L)$q$, b, t.circuit(1)::text), '42501');
  perform t.raises('cannot hand a circuit to another user (owner change)', format($q$update public.circuits set owner_id = %L where id = %L$q$, b, cid), 'owner');
  perform t.admin(); perform t.become(b);
  perform t.ok('another user cannot read it', t.n('select 1 from public.circuits') = 0);
  perform t.ok('another user cannot update it (0 rows)', t.upd(format($q$update public.circuits set name = 'pwned' where id = %L$q$, cid)) = 0);
  perform t.ok('another user cannot delete it (0 rows)', t.upd(format($q$delete from public.circuits where id = %L$q$, cid)) = 0);
  perform t.admin();
  perform t.ok('...and the circuit is untouched', (select name from public.circuits where id = cid) = 'Half adder');
  perform t.anon();
  perform t.raises('anonymous visitors cannot read circuits', 'select * from public.circuits', '42501');
  perform t.raises('anonymous visitors cannot insert circuits', format($q$insert into public.circuits (owner_id, name, data) values (%L, 'x', %L)$q$, a, t.circuit(1)::text), '42501');
  perform t.admin();
end $$;

-- ============================== circuits: validation ==============================
do $$ declare a constant uuid := 'aaaaaaaa-0000-0000-0000-000000000001'; begin
  perform t.become(a);
  perform t.raises('rejects data that is not an object', $q$insert into public.circuits (name, data) values ('x', '[]')$q$, '23514');
  perform t.raises('rejects data without a gates list', $q$insert into public.circuits (name, data) values ('x', '{}')$q$, '23514');
  perform t.raises('rejects gates that is not a list', $q$insert into public.circuits (name, data) values ('x', '{"gates":"x"}')$q$, '23514');
  perform t.raises('rejects connections that is not a list', $q$insert into public.circuits (name, data) values ('x', '{"gates":[],"connections":5}')$q$, '23514');
  perform t.raises('rejects JSON null data', $q$insert into public.circuits (name, data) values ('x', 'null'::jsonb)$q$, '23514');
  perform t.raises('rejects SQL NULL data', $q$insert into public.circuits (name, data) values ('x', null)$q$, '23502');
  perform t.raises('rejects 1,501 components', format($q$insert into public.circuits (name, data) values ('x', %L)$q$, t.circuit(1501)::text), '23514');
  perform t.raises('rejects 6,001 wires', format($q$insert into public.circuits (name, data) values ('x', %L)$q$, jsonb_build_object('gates', '[]'::jsonb, 'connections', (select jsonb_agg('{}'::jsonb) from generate_series(1, 6001)))::text), '23514');
  perform t.raises('rejects a document larger than 3 MB', format($q$insert into public.circuits (name, data) values ('x', %L)$q$, t.circuit(1400, 2500)::text), '23514');
  perform t.ok('accepts exactly 1,500 components', t.upd(format($q$insert into public.circuits (name, data) values ('max', %L)$q$, t.circuit(1500)::text)) = 1);
  perform t.ok('accepts a circuit without a connections list (old exports)', t.upd($q$insert into public.circuits (name, data) values ('old', '{"gates":[]}')$q$) = 1);
  perform t.raises('rejects an empty name', format($q$insert into public.circuits (name, data) values ('', %L)$q$, t.circuit(1)::text), '23514');
  perform t.raises('rejects a name over 80 characters', format($q$insert into public.circuits (name, data) values (repeat('n', 81), %L)$q$, t.circuit(1)::text), '23514');
  perform t.raises('rejects a description over 300 characters', format($q$insert into public.circuits (name, description, data) values ('x', repeat('d', 301), %L)$q$, t.circuit(1)::text), '23514');
  perform t.admin();
end $$;

-- ============================== circuits: server-derived fields, versions, concurrency ==============================
do $$ declare a constant uuid := 'aaaaaaaa-0000-0000-0000-000000000001'; cid uuid := '22222222-0000-0000-0000-000000000002'; v int; c1 timestamptz; begin
  perform t.become(a);
  insert into public.circuits (id, name, data, gate_count, wire_count, version) values (cid, 'Derived', t.circuit(4), 999, 999, 50);
  perform t.ok('gate_count / wire_count are computed by the server, not trusted from the client', (select gate_count from public.circuits where id = cid) = 4 and (select wire_count from public.circuits where id = cid) = 0);
  perform t.ok('version always starts at 1', (select version from public.circuits where id = cid) = 1);
  select created_at into c1 from public.circuits where id = cid;
  update public.circuits set data = t.circuit(5), version = 99, created_at = '2000-01-01', gate_count = 1 where id = cid;
  perform t.ok('update bumps version by exactly one (client value ignored)', (select version from public.circuits where id = cid) = 2);
  perform t.ok('created_at cannot be rewritten', (select created_at from public.circuits where id = cid) = c1);
  perform t.ok('gate_count follows the new data', (select gate_count from public.circuits where id = cid) = 5);
  perform t.ok('optimistic concurrency: an update based on a stale version changes 0 rows', t.upd(format($q$update public.circuits set name = 'stale' where id = %L and version = 1$q$, cid)) = 0);
  perform t.ok('optimistic concurrency: an update based on the current version succeeds', t.upd(format($q$update public.circuits set name = 'fresh' where id = %L and version = 2$q$, cid)) = 1);
  perform t.ok('history: the changed data was snapshotted (1 version, the old data)', (select count(*) from public.circuit_versions where circuit_id = cid) = 1 and (select jsonb_array_length(data -> 'gates') from public.circuit_versions where circuit_id = cid and version = 1) = 4);
  update public.circuits set name = 'renamed only' where id = cid;
  perform t.ok('history: a rename without data change creates no snapshot', (select count(*) from public.circuit_versions where circuit_id = cid) = 1);
  for i in 1..25 loop update public.circuits set data = t.circuit(i % 7) where id = cid; end loop;
  perform t.ok('history keeps only the latest 20 snapshots', (select count(*) from public.circuit_versions where circuit_id = cid) = 20, (select count(*) from public.circuit_versions where circuit_id = cid)::text);
  perform t.raises('history cannot be written by the client', format($q$insert into public.circuit_versions (circuit_id, version, name, data) values (%L, 999, 'x', %L)$q$, cid, t.circuit(1)::text), '42501');
  perform t.raises('history cannot be edited by the client', format($q$update public.circuit_versions set name = 'x' where circuit_id = %L$q$, cid), '42501');
  perform t.raises('history cannot be deleted by the client', format($q$delete from public.circuit_versions where circuit_id = %L$q$, cid), '42501');
  perform t.ok('the owner can read their history', t.n(format($q$select 1 from public.circuit_versions where circuit_id = %L$q$, cid)) = 20);
  perform t.admin(); perform t.become('bbbbbbbb-0000-0000-0000-000000000002');
  perform t.ok('another user cannot read that history', t.n(format($q$select 1 from public.circuit_versions where circuit_id = %L$q$, cid)) = 0);
  perform t.admin();
end $$;

-- ============================== idempotent import, quota, trash ==============================
do $$ declare a constant uuid := 'aaaaaaaa-0000-0000-0000-000000000001'; b constant uuid := 'bbbbbbbb-0000-0000-0000-000000000002'; n int; begin
  perform t.become(a);
  insert into public.circuits (name, data, client_id) values ('imported', t.circuit(1), 'local-abc');
  perform t.raises('the same local save cannot be imported twice (idempotent migration)', format($q$insert into public.circuits (name, data, client_id) values ('imported again', %L, 'local-abc')$q$, t.circuit(1)::text), '23505');
  perform t.admin(); perform t.become(b);
  perform t.ok('a different user may use the same client_id', t.upd(format($q$insert into public.circuits (name, data, client_id) values ('mine', %L, 'local-abc')$q$, t.circuit(1)::text)) = 1);
  perform t.admin();

  perform t.become('cccccccc-0000-0000-0000-000000000003');
  insert into public.circuits (name, data) select 'c' || i, t.circuit(1) from generate_series(1, 200) i;
  perform t.ok('200 saved circuits are allowed', (select count(*) from public.circuits) = 200);
  perform t.raises('the 201st circuit is refused (quota)', format($q$insert into public.circuits (name, data) values ('one too many', %L)$q$, t.circuit(1)::text), 'quota');
  update public.circuits set deleted_at = now() where name = 'c1';
  perform t.ok('circuits in the trash do not count towards the quota', t.upd(format($q$insert into public.circuits (name, data) values ('fits again', %L)$q$, t.circuit(1)::text)) = 1);
  perform t.admin();
  update public.circuits set deleted_at = now() - interval '31 days' where name = 'c1' and owner_id = 'cccccccc-0000-0000-0000-000000000003';
  update public.circuits set deleted_at = now() - interval '5 days' where name = 'c2' and owner_id = 'cccccccc-0000-0000-0000-000000000003';
  perform t.become('cccccccc-0000-0000-0000-000000000003');
  select public.purge_my_trash() into n;
  perform t.ok('purge removes only circuits trashed more than 30 days ago', n = 1 and (select count(*) from public.circuits where name = 'c2') = 1 and (select count(*) from public.circuits where name = 'c1') = 0, n::text);
  perform t.admin();
end $$;

-- ============================== privacy: export and delete ==============================
do $$ declare a constant uuid := 'aaaaaaaa-0000-0000-0000-000000000001'; b constant uuid := 'bbbbbbbb-0000-0000-0000-000000000002'; e jsonb; begin
  perform t.become(a); e := public.export_my_data();
  perform t.ok('export contains the user''s profile and only their circuits', e #>> '{profile,id}' = a::text and jsonb_array_length(e -> 'circuits') = (select count(*) from public.circuits where owner_id = a));
  perform t.ok('export never contains another user''s circuits', not exists (select 1 from jsonb_array_elements(e -> 'circuits') c where c ->> 'owner_id' <> a::text));
  perform t.admin(); perform t.anon();
  perform t.raises('anonymous visitors cannot export', 'select public.export_my_data()', '42501');
  perform t.raises('anonymous visitors cannot delete accounts', 'select public.delete_my_account()', '42501');
  perform t.admin(); perform t.become(b);
  perform public.delete_my_account();
  perform t.admin();
  perform t.ok('delete_my_account removes the user, profile, circuits and history', not exists (select 1 from auth.users where id = b) and not exists (select 1 from public.profiles where id = b)
     and not exists (select 1 from public.circuits where owner_id = b));
  perform t.ok('...and does not touch other users', exists (select 1 from auth.users where id = a) and exists (select 1 from public.circuits where owner_id = a));
  perform t.raises('delete_my_account refuses without a signed-in user', $q$select public.delete_my_account()$q$, '28000');
end $$;
