#!/bin/sh
# Tech Radar self-hosted: rotate secrets of a Docker Compose installation without data loss.
#
#   selfhost/scripts/rotate-secrets.sh app-db     the app's database password (radar_app)
#   selfhost/scripts/rotate-secrets.sh owner      the database owner's password (radar_owner)
#   selfhost/scripts/rotate-secrets.sh metrics    the /metrics token (new value in .env)
#   selfhost/scripts/rotate-secrets.sh all        all of the above (metrics only when it is on)
#
# APP_SECRET is never rotated: sessions, signed links and saved keys depend on it.
# New values are written to .env (a copy of the old file is kept as .env.bak-<time>); they are
# never printed. On Kubernetes, see docs/en/helm.md (Secrets).
set -eu
cd "$(dirname "$0")/../.."
# Several sites on one server keep their settings in instances/<name>/.env.
[ -d instances/.gateway ] && [ ! -f .env ] && { echo "this server runs several sites: rotate each site's secrets by hand (docs/en/multiple-sites.md)"; exit 1; }
[ -f .env ] || { echo ".env not found: run this from the Tech Radar folder after ./setup.sh"; exit 1; }
WHAT=${1:-}
case "$WHAT" in app-db | owner | metrics | all) ;; *) echo "usage: rotate-secrets.sh app-db|owner|metrics|all"; exit 2 ;; esac
log() { printf '[rotate] %s\n' "$*"; }

# Letters and digits only: the passwords go into connection URLs.
random() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex 24
  else LC_ALL=C tr -dc 'a-f0-9' </dev/urandom | head -c 48; fi
}
current() { sed -n "s/^$1=//p" .env | tail -n 1 | tr -d "'\""; }
set_env() { # key value: replace or append, without printing the value
  if grep -qE "^$1=" .env; then
    awk -v k="$1" -v v="$2" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' .env >.env.tmp && mv .env.tmp .env
  else
    echo "$1=$2" >>.env
  fi
}

cp .env ".env.bak-$(date -u +%Y%m%d%H%M%S)"
chmod 600 .env .env.bak-* 2>/dev/null || true

rotate_app_db() {
  set_env DB_APP_PASSWORD "$(random)"
  # On start the app sets radar_app's password from DATABASE_URL (migrate.mjs), then connects with it.
  docker compose up -d --force-recreate app >/dev/null
  log "app database password rotated"
}
rotate_owner() {
  new=$(random)
  # Inside the db container psql connects over the local socket, which needs no password.
  docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -q -U radar_owner -d radar \
    -c "alter role radar_owner with password '$new'" >/dev/null
  set_env DB_OWNER_PASSWORD "$new"
  # POSTGRES_PASSWORD of the db service is only read when the database is created.
  docker compose up -d --force-recreate app backup >/dev/null
  log "database owner password rotated"
}
rotate_metrics() {
  set_env METRICS_TOKEN "$(random)"
  docker compose up -d --force-recreate app >/dev/null
  log "metrics token rotated: give your Prometheus the new METRICS_TOKEN from .env"
}

case "$WHAT" in
  app-db) rotate_app_db ;;
  owner) rotate_owner ;;
  metrics) rotate_metrics ;;
  all)
    rotate_owner
    rotate_app_db
    if [ -n "$(current METRICS_TOKEN)" ]; then rotate_metrics; fi
    ;;
esac
i=0
while [ $i -lt 40 ]; do
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/_selfhost/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1; then
    log "the site is healthy again"
    exit 0
  fi
  i=$((i + 1))
  sleep 3
done
log "the site did not become healthy: check 'docker compose logs app' (the old settings are in the newest .env.bak-*)"
exit 1
