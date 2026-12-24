#!/bin/bash
# Applies the test auth shim + migration to a scratch database and runs tests/db/rls.test.sql.
# Needs a reachable Postgres 14+ superuser connection:  PGHOST/PGPORT/PGUSER (defaults: 127.0.0.1:54329 as postgres).
set -u
export PGHOST=${PGHOST:-127.0.0.1} PGPORT=${PGPORT:-54329} PGUSER=${PGUSER:-postgres}
DB=${NX_TEST_DB:-nx_test}; HERE="$(cd "$(dirname "$0")" && pwd)"
if ! psql -d postgres -Atc 'select 1' >/dev/null 2>&1; then echo "SKIPPED: no Postgres reachable at $PGHOST:$PGPORT (see docs/SUPABASE_SETUP.md, 'Testing')"; exit 0; fi
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>&1 | grep -v NOTICE
psql -q -v ON_ERROR_STOP=1 -d $DB -f "$HERE/auth_shim.sql" >/dev/null 2>&1 || { echo "FAIL: auth shim did not apply"; exit 1; }
for f in "$HERE"/../../backend/supabase/migrations/*.sql; do   # every migration, in order (paths may contain spaces)
  ERR=$(psql -q -v ON_ERROR_STOP=1 -d $DB -f "$f" 2>&1 >/dev/null) || { echo "FAIL: migration $(basename "$f") did not apply: $(echo "$ERR" | head -2)"; exit 1; }
done
OUT=$(psql -q -v ON_ERROR_STOP=1 -d $DB -f "$HERE/helpers.sql" -f "$HERE/rls.test.sql" -f "$HERE/rls2.test.sql" 2>&1); RC=$?
echo "$OUT" | grep -E "FAIL" ; PASS=$(echo "$OUT" | grep -c "PASS:"); FAIL=$(echo "$OUT" | grep -c "FAIL")
echo "$OUT" | grep -E "^psql:.*ERROR" | head -3
echo "database security tests: $PASS passed, $FAIL failed"; [ $RC -eq 0 ] && [ $FAIL -eq 0 ] && [ $PASS -gt 100 ] || exit 1
