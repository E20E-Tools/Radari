#!/bin/sh
# Tech Radar self-hosted: update with Docker Compose.
#   ./update.sh                  the newest release
#   ./update.sh 1.2.0            a given version
#   ./update.sh --yes            no question
#   ./update.sh --version 1.2.0  a given version (same as the first form; deploy/install.sh uses it)
#   ./update.sh --check          show what would be updated, change nothing
#   ./update.sh --auto weekly    install an automatic update (weekly | daily | off), same safety steps
# Steps: back up, test the restore, start the target, check health; on failure go back to the previous
# version and restore the pre-update backup (the database may already have been migrated forward).
# Installations that build their image (RADAR_BUILD=1 in .env, a Git clone) check out the
# release tag and build it; the others download the published image.
set -eu
# Docker Compose reads RADAR_VERSION from the environment before .env: only .env may choose it.
unset RADAR_VERSION
# Git Bash on Windows would rewrite the container path /opt/backup.sh into a Windows path.
export MSYS2_ARG_CONV_EXCL="/opt/"
# Checking out the new release replaces this file while it runs: run from a copy.
if [ -z "${RADAR_UPDATE_DIR:-}" ]; then
  RADAR_UPDATE_DIR=$(cd "$(dirname "$0")" && pwd)
  export RADAR_UPDATE_DIR
  copy=$(mktemp)
  cp "$0" "$copy"
  exec sh "$copy" "$@"
fi
trap 'rm -f "$0"' EXIT
cd "$RADAR_UPDATE_DIR"
here=$(pwd)
say() { printf '[update] %s\n' "$*"; }
die() { say "Error: $*" >&2; exit 1; }

yes=0
check=0
target=""
auto=""
while [ $# -gt 0 ]; do
  case "$1" in
    --yes|-y) yes=1; shift ;;
    --check) check=1; shift ;;
    --version) target="${2:-}"; [ $# -ge 2 ] || die "--version needs a release such as 0.1.9"; shift 2 ;;
    --auto) auto="${2:-}"; [ $# -ge 2 ] || die "--auto needs weekly, daily or off"; shift 2 ;;
    -*) die "unknown option $1" ;;
    *) target="$1"; shift ;;
  esac
done
[ -f .env ] || die "no .env here: run ./setup.sh first"
target=${target#v}

if [ -n "$auto" ]; then
  tag="# tech-radar-update $here"
  current_tab=$(crontab -l 2>/dev/null | grep -v -F "$tag" || true)
  case "$auto" in
    weekly) line="17 4 * * 0 $here/update.sh --yes >>$here/update.log 2>&1 $tag" ;;
    daily) line="17 4 * * * $here/update.sh --yes >>$here/update.log 2>&1 $tag" ;;
    off) line="" ;;
    *) die "--auto takes weekly, daily or off" ;;
  esac
  command -v crontab >/dev/null 2>&1 || die "cron is not installed (sudo ./prepare-server.sh installs it)"
  { [ -n "$current_tab" ] && printf '%s\n' "$current_tab"; [ -n "$line" ] && printf '%s\n' "$line"; } | crontab -
  say "automatic updates: $auto"
  exit 0
fi

# One update at a time (an automatic one may start while another runs). A lock left by an update
# that was killed is taken over once its process is gone.
lock="$here/.update.lock"
if ! mkdir "$lock" 2>/dev/null; then
  pid=$(cat "$lock/pid" 2>/dev/null || true)
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then die "another update is running (process $pid)"; fi
  rm -rf "$lock"; mkdir "$lock" || die "cannot create $lock"
fi
echo $$ >"$lock/pid"
trap 'rm -f "$0"; rm -rf "$lock"' EXIT
trap 'exit 1' INT TERM HUP

building=0
grep -q '^RADAR_BUILD=1' .env && building=1
current=$(sed -n 's/^RADAR_VERSION=//p' .env | tail -n 1)
current=${current:-latest}

if [ "$building" = 1 ]; then
  [ -d .git ] || die "RADAR_BUILD=1 needs a Git clone of the release (git clone ... tech-radar-selfhost)"
  git fetch --quiet --tags origin || die "could not reach the release repository"
  if [ -z "$target" ]; then
    target=$(git tag -l '[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | head -n 1)
    [ -n "$target" ] || die "no release tag found"
  fi
  current_ref=$(git rev-parse HEAD)
else
  target=${target:-latest}
fi

if [ "$current" = "$target" ] && [ "$target" != latest ]; then say "already on $target"; exit 0; fi
if [ "$check" = 1 ]; then
  how="download the published image"; [ "$building" = 1 ] && how="check out the tag $target and build the image"
  say "would update from $current to $target: back up, $how, start it, check its health (on failure: back to $current and restore the backup)"
  exit 0
fi
if [ "$yes" = 0 ]; then
  printf 'Update Tech Radar from %s to %s? A backup is made first. [y/N] ' "$current" "$target"
  read -r answer || true
  case "$answer" in y|Y|yes) ;; *) say "cancelled"; exit 0 ;; esac
fi

healthy() {
  i=0
  until docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/_selfhost/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1; do
    i=$((i + 1))
    [ "$i" -gt 90 ] && return 1
    # A start-up error makes the container restart over and over: no need to wait longer.
    restarts=$(docker inspect -f '{{.RestartCount}}' "$(docker compose ps -q app)" 2>/dev/null || echo 0)
    [ "${restarts:-0}" -ge 3 ] && return 1
    sleep 2
  done
}
set_version() {
  tmp=$(mktemp)
  if grep -q '^RADAR_VERSION=' .env; then sed "s/^RADAR_VERSION=.*/RADAR_VERSION=$1/" .env >"$tmp"; else { cat .env; printf 'RADAR_VERSION=%s\n' "$1"; } >"$tmp"; fi
  cat "$tmp" >.env && rm -f "$tmp"
}

previous_container=$(docker compose ps -q app)
[ -n "$previous_container" ] || die "the current app must be running before an update"
previous_id=$(docker inspect -f '{{.Image}}' "$previous_container")
previous_ref=$(docker inspect -f '{{.Config.Image}}' "$previous_container")
# Keep the previous image reachable even when the target reuses its tag.
saved_image="radar-update-local:previous-$$"
docker image tag "$previous_id" "$saved_image"
reset_release() {
  set_version "$current"
  if [ "$building" = 1 ]; then git checkout --quiet "$current_ref"; fi
  docker image tag "$saved_image" "$previous_ref"
}

set_version "$target"
if [ "$building" = 1 ]; then
  git -c advice.detachedHead=false checkout --quiet "refs/tags/$target" || { set_version "$current"; die "cannot check out $target"; }
  if ! GIT_COMMIT_SHA=$(git rev-parse HEAD) docker compose build app; then
    reset_release
    die "building $target failed; nothing was changed"
  fi
elif ! docker compose pull --quiet app cron; then
  reset_release
  die "could not download version $target; nothing was changed"
fi
# Quiesce writers before capturing the database and its uploaded files.
docker compose stop caddy cron app
if ! result=$(docker compose exec -T backup sh /opt/backup.sh once pre-update); then result=""; fi
backup=$(printf '%s\n' "$result" | tail -n 1)
case "$backup" in
  radar-*.tar) say "backup: $backup" ;;
  *) reset_release
     docker compose up -d --no-build --pull never app cron caddy
     die "backup failed; previous release restarted" ;;
esac
if ! docker compose exec -T backup sh /opt/backup.sh once restore-test "$backup"; then
  reset_release
  docker compose up -d --no-build --pull never app cron caddy
  die "restore test of $backup failed; previous release restarted"
fi
if docker compose up -d db backup app && healthy && docker compose up -d --no-deps cron caddy; then
  say "now running $target"
  docker image rm "$saved_image" >/dev/null || true
  exit 0
fi

say "version $target did not start; going back to $current and restoring $backup"
docker compose logs --tail 40 app >&2 || true
docker compose stop caddy cron app
reset_release
docker compose up -d --no-build --pull never db backup
docker compose exec -T backup sh /opt/backup.sh once restore "$backup" ||
  die "restore of $backup failed; app and cron remain stopped. Previous image: $saved_image"
docker compose up -d --no-build --pull never app
restored_container=$(docker compose ps -q app)
if [ "$(docker inspect -f '{{.Image}}' "$restored_container")" != "$previous_id" ] || ! healthy; then
  docker compose stop app
  die "restored release is unhealthy; app and cron stopped. Backup: $backup"
fi
docker compose up -d --no-deps --no-build --pull never cron caddy
docker image rm "$saved_image" >/dev/null || true
say "back on $current"
exit 1
