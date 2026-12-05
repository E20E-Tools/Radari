#!/bin/sh
# Tech Radar self-hosted: the compose "backup" service (runs in the postgres image).
#
#   - a daily backup at BACKUP_HOUR (UTC), kept for BACKUP_KEEP_DAYS days
#   - a weekly restore test (Sunday) of the newest backup into a scratch database
#   - the tasks the admin panel queues in selfhost.tasks:
#       backup, restore-test, restore, delete, import (an uploaded backup file)
#
# A backup is one .tar file: database.dump (pg_dump custom format) + storage.tar.gz (uploaded
# files). The app never touches the backups folder or the container engine: it only queues tasks.
#
#   backup.sh            run the service loop
#   backup.sh once KIND  run one task now (backup | restore-test | restore FILE | ...), for scripts
#   backup.sh scheduled  the daily backup with retention and the Sunday restore test, or a manual
#                        backup when today's exists (Kubernetes)
set -eu

DB_URL="${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL (the database owner connection) is required}"
BACKUPS="${BACKUP_DIR:-/backups}"
INCOMING="${BACKUP_INCOMING:-/backup-incoming}"
STORAGE="${STORAGE_DIR:-/data/storage}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
HOUR="${BACKUP_HOUR:-2}"
# Per process: the service loop and a "once" run never share a work folder.
WORK="${BACKUP_WORK:-/tmp/radar-backup}/$$"

log() { echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*" >&2; }
# Options before the connection string (some psql builds stop reading options at the first argument).
q() {
  _out=$(psql -X -v ON_ERROR_STOP=1 -qtA "$@" -d "$DB_URL" </dev/null) || return 1
  [ -z "$_out" ] || printf '%s\n' "$_out" | tr -d '\r'
}
# Quote a value for SQL (single quotes doubled).
lit() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/''/g")"; }

export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
mkdir -p "$BACKUPS" "$WORK" "$INCOMING"
# The app (user 1000, group 0) writes uploads to the incoming folder and owns the stored files.
chown 1000:0 "$INCOMING" 2>/dev/null && chmod 2770 "$INCOMING" 2>/dev/null || true

wait_db() {
  i=0
  until q -c "select 1" >/dev/null 2>&1; do
    i=$((i + 1))
    [ "$i" -gt 120 ] && { log "database not reachable"; exit 1; }
    sleep 2
  done
  # The app creates the operations tables on its first start.
  until [ "$(q -c "select to_regclass('selfhost.tasks') is not null" 2>/dev/null)" = "t" ]; do sleep 5; done
}

# make_backup KIND -> prints the file name; nothing is recorded unless every step worked.
make_backup() {
  kind="$1"
  stamp=$(date -u +%Y%m%d-%H%M%S)
  name="radar-$stamp-$kind.tar"
  dir="$WORK/make"
  rm -rf "$dir" && mkdir -p "$dir" || return 1
  pg_dump -Fc -Z 6 --no-owner -f "$dir/database.dump" -d "$DB_URL" || { log "pg_dump failed"; rm -rf "$dir"; return 1; }
  if [ -d "$STORAGE" ]; then
    tar -czf "$dir/storage.tar.gz" -C "$STORAGE" . || { log "packing the uploaded files failed"; rm -rf "$dir"; return 1; }
  else
    tar -czf "$dir/storage.tar.gz" -T /dev/null || { rm -rf "$dir"; return 1; }
  fi
  tar -cf "$BACKUPS/.$name.part" -C "$dir" database.dump storage.tar.gz || { log "writing $name failed"; rm -rf "$dir" "$BACKUPS/.$name.part"; return 1; }
  rm -rf "$dir"
  mv "$BACKUPS/.$name.part" "$BACKUPS/$name" || return 1
  bytes=$(wc -c <"$BACKUPS/$name" | tr -d ' ')
  sum=$(sha256sum "$BACKUPS/$name" | cut -d' ' -f1)
  q -c "insert into selfhost.backups(file, bytes, sha256, kind) values ($(lit "$name"), $bytes, '$sum', $(lit "$kind"))
        on conflict (file) do update set bytes = excluded.bytes, sha256 = excluded.sha256, status = 'ok'" >/dev/null || return 1
  log "backup $name ($bytes bytes)"
  echo "$name"
}

# unpack FILE DIR: checks the archive and extracts it
unpack() {
  file="$1"
  dir="$2"
  [ -f "$file" ] || { echo "backup file not found"; return 1; }
  rm -rf "$dir" && mkdir -p "$dir" || return 1
  members=$(tar -tf "$file" 2>/dev/null | sort | tr '\n' ' ')
  [ "$members" = "database.dump storage.tar.gz " ] || { echo "not a Tech Radar backup (contents: $members)"; return 1; }
  tar -xf "$file" -C "$dir" || { echo "the backup file cannot be read"; return 1; }
  pg_restore -l "$dir/database.dump" >/dev/null || { echo "the database part is damaged"; return 1; }
  gzip -t "$dir/storage.tar.gz" || { echo "the file-storage part is damaged"; return 1; }
}

# restore_test FILE: restores into a scratch database and checks the main tables
restore_test() {
  file="$BACKUPS/$1"
  dir="$WORK/test"
  unpack "$file" "$dir" || return 1
  # Unique per run: in a container the process number is often the same every time.
  scratch="radar_restore_test_$(od -An -N4 -tx4 /dev/urandom | tr -dc '0-9a-f')"
  admin_url=$(echo "$DB_URL" | sed -E 's#/[^/?]+(\?|$)#/postgres\1#')
  test_url=$(echo "$DB_URL" | sed -E "s#/[^/?]+(\\?|\$)#/$scratch\\1#")
  psql -X -qtA -c "drop database if exists $scratch with (force)" -d "$admin_url" >/dev/null || return 1
  psql -X -qtA -c "create database $scratch" -d "$admin_url" >/dev/null || { echo "cannot create the test database"; return 1; }
  ok=0
  if pg_restore --no-owner --exit-on-error -d "$test_url" "$dir/database.dump" 2>"$WORK/test.err"; then
    items=$(psql -X -qtA -c "select count(*) from public.radar_items" -d "$test_url" 2>/dev/null | tr -d '\r' || echo "")
    users=$(psql -X -qtA -c "select count(*) from auth.users" -d "$test_url" 2>/dev/null | tr -d '\r' || echo "")
    [ -n "$items" ] && [ -n "$users" ] && ok=1
  fi
  psql -X -qtA -c "drop database if exists $scratch with (force)" -d "$admin_url" >/dev/null
  rm -rf "$dir"
  result=failed
  [ "$ok" = 1 ] && result=passed
  q -c "update selfhost.backups set restore_test = '$result', restore_tested_at = now() where file = $(lit "$1")" >/dev/null
  if [ "$ok" = 1 ]; then echo "restore test passed ($items radar items, $users users)"; else echo "restore test failed: $(tail -n 3 "$WORK/test.err" 2>/dev/null | tr '\n' ' ')"; return 1; fi
}

# restore FILE: replaces the database and the uploaded files with the backup's.
# Kept from the running installation: the backup list, the task queue, server settings
# (address, mail, off-server copies) and the alert/rate-limit state.
restore() {
  src="$1"
  restore_test "$src" >/dev/null || { echo "the backup did not pass a restore test; nothing was changed"; return 1; }
  pre=$(make_backup pre-restore) && [ -n "$pre" ] || { echo "the safety backup failed; nothing was changed"; return 1; }
  dir="$WORK/restore"
  unpack "$BACKUPS/$src" "$dir" || return 1
  pg_restore -l "$dir/database.dump" >"$dir/all.list" || return 1
  # Leave the self-host operations schema alone except its migration record, and the realtime
  # publication (the app re-adds its tables on start).
  grep -v -E '^[0-9]+; [0-9]+ [0-9]+ (SCHEMA - public|PUBLICATION|PUBLICATION TABLE) ' "$dir/all.list" |
    grep -v -E ' selfhost ' >"$dir/keep.list"
  grep -E '^[0-9]+; [0-9]+ [0-9]+ TABLE DATA selfhost migrations ' "$dir/all.list" >>"$dir/keep.list" || true
  schemas=$(grep -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - ' "$dir/all.list" | awk '{print $6}' | grep -v -x -E 'selfhost|public' | sort -u | tr '\n' ' ')
  # Close the app's connections (it restarts once the task is done), then clear the schemas.
  drop="set lock_timeout = '30s'; select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid();"
  drop="$drop drop schema if exists public cascade; create schema public;"
  for s in $schemas; do drop="$drop drop schema if exists \"$s\" cascade;"; done
  q -c "$drop truncate selfhost.migrations;" >/dev/null || { echo "could not clear the database; nothing was changed"; return 1; }
  if ! pg_restore --no-owner --exit-on-error -L "$dir/keep.list" -d "$DB_URL" "$dir/database.dump" 2>"$WORK/restore.err"; then
    echo "database restore failed ($(tail -n 2 "$WORK/restore.err" | tr '\n' ' ')); restore $pre to go back"
    return 1
  fi
  mkdir -p "$STORAGE"
  find "$STORAGE" -mindepth 1 -delete
  tar -xzf "$dir/storage.tar.gz" -C "$STORAGE" || { echo "the database was restored but the uploaded files were not; restore $pre to go back"; return 1; }
  chown -R 1000:0 "$STORAGE" 2>/dev/null || true
  rm -rf "$dir"
  echo "restored $src (the state before it is in $pre); the app restarts and updates the database"
}

import_upload() {
  name=$(basename "$1")
  case "$name" in uploaded-*.tar) ;; *) echo "bad upload name"; return 1 ;; esac
  [ -f "$INCOMING/$name" ] || { echo "upload not found"; return 1; }
  if ! msg=$(unpack "$INCOMING/$name" "$WORK/import"); then
    rm -f "$INCOMING/$name"; rm -rf "$WORK/import"; echo "$msg"; return 1
  fi
  rm -rf "$WORK/import"
  stamp=$(date -u +%Y%m%d-%H%M%S)
  final="radar-$stamp-uploaded.tar"
  mv "$INCOMING/$name" "$BACKUPS/$final"
  bytes=$(wc -c <"$BACKUPS/$final" | tr -d ' ')
  sum=$(sha256sum "$BACKUPS/$final" | cut -d' ' -f1)
  q -c "insert into selfhost.backups(file, bytes, sha256, kind) values ($(lit "$final"), $bytes, '$sum', 'uploaded')" >/dev/null
  echo "added $final"
}

delete_backup() {
  name=$(basename "$1")
  rm -f "$BACKUPS/$name"
  q -c "update selfhost.backups set status = 'deleted' where file = $(lit "$name")" >/dev/null
  echo "deleted $name"
}

run_task() {
  kind="$1"
  arg="${2:-}"
  case "$kind" in
    backup) make_backup manual ;;
    pre-update) make_backup pre-update ;;
    restore-test) restore_test "$(basename "$arg")" ;;
    restore) restore "$(basename "$arg")" ;;
    import) import_upload "$arg" ;;
    delete) delete_backup "$arg" ;;
    *) echo "unknown task $kind"; return 1 ;;
  esac
}

next_task() {
  q -F '|' -c "update selfhost.tasks set status = 'running', started_at = now()
     where id = (select id from selfhost.tasks
                  where status = 'queued' and kind in ('backup','restore-test','restore','import','delete')
                  order by id limit 1 for update skip locked)
     returning id, kind, coalesce(arg, '')"
}

finish_task() {
  q -c "update selfhost.tasks set status = $(lit "$2"), detail = $(lit "$3"), finished_at = now() where id = $1" >/dev/null
}

daily() {
  now_hour=$(date -u +%H | sed 's/^0//')
  [ "${now_hour:-0}" -ge "$HOUR" ] || return 0
  done_today=$(q -c "select count(*) from selfhost.backups where kind = 'daily' and status = 'ok' and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'")
  [ "$done_today" = 0 ] || return 0
  # At most three attempts a day; each failure is listed (and alerts the administrators).
  failed_today=$(q -c "select count(*) from selfhost.backups where kind = 'daily' and status = 'failed' and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'")
  [ "${failed_today:-0}" -lt 3 ] || return 0
  if [ "${failed_today:-0}" -gt 0 ]; then
    last_fail=$(q -c "select extract(epoch from now() - max(created_at))::int from selfhost.backups where kind = 'daily' and status = 'failed'")
    [ "${last_fail:-0}" -ge 1800 ] || return 0
  fi
  if name=$(make_backup daily); then
    # Retention: daily backups only; manual, pre-update, pre-restore and uploaded copies stay until deleted.
    q -c "select file from selfhost.backups where kind = 'daily' and status = 'ok' and created_at < now() - interval '$KEEP_DAYS days'" |
      while read -r old; do [ -n "$old" ] && delete_backup "$old" >/dev/null && log "removed old backup $old"; done
    if [ "$(date -u +%u)" = 7 ]; then log "$(restore_test "$name" || true)"; fi
  else
    q -c "insert into selfhost.backups(file, kind, status, detail) values ('failed-' || to_char(now(),'YYYYMMDD-HH24MISS'), 'daily', 'failed', 'pg_dump or tar failed')" >/dev/null || true
    log "daily backup failed"
  fi
}

if [ "${1:-}" = "scheduled" ]; then
  # Kubernetes CronJob: today's daily backup, retention and the Sunday restore test. Run again the
  # same day (kubectl create job --from=cronjob/...), it takes a manual backup instead.
  wait_db
  today="select count(*) from selfhost.backups where kind = 'daily' and status = 'ok' and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'"
  if [ "$(q -c "$today")" != 0 ]; then
    make_backup manual >/dev/null
    exit $?
  fi
  HOUR=0
  daily
  [ "$(q -c "$today")" != 0 ]
  exit $?
fi

if [ "${1:-}" = "once" ]; then
  shift
  wait_db
  run_task "$@"
  exit $?
fi

wait_db
log "backups in $BACKUPS, daily at ${HOUR}:00 UTC, kept $KEEP_DAYS days"
# Tasks left running by a stopped service are marked failed.
q -c "update selfhost.tasks set status = 'failed', detail = 'interrupted', finished_at = now() where status = 'running' and kind in ('backup','restore-test','restore','import','delete')" >/dev/null
while true; do
  while row=$(next_task) && [ -n "$row" ]; do
    id=${row%%|*}
    rest=${row#*|}
    kind=${rest%%|*}
    arg=${rest#*|}
    log "task $id: $kind $arg"
    if out=$(run_task "$kind" "$arg" 2>&1); then
      finish_task "$id" "done" "$(echo "$out" | tail -n 1)"
    else
      finish_task "$id" failed "$(echo "$out" | tail -n 1)"
    fi
    log "task $id: $(echo "$out" | tail -n 1)"
  done
  daily || log "daily backup check failed"
  sleep "${BACKUP_POLL_SECONDS:-10}"
done
