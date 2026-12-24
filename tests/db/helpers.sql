-- shared helpers for the database tests (schema t)
-- Row-level-security and data-integrity tests for backend/supabase/migrations/0001_phase1_accounts_cloud.sql
-- Runs against REAL Postgres roles (anon / authenticated) with the same GUC-based auth.uid() Supabase uses.
create schema if not exists t; grant usage on schema t to public;
create or replace function t.ok(name text, cond boolean, detail text default '') returns void language plpgsql as $$
begin if coalesce(cond, false) then raise notice 'PASS: %', name; else raise notice 'FAIL: % [%]', name, detail; end if; end $$;
create or replace function t.become(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create or replace function t.anon() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{"role":"anon"}', true); execute 'set local role anon'; end $$;
create or replace function t.admin() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create or replace function t.raises(name text, stmt text, want text default null) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    if want is null or sqlerrm ilike '%' || want || '%' or sqlstate = want then raise notice 'PASS: %', name; else raise notice 'FAIL: % [raised "%" (%), expected "%"]', name, sqlerrm, sqlstate, want; end if; return;
  end;
  raise notice 'FAIL: % [no error raised]', name;
end $$;
create or replace function t.n(stmt text) returns bigint language plpgsql as $$ declare c bigint; begin execute 'select count(*) from (' || stmt || ') x' into c; return c; end $$;
create or replace function t.upd(stmt text) returns bigint language plpgsql as $$ declare c bigint; begin execute stmt; get diagnostics c = row_count; return c; end $$;
create or replace function t.circuit(n int default 0, labelsize int default 0) returns jsonb language sql as $$
  select jsonb_build_object('gates', coalesce((select jsonb_agg(jsonb_build_object('id', i, 'type', 'AND', 'x', 0, 'y', 0, 'label', repeat('x', labelsize))) from generate_series(1, n) i), '[]'::jsonb), 'connections', '[]'::jsonb) $$;

