#!/bin/sh
# Tech Radar self-hosted: upgrade the Docker Compose PostgreSQL to a new MAJOR version (e.g. 17 ->
# 18) by backup and restore. The old data volume is copied first, so you can always go back.
#
#   selfhost/scripts/pg-major-upgrade.sh 18          asks for confirmation
#   selfhost/scripts/pg-major-upgrade.sh 18 --yes    no questions
#
# Steps: backup and roles -> stop -> copy the old volume -> new PostgreSQL on an empty volume ->
# roles and the whole database from the backup (panel settings and backup history included) ->
# start everything. Uploaded files stay in their own volume. The rollback is printed at the end.
set -eu
cd "$(dirname "$0")/../.."
# Git Bash on Windows would rewrite the container path /opt/backup.sh into a Windows path.
export MSYS2_ARG_CONV_EXCL="/opt/"

NEW=${1:-}
case "$NEW" in '' | *[!0-9]*) echo "usage: selfhost/scripts/pg-major-upgrade.sh <new-major> [--yes]   e.g. 18"; exit 2 ;; esac
YES=${2:-}
log() { printf '[pg-upgrade] %s\n' "$*"; }
# Several sites on one server keep their settings in instances/<name>/.env.
[ -d instances/.gateway ] && [ ! -f .env ] && { echo "this server runs several sites: upgrade each site's PostgreSQL by hand (docs/en/updating.md)"; exit 1; }
[ -f .env ] || { echo ".env not found: run this from the Tech Radar folder after ./setup.sh"; exit 1; }
# The Compose project: tech-radar, or this site's own name when it is one of several sites on the
# server (COMPOSE_PROJECT_NAME in .env, written by selfhost/scripts/instances.sh).
PROJECT=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env | tail -n 1 | tr -d "'\"")
PROJECT=${PROJECT:-tech-radar}
VOLUME="${PROJECT}_db"
NEW_IMAGE="postgres:${NEW}-alpine"
OLD_IMAGE=$(sed -n 's/^POSTGRES_IMAGE=//p' .env | tail -n 1 | tr -d "'\"")
OLD_IMAGE=${OLD_IMAGE:-postgres:17-alpine}
OLD=$(echo "$OLD_IMAGE" | sed -E 's/^postgres:([0-9]+).*/\1/')
case "$OLD" in '' | *[!0-9]*) echo "cannot read the current major version from POSTGRES_IMAGE=$OLD_IMAGE"; exit 1 ;; esac
if [ "$NEW" -le "$OLD" ]; then echo "PostgreSQL $OLD is already $NEW or newer"; exit 1; fi
SAVED="${VOLUME}-pg${OLD}"
if docker volume inspect "$SAVED" >/dev/null 2>&1; then
  echo "a saved volume $SAVED already exists (from an earlier attempt): remove or rename it first"
  exit 1
fi
docker volume inspect "$VOLUME" >/dev/null 2>&1 || { echo "volume $VOLUME not found"; exit 1; }

log "PostgreSQL $OLD ($OLD_IMAGE) -> $NEW ($NEW_IMAGE)"
log "The site is offline for a few minutes. The old data is kept in volume $SAVED."
if [ "$YES" != "--yes" ]; then
  printf 'Continue? [y/N] '
  read -r answer
  case "$answer" in y | Y) ;; *) echo "cancelled"; exit 1 ;; esac
fi
docker pull -q "$NEW_IMAGE" >/dev/null

log "1/7 backup and database roles"
docker compose up -d db backup >/dev/null
NAME=$(docker compose exec -T backup sh /opt/backup.sh once backup | tail -n 1 | tr -d '\r')
case "$NAME" in radar-*.tar) log "    backup: $NAME" ;; *) echo "the backup failed; nothing was changed"; exit 1 ;; esac
# Roles live outside the database dump (the app's login role and the request roles).
ROLES=$(mktemp)
chmod 600 "$ROLES"
trap 'rm -f "$ROLES"' EXIT
docker compose exec -T db pg_dumpall -U radar_owner --roles-only >"$ROLES" || { echo "could not read the database roles; nothing was changed"; exit 1; }

log "2/7 stop the site"
docker compose stop caddy cron app backup >/dev/null 2>&1 || true
docker compose stop db >/dev/null

log "3/7 copy the old data to $SAVED"
docker volume create "$SAVED" >/dev/null
docker run --rm -v "$VOLUME":/from:ro -v "$SAVED":/to "$OLD_IMAGE" sh -c 'cp -a /from/. /to/'

log "4/7 empty volume for PostgreSQL $NEW"
docker compose rm -f -s db >/dev/null
docker volume rm "$VOLUME" >/dev/null

log "5/7 start PostgreSQL $NEW"
if grep -qE '^POSTGRES_IMAGE=' .env; then
  awk -v v="$NEW_IMAGE" 'BEGIN{FS=OFS="="} $1=="POSTGRES_IMAGE" {print "POSTGRES_IMAGE=" v; next} {print}' .env >.env.tmp && mv .env.tmp .env
else
  echo "POSTGRES_IMAGE=${NEW_IMAGE}" >>.env
fi
chmod 600 .env 2>/dev/null || true
docker compose up -d db >/dev/null
i=0
# Over TCP: during its first start the image runs a temporary server on the socket only, then
# restarts it.
until docker compose exec -T db pg_isready -h 127.0.0.1 -U radar_owner -d radar >/dev/null 2>&1; do
  i=$((i + 1))
  [ $i -lt 60 ] || { echo "PostgreSQL $NEW did not start: docker compose logs db"; exit 1; }
  sleep 2
done

log "6/7 roles, then the whole database from $NAME"
# radar_owner exists already (the new server created it): that line's error is expected.
docker compose exec -T db psql -X -q -U radar_owner -d radar <"$ROLES" >/dev/null 2>&1 || true
[ "$(docker compose exec -T db psql -X -U radar_owner -d radar -tAc "select count(*) from pg_roles where rolname = 'radar_app'" | tr -d '\r')" = 1 ] ||
  { echo "the database roles could not be created: PostgreSQL $NEW is empty; use the rollback below"; ROLLBACK=1; }
if [ -z "${ROLLBACK:-}" ]; then
docker compose up -d --no-deps backup >/dev/null
docker compose exec -T backup sh -c 'set -e; d=$(mktemp -d); tar -xf "/backups/$1" -C "$d" database.dump;
  pg_restore --clean --if-exists --exit-on-error -d "$BACKUP_DATABASE_URL" "$d/database.dump"; rm -rf "$d"' sh "$NAME" ||
  { echo "the restore failed: PostgreSQL $NEW is empty; use the rollback below"; ROLLBACK=1; }
fi

if [ -z "${ROLLBACK:-}" ]; then
log "7/7 start everything (the site brings the database up to date)"
docker compose up -d >/dev/null
i=0
until docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/_selfhost/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1; do
  i=$((i + 1))
  [ $i -lt 60 ] || { echo "the site did not become healthy: docker compose logs app (rollback below)"; break; }
  sleep 3
done
log "done: $(docker compose exec -T db psql -X -U radar_owner -d radar -tAc 'show server_version' | tr -d '\r')"
fi
cat <<EOF

Rollback (only if something is wrong):
  docker compose down
  docker volume rm ${VOLUME}
  docker volume create ${VOLUME}
  docker run --rm -v ${SAVED}:/from:ro -v ${VOLUME}:/to ${OLD_IMAGE} sh -c 'cp -a /from/. /to/'
  set POSTGRES_IMAGE=${OLD_IMAGE} in .env, then: docker compose up -d

When everything works, free the space with:  docker volume rm ${SAVED}
EOF
