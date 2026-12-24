#!/bin/sh
# One-off data copy into RDS (infra/aws/README.md step 4). Runs INSIDE a temporary Fargate task (postgres:17 image) in the
# default VPC, so the private database is never opened to the internet. Reads two settings from its environment:
#   SOURCE_DATABASE_URL  today's live database (Supabase, session pooler port 5432)
#   TARGET_HOST, TARGET_USER, PGPASSWORD   RDS and its master login (from the RDS-managed secret), or TARGET_ADMIN_URL
#   APP_DB_PASSWORD      password for the app's own login, shaadi_app (also in the shaadishopping/app secret)
# Safe to run again for the rehearsal and at cutover: it refuses to write into a database that already has app tables
# unless RESTORE_OVERWRITE=yes, and it prints row counts on both sides to compare.
set -eu
# In AWS the target comes as parts (host + master user from RDS's own secret, password in PGPASSWORD), so a password with
# any character works; locally a full TARGET_ADMIN_URL can be given instead.
TARGET_ADMIN_URL="${TARGET_ADMIN_URL:-host=$TARGET_HOST port=5432 dbname=shaadishopping user=$TARGET_USER sslmode=require}"
psql "$TARGET_ADMIN_URL" -v ON_ERROR_STOP=1 -tAc "select 1" >/dev/null
existing=$(psql "$TARGET_ADMIN_URL" -tAc "select count(*) from information_schema.tables where table_schema='public'")
if [ "$existing" != "0" ] && [ "${RESTORE_OVERWRITE:-no}" != "yes" ]; then
  echo "REFUSED: the target already has $existing tables. Set RESTORE_OVERWRITE=yes to replace them (rehearsal/cutover)."; exit 1
fi
# The dump re-creates the public schema itself, so the (empty or old) one goes first.
psql "$TARGET_ADMIN_URL" -v ON_ERROR_STOP=1 -c "drop schema if exists public cascade;"
# The app's own login: RDS rotates the master password, so the app never uses it.
psql "$TARGET_ADMIN_URL" -v ON_ERROR_STOP=1 -v pw="$APP_DB_PASSWORD" <<'SQL'
do $$ begin
  if not exists (select from pg_roles where rolname = 'shaadi_app') then create role shaadi_app login; end if;
end $$;
alter role shaadi_app password :'pw';
grant connect on database shaadishopping to shaadi_app;
SQL
echo "dumping the source (public schema only)…"
pg_dump "$SOURCE_DATABASE_URL" --schema=public --no-owner --no-privileges --format=custom --file=/tmp/live.dump
echo "restoring into RDS…"
pg_restore --dbname="$TARGET_ADMIN_URL" --no-owner --no-privileges --exit-on-error /tmp/live.dump
psql "$TARGET_ADMIN_URL" -v ON_ERROR_STOP=1 <<'SQL'
alter schema public owner to shaadi_app;
do $$ declare r record; begin
  for r in select tablename from pg_tables where schemaname = 'public' loop execute format('alter table public.%I owner to shaadi_app', r.tablename); end loop;
  for r in select sequence_name from information_schema.sequences where sequence_schema = 'public' loop execute format('alter sequence public.%I owner to shaadi_app', r.sequence_name); end loop;
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' loop execute format('alter routine %s owner to shaadi_app', r.f); end loop;
  for r in select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = 'public' and t.typtype = 'e' loop execute format('alter type public.%I owner to shaadi_app', r.typname); end loop;
end $$;
SQL
# Exact row counts per table on both sides (read-only on the source).
count_rows() {
  psql "$1" -v ON_ERROR_STOP=1 -tA <<'SQL'
select string_agg(format('select %L as t, count(*) as n from public.%I', tablename, tablename), ' union all ' order by tablename)
from pg_tables where schemaname = 'public' \gexec
SQL
}
count_rows "$SOURCE_DATABASE_URL" > /tmp/source.txt
count_rows "$TARGET_ADMIN_URL" > /tmp/target.txt
if diff /tmp/source.txt /tmp/target.txt >/dev/null; then echo "ROW COUNTS MATCH ($(wc -l < /tmp/target.txt) tables)"; else echo "ROW COUNTS DIFFER:"; diff /tmp/source.txt /tmp/target.txt || true; exit 1; fi
echo "done"
