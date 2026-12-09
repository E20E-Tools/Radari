#!/bin/sh
# Exercise backup and restore against a disposable PostgreSQL container.
set -eu
export BACKUP_DATABASE_URL=postgresql://postgres@localhost/radar
export POSTGRES_HOST_AUTH_METHOD=trust POSTGRES_DB=radar
docker-entrypoint.sh postgres >/tmp/postgres.log 2>&1 &
for attempt in $(seq 1 60); do
  if psql "$BACKUP_DATABASE_URL" -c 'select 1' >/dev/null 2>&1; then break; fi
  sleep 1
done
psql "$BACKUP_DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
create schema auth;
create schema selfhost;
create table selfhost.tasks(id int);
create table selfhost.backups(file text primary key, bytes bigint, sha256 text, kind text, status text, restore_test text, restore_tested_at timestamptz);
create table selfhost.migrations(id int);
create table auth.users(id int);
create table public.radar_items(id int primary key);
insert into public.radar_items values (42);
SQL
mkdir -p /data/storage
echo 'original attachment' >/data/storage/example
archive=$(sh /opt/backup.sh once pre-update)
psql "$BACKUP_DATABASE_URL" -v ON_ERROR_STOP=1 -c 'update radar_items set id=99'
echo changed >/data/storage/example
sh /opt/backup.sh once restore "$archive"
test "$(psql "$BACKUP_DATABASE_URL" -Atc 'select id from radar_items')" = 42
test "$(cat /data/storage/example)" = 'original attachment'
echo 'Database and attachment restored.'
