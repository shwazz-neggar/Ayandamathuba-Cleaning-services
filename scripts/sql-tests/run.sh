#!/usr/bin/env bash
# Applies every migration to a fresh database and runs the SQL assertions.
# Usage: PGHOST=/path PGPORT=5432 PGUSER=postgres bash scripts/sql-tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=wc_sqltest_$$
psql -q -d postgres -c "create database $DB" >/dev/null
trap 'psql -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
run() { psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$1" >/dev/null; }
run scripts/sql-tests/00_supabase_stub.sql
for f in drizzle/migrations/*.sql; do echo "apply $f"; run "$f"; done
for f in scripts/sql-tests/[1-9]*.sql; do echo "test  $f"; psql -v ON_ERROR_STOP=1 -d "$DB" -f "$f"; done
echo "SQL tests passed"
