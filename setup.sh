#!/bin/sh
# Tech Radar self-hosted: setup wizard for one server with Docker Compose.
#   ./setup.sh                     asks for the site address and the database password
#   ./setup.sh radar.example.com   no questions (database password generated)
#   ./setup.sh --address NAME      changes only the site address of an existing installation
# The first administrator is created in the browser at /setup with the one-time code printed here.
# Existing secrets in .env are kept on a re-run.
set -eu
# Docker Compose reads RADAR_VERSION from the environment before .env: only .env may choose it.
unset RADAR_VERSION
# Git Bash on Windows would rewrite the container path /opt/backup.sh into a Windows path.
export MSYS2_ARG_CONV_EXCL="/opt/"
cd "$(dirname "$0")"

say() { printf '%s\n' "$*"; }
die() { say "Error: $*" >&2; exit 1; }
rand() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
setenv() { # setenv KEY VALUE: replaces or adds a line in .env
  if grep -q "^$1=" .env; then
    tmp=$(mktemp) && sed "s#^$1=.*#$1=$2#" .env >"$tmp" && cat "$tmp" >.env && rm -f "$tmp"
  else printf '%s=%s\n' "$1" "$2" >>.env; fi
}

[ -d instances/.gateway ] && [ ! -f .env ] && die "this server runs several sites: use selfhost/scripts/instances.sh instead"

only_address=0
address=""
dbpass=""
while [ $# -gt 0 ]; do
  case "$1" in
    --address) only_address=1; address="${2:-}"; [ $# -ge 2 ] || die "--address needs a value"; shift 2 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    -*) die "unknown option $1" ;;
    *) address="$1"; shift ;;
  esac
done

# deploy/install.sh and install.ps1: the address they were given, and no questions (RADAR_YES=1).
[ -z "$address" ] && [ -n "${RADAR_ADDRESS:-}" ] && address=$RADAR_ADDRESS
noninteractive=0
[ "${RADAR_YES:-0}" = 1 ] && noninteractive=1

command -v docker >/dev/null 2>&1 || die "Docker is not installed. On a Linux server run: sudo ./prepare-server.sh"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required (the 'docker compose' command)."
if ! docker info >/dev/null 2>&1; then
  if docker info 2>&1 | grep -qi "permission denied"; then
    die "this user may not use Docker. sudo ./prepare-server.sh adds you to the docker group; then log out and back in (or run: newgrp docker)"
  fi
  die "Docker is not running (Linux: sudo systemctl start docker; Windows / Mac: start Docker Desktop)"
fi

public_ip() {
  for url in https://api.ipify.org https://ifconfig.me/ip; do
    ip=$(curl -fsS --max-time 5 "$url" 2>/dev/null || true)
    case "$ip" in [0-9]*.[0-9]*.[0-9]*.[0-9]*) echo "$ip"; return ;; esac
  done
}

# Site address -> URL. A plain IP address gets a real certificate through sslip.io
# (https://203-0-113-7.sslip.io); localhost stays on plain HTTP for a local trial.
site_url() {
  a=$(printf '%s' "$1" | tr 'A-Z' 'a-z' | sed -E 's#^[a-z]+://##; s#/.*$##')
  case "$a" in
    localhost|localhost:*) echo "http://$a" ;;
    [0-9]*.[0-9]*.[0-9]*.[0-9]*) echo "https://$(echo "$a" | tr . -).sslip.io" ;;
    *.*) echo "https://$a" ;;
    *) return 1 ;;
  esac
}

# A private IP address, or a name under a local-only domain (two.localhost, radar.internal,
# radar.lan, ...), cannot get a public certificate: use Caddy's own certificate authority.
private_issuer() {
  a=$(printf '%s' "$1" | tr 'A-Z' 'a-z' | sed -E 's#^[a-z]+://##; s#[:/].*$##')
  case "$a" in
    10.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].* | \
      *.localhost | *.internal | *.lan | *.local | *.home.arpa | *.test)
      setenv TLS_ISSUER internal
      say "Private address: certificates come from Caddy's own authority (browsers warn until it is trusted; see docs/en/install.md)." ;;
  esac
}

if [ "$only_address" = 1 ]; then
  [ -f .env ] || die "no .env here: run ./setup.sh first"
  url=$(site_url "$address") || die "enter a domain name such as radar.example.com, an IP address or localhost"
  setenv SITE_URL "$url"
  private_issuer "$address"
  docker compose up -d caddy
  docker compose up -d app
  say "The site address is now $url. Server administration can also change it, with a DNS check."
  exit 0
fi

if [ ! -f .env ]; then
  if [ -z "$address" ] && [ "$noninteractive" = 1 ]; then
    # No questions and no address: this server's public IP (HTTPS through sslip.io), else localhost.
    address=$(public_ip || true)
    [ -n "$address" ] || say "No address given and no public IP found: Tech Radar answers on this computer only (http://localhost)."
  fi
  if [ -z "$address" ] && [ -t 0 ]; then
    suggestion=$(public_ip || true)
    printf "Site address: a domain name, or this server's IP address [%s]: " "${suggestion:-localhost}"
    read -r address || true
    address=${address:-${suggestion:-localhost}}
    printf 'Database password (Enter = generate one): '
    stty -echo 2>/dev/null || true
    read -r dbpass || true
    stty echo 2>/dev/null || true
    printf '\n'
  fi
  url=$(site_url "${address:-localhost}") || die "enter a domain name such as radar.example.com, an IP address or localhost"
  dbpass=${dbpass:-$(rand 24)}
  case "$dbpass" in *[!A-Za-z0-9._~-]*) die "use only letters, digits and . _ ~ - in the database password" ;; esac
  [ ${#dbpass} -ge 12 ] || die "the database password needs at least 12 characters"
  umask 077
  sed -e "s#^SITE_URL=.*#SITE_URL=$url#" \
      -e "s#^APP_SECRET=.*#APP_SECRET=$(rand 32)#" \
      -e "s#^DB_OWNER_PASSWORD=.*#DB_OWNER_PASSWORD=$dbpass#" \
      -e "s#^DB_APP_PASSWORD=.*#DB_APP_PASSWORD=$(rand 24)#" \
      selfhost.env.example >.env
  private_issuer "${address:-}"
  say "Wrote .env for $url. Keep a copy of .env somewhere safe: it holds the keys of this installation."
else
  say "Using the existing .env (secrets kept)."
  if [ -n "$address" ]; then
    url=$(site_url "$address") || die "enter a domain name such as radar.example.com, an IP address or localhost"
    setenv SITE_URL "$url"
    private_issuer "$address"
  fi
fi

version=$(sed -n 's/^RADAR_VERSION=//p' .env | tail -n 1)
# The commit a local build comes from: shown as the deployment in Settings > System health.
GIT_COMMIT_SHA=$(git rev-parse HEAD 2>/dev/null || true); export GIT_COMMIT_SHA
# RADAR_BUILD=1 (in the environment or .env): build the image from this folder instead of downloading it.
if [ "${RADAR_BUILD:-}" = 1 ] || grep -q '^RADAR_BUILD=1' .env; then
  setenv RADAR_BUILD 1
  docker compose build app
elif ! docker compose pull --quiet app 2>/dev/null; then
  # The app image as docker-compose.yml names it (x-app-image).
  img=$(sed -n 's/^RADAR_IMAGE=//p' .env | tail -n 1)
  img="${img:-ghcr.io/e20e-tools/tech-radar-selfhost}:${version:-latest}"
  if docker image inspect "$img" >/dev/null 2>&1; then
    # Loaded already, e.g. from an offline bundle (selfhost/airgap/load.sh).
    say "The image could not be downloaded; using $img, already on this server."
  elif [ -f Dockerfile ]; then
    say "The image for version ${version:-latest} could not be downloaded; building it from this folder (a few minutes)."
    setenv RADAR_BUILD 1
    docker compose build app
  else
    die "the image for version ${version:-latest} could not be downloaded (offline? run ./load.sh from the offline bundle first)"
  fi
fi
# Created here (not by Docker) so it belongs to this user; mount-offsite.sh mounts a share on it.
mkdir -p offsite-folder

# Several apps on one server: when another self-hosted app (EA-Hub, ...) or the shared gateway
# already uses ports 80/443, this installation becomes a site behind the shared gateway
# (deploy/gateway/selfhost-gateway.sh) instead of failing to start.
if ! grep -q '^EDGE_NETWORK=' .env && [ -f deploy/gateway/selfhost-gateway.sh ]; then
  . deploy/gateway/selfhost-gateway.sh
  # The ports this installation publishes: held by itself (a re-run) is not a conflict.
  holder=$(sg_holder "$(sg_val .env HTTP_PORT)" "$(sg_val .env HTTPS_PORT)")
  own=$(sg_val .env COMPOSE_PROJECT_NAME)
  [ -n "$holder" ] && [ "$(sg_project_dir "$holder")" = "$(pwd -P)" ] && holder=""
  case "$holder" in
    "" | "${own:-tech-radar}") ;;
    host:*) die "ports 80/443 are used by ${holder#host:}, outside Docker: stop it (e.g. sudo systemctl disable --now nginx), then run ./setup.sh again" ;;
    *)
      say "Ports 80/443 are used by $holder: Tech Radar joins the shared gateway of this server."
      if [ "$holder" != "$SG_PROJECT" ]; then sg_move_other "$holder" || exit 1; fi
      url=$(sed -n 's/^SITE_URL=//p' .env | tail -n 1)
      joined=$(sg_join_address "$url" radar)
      [ "$joined" = "$url" ] || say "Site address: $joined (the apps of this server share its IP address)"
      exec sh selfhost/scripts/instances.sh migrate main --yes --address "$joined"
      ;;
  esac
fi
docker compose up -d

say "Waiting for Tech Radar to start..."
i=0
until docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/_selfhost/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1; do
  i=$((i + 1))
  # A start-up error makes the container restart over and over: show why instead of waiting.
  restarts=$(docker inspect -f '{{.RestartCount}}' "$(docker compose ps -q app)" 2>/dev/null || echo 0)
  if [ "$i" -gt 90 ] || [ "${restarts:-0}" -ge 3 ]; then
    docker compose logs --tail 15 app >&2 || true
    die "Tech Radar did not start (the lines above say why). Full log: docker compose logs app"
  fi
  sleep 2
done
say ""
docker compose exec -T app node selfhost/scripts/setup-code.mjs
say ""
say "Mail, AI keys, off-server backup copies and the site address are set later in"
say "Server administration (/server-admin). Backups run every night."
