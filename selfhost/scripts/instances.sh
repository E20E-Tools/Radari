#!/bin/sh
# Tech Radar self-hosted: several separate sites on one server, also next to other self-hosted apps
# (EA-Hub, ...). Each site has its own folder (instances/<name>, a clone of this release), .env,
# database, uploaded files, backups, certificates and CPU/memory limits. The shared gateway of the
# server (deploy/gateway/selfhost-gateway.sh, /opt/selfhost-gateway) owns ports 80/443 and passes
# each connection to the right site's own Caddy. Sites share nothing.
#
#   selfhost/scripts/instances.sh create NAME --address ADDRESS [--cpus 2] [--memory 2g]
#                                 (create NAME ADDRESS works too)
#   selfhost/scripts/instances.sh list
#   selfhost/scripts/instances.sh stop|start|restart|update|backup|logs NAME
#   selfhost/scripts/instances.sh remove NAME [--delete-data]
#   selfhost/scripts/instances.sh migrate NAME [--address ADDRESS] [--yes]
#                                 move an existing single installation into a site (backup first)
#   selfhost/scripts/instances.sh gateway status|routes|logs|join|restart
#   selfhost/scripts/instances.sh gateway update [VERSION]   this folder (and so the gateway) to a release
set -eu
# Git Bash on Windows would rewrite the container path /opt/backup.sh into a Windows path.
export MSYS2_ARG_CONV_EXCL="/opt/"
cd "$(dirname "$0")/../.."
root=$(pwd)
say() { printf '[instances] %s\n' "$*"; }
die() { say "Error: $*" >&2; exit 1; }
rand() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
gw="$root/instances/.gateway"

valid_name() { echo "$1" | grep -Eq '^[a-z][a-z0-9-]{0,20}$' || die "a site name uses a-z, 0-9 and -, up to 21 characters"; }
site_dir() { echo "$root/instances/$1"; }
envval() { sed -n "s/^$2=//p" "$(site_dir "$1")/.env" | tail -n 1; }
setenv_in() { # setenv_in FILE KEY VALUE
  if grep -q "^$2=" "$1"; then tmp=$(mktemp) && sed "s#^$2=.*#$2=$3#" "$1" >"$tmp" && cat "$tmp" >"$1" && rm -f "$tmp"
  else printf '%s=%s\n' "$2" "$3" >>"$1"; fi
}
sites() { for d in "$root"/instances/*/; do [ -f "$d/.env" ] && basename "$d"; done; return 0; }

# The shared gateway of this server (also used by other self-hosted apps such as EA-Hub).
. "$root/deploy/gateway/selfhost-gateway.sh"

# Registers every site of this folder in the shared gateway and (re)starts it.
gateway_up() {
  for s in $(sg_sites tech-radar); do [ -f "$(site_dir "$s")/.env" ] || sg_unregister tech-radar "$s"; done
  for s in $(sites); do
    image=$(envval "$s" RADAR_IMAGE)
    version=$(envval "$s" RADAR_VERSION)
    sg_register tech-radar "$s" "$(envval "$s" EDGE_ALIAS)" "$(envval "$s" EDGE_NETWORK)" /_selfhost/tls/allowed \
      "${image:-ghcr.io/e20e-tools/tech-radar-selfhost}:${version:-latest}" "$root/deploy/gateway/router.mjs"
  done
  # Up to 1.0.14 the sites of this folder had a gateway of their own on ports 80/443.
  sg_stop_project radar-gateway
  sg_sync
}

# The files of this folder (this script, the gateway router) to a newer release; the sites keep
# theirs (update them one by one with "update NAME"). A newer router restarts the gateway once.
gateway_update() {
  [ -d "$root/.git" ] || die "this folder must be a Git clone of the release"
  [ -z "$(git -C "$root" status --porcelain --untracked-files=no)" ] || die "files in $root were changed by hand: git -C $root status"
  git -C "$root" fetch --quiet --tags origin || die "cannot reach the release repository"
  target=${1:-$(git -C "$root" tag -l "[0-9]*.[0-9]*.[0-9]*" --sort=-v:refname | head -n 1)}
  target=${target#v}
  git -C "$root" rev-parse --quiet --verify "refs/tags/$target" >/dev/null || die "no such release: $target"
  git -C "$root" -c advice.detachedHead=false checkout --quiet "refs/tags/$target"
  say "this folder is now $target"
  exec sh "$root/selfhost/scripts/instances.sh" gateway join
}

new_site() { # new_site NAME -> clones this release into instances/NAME
  d=$(site_dir "$1")
  [ ! -e "$d" ] || die "instances/$1 already exists"
  [ -d "$root/.git" ] || die "this folder must be a Git clone of the release"
  ref=$(git -C "$root" describe --tags --exact-match 2>/dev/null || git -C "$root" rev-parse HEAD)
  url=$(git -C "$root" remote get-url origin 2>/dev/null || echo "$root")
  git clone --quiet "$url" "$d"
  git -C "$d" -c advice.detachedHead=false checkout --quiet "$ref"
  touch "$gw/.keep" 2>/dev/null || { mkdir -p "$gw" && touch "$gw/.keep"; }
}

instance_env() { # instance_env NAME FILE: the settings that make a site independent
  setenv_in "$2" COMPOSE_PROJECT_NAME "${3:-radar-$1}"
  setenv_in "$2" COMPOSE_FILE "docker-compose.yml:deploy/compose/instance.yml"
  setenv_in "$2" COMPOSE_PATH_SEPARATOR ":" # Compose on Windows splits COMPOSE_FILE at ";" otherwise
  setenv_in "$2" EDGE_NETWORK "radar-edge-$1"
  setenv_in "$2" EDGE_ALIAS "radar-$1-caddy"
  docker network inspect "radar-edge-$1" >/dev/null 2>&1 || docker network create --internal "radar-edge-$1" >/dev/null
}

cmd="${1:-}"
[ $# -gt 0 ] && shift
case "$cmd" in
  create)
    name="${1:-}"; [ $# -ge 1 ] && shift || die "usage: create NAME --address ADDRESS"
    address=""
    case "${1:-}" in ""|-*) ;; *) address=$1; shift ;; esac
    valid_name "$name"
    [ ! -f "$root/.env" ] || die "this server runs a single installation: move it first with: instances.sh migrate NAME"
    cpus=2; memory=2g
    while [ $# -gt 0 ]; do
      case "$1" in --address) address="$2"; shift 2 ;; --cpus) cpus="$2"; shift 2 ;; --memory) memory="$2"; shift 2 ;; *) die "unknown option $1" ;; esac
    done
    [ -n "$address" ] || die "usage: create NAME --address ADDRESS"
    mkdir -p "$gw"
    new_site "$name"
    d=$(site_dir "$name")
    (umask 077 && sed -e "s#^APP_SECRET=.*#APP_SECRET=$(rand 32)#" -e "s#^DB_OWNER_PASSWORD=.*#DB_OWNER_PASSWORD=$(rand 24)#" \
      -e "s#^DB_APP_PASSWORD=.*#DB_APP_PASSWORD=$(rand 24)#" "$d/selfhost.env.example" >"$d/.env")
    instance_env "$name" "$d/.env"
    setenv_in "$d/.env" INSTANCE_CPUS "$cpus"
    setenv_in "$d/.env" INSTANCE_MEMORY "$memory"
    [ "${RADAR_BUILD:-}" = 1 ] && setenv_in "$d/.env" RADAR_BUILD 1
    (cd "$d" && ./setup.sh "$address")
    gateway_up
    say "site $name is ready at $(envval "$name" SITE_URL)"
    ;;
  list | ls)
    printf '%-16s %-40s %s\n' SITE ADDRESS STATE
    for s in $(sites); do
      state=$(cd "$(site_dir "$s")" && docker compose ps --format '{{.Service}}:{{.State}}' 2>/dev/null | tr '\n' ' ')
      printf '%-16s %-40s %s\n' "$s" "$(envval "$s" SITE_URL)" "${state:-stopped}"
    done
    ;;
  stop | start | restart | update | backup | logs)
    name="${1:-}"; valid_name "$name"
    d=$(site_dir "$name"); [ -f "$d/.env" ] || die "no site named $name"
    case "$cmd" in
      stop) (cd "$d" && docker compose stop) ;;
      start) (cd "$d" && docker compose up -d) ;;
      restart) (cd "$d" && docker compose restart) ;;
      logs) shift; (cd "$d" && docker compose logs --tail 100 "$@") ;;
      update) shift; (cd "$d" && ./update.sh --yes "$@"); gateway_up ;;
      backup) (cd "$d" && docker compose exec -T backup sh /opt/backup.sh once backup) ;;
    esac
    ;;
  remove | rm)
    name="${1:-}"; valid_name "$name"
    d=$(site_dir "$name"); [ -f "$d/.env" ] || die "no site named $name"
    printf 'Type the site name (%s) to remove it: ' "$name"; read -r answer || true
    [ "$answer" = "$name" ] || die "cancelled"
    if [ "${2:-}" = "--delete-data" ]; then (cd "$d" && docker compose down -v); else (cd "$d" && docker compose down); fi
    mv "$d" "$root/instances/.removed-$name-$(date +%Y%m%d%H%M%S)"
    sg_unregister tech-radar "$name"
    gateway_up
    docker network rm "radar-edge-$name" >/dev/null 2>&1 || true
    say "removed $name (its folder with .env is kept in instances/.removed-$name-*)"
    ;;
  migrate)
    name="${1:-}"; valid_name "$name"
    [ $# -ge 1 ] && shift
    address=""
    while [ $# -gt 0 ]; do
      case "$1" in --address) address="${2:-}"; shift 2 ;; --yes | -y) shift ;; *) die "unknown option $1" ;; esac
    done
    [ -f "$root/.env" ] || die "no single installation here"
    # A backup first (when the installation runs).
    if (cd "$root" && docker compose ps --status running -q backup 2>/dev/null | grep -q .); then
      say "backup before the move..."
      (cd "$root" && docker compose exec -T backup sh /opt/backup.sh once backup) || die "the backup failed: nothing was changed"
    fi
    mkdir -p "$gw"
    new_site "$name"
    d=$(site_dir "$name")
    # Same Compose project name, so the site keeps the installation's volumes (database, files,
    # backups, certificates).
    project=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' "$root/.env" | tail -n 1)
    cp "$root/.env" "$d/.env"
    instance_env "$name" "$d/.env" "${project:-tech-radar}"
    # Custom ports of the installation become the shared gateway's (when it is the first app).
    sg_ports "$(sg_val "$root/.env" HTTP_PORT)" "$(sg_val "$root/.env" HTTPS_PORT)"
    # Automatic updates (update.sh --auto) follow the installation into its site.
    auto=$(crontab -l 2>/dev/null | awk -v t="# tech-radar-update $root" 'substr($0, length($0) - length(t) + 1) == t' || true)
    case "$auto" in "") auto="" ;; "17 4 * * 0 "*) auto=weekly ;; *) auto=daily ;; esac
    # A disk or share mounted for off-server copies (mount-offsite.sh) stays where it is; the site
    # uses it through a link instead of an empty folder on the system disk.
    if mountpoint -q "$root/offsite-folder" 2>/dev/null; then
      rmdir "$d/offsite-folder" 2>/dev/null || true
      ln -s "$root/offsite-folder" "$d/offsite-folder"
      say "off-server copies keep using the disk mounted at $root/offsite-folder"
    fi
    (cd "$root" && docker compose down)
    if (cd "$d" && if [ -n "$address" ]; then ./setup.sh "$address"; else ./setup.sh; fi) && gateway_up; then
      if [ -n "$auto" ]; then
        (cd "$root" && ./update.sh --auto off >/dev/null) && (cd "$d" && ./update.sh --auto "$auto" >/dev/null) &&
          say "automatic updates ($auto) now run for site $name" ||
          say "move the automatic updates by hand: (cd $root && ./update.sh --auto off); (cd $d && ./update.sh --auto $auto)"
      fi
      mv "$root/.env" "$root/.env.moved-to-instances-$name"
      say "the installation now runs as site $name: $(envval "$name" SITE_URL)"
    else
      (cd "$d" && docker compose down) >/dev/null 2>&1 || true
      sg_unregister tech-radar "$name"
      gateway_up >/dev/null 2>&1 || true
      rm -rf "$d" # the fresh clone; the installation itself is untouched
      docker network rm "radar-edge-$name" >/dev/null 2>&1 || true
      (cd "$root" && docker compose up -d)
      die "the site did not start; the single installation is running again"
    fi
    ;;
  gateway)
    case "${1:-status}" in
      status) sg_compose ps ;;
      routes)
        sg_compose exec -T gateway node -e \
          "try{const r=JSON.parse(require('fs').readFileSync('/state/routes.json','utf8')).routes;for(const[n,s]of Object.entries(r))console.log(n.padEnd(40),s)}catch{console.log('(no names yet)')}" ||
          die "the gateway is not running"
        ;;
      logs) sg_compose logs --tail 200 gateway ;;
      join) gateway_up ;;
      restart) SG_RECREATE=1; gateway_up ;;
      update) gateway_update "${2:-}" ;;
      *) die "usage: gateway status|routes|logs|join|restart|update [VERSION]" ;;
    esac
    ;;
  *) sed -n '2,18p' "$0"; exit 1 ;;
esac
