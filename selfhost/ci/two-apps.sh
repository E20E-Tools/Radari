#!/bin/sh
# CI: two self-hosted apps on one server (the same file in Tech Radar and EA-Hub).
# The other app, at its latest release, is installed first and holds ports 80/443. Then this
# checkout's ./setup.sh must join the shared gateway next to it instead of failing with "port is
# already allocated": the other app keeps the server's bare address, this one gets its own name
# under it, both answer through the gateway, and a gateway restart keeps both.
# With "upgrade", this app is installed at its latest release instead, then updated to this
# checkout released with a raised GATEWAY_VERSION: the gateway must switch to the new router and
# keep both apps, and a restart from the other (older) app must not bring the old router back.
#   sh selfhost/ci/two-apps.sh tech-radar|ea-hub [upgrade]      (the app of this checkout)
set -eu
this=${1:?usage: two-apps.sh tech-radar|ea-hub [upgrade]}
mode=${2:-join}
# A private address: each app's Caddy uses its own certificate authority (no Let's Encrypt in CI).
IP=10.20.30.40
BARE=10-20-30-40.sslip.io
GATEWAY=selfhost-gateway-gateway-1

repo_of() { case $1 in tech-radar) echo E20E-Tools/Radari ;; ea-hub) echo E20E-Tools/E20E-Hub ;; esac; }
prefix_of() { case $1 in tech-radar) echo radar ;; ea-hub) echo hub ;; esac; }
latest_tag() { # latest_tag REPO_OR_DIR
  git ls-remote --tags --refs "$1" | sed "s#.*refs/tags/##" | grep -E "^v?[0-9]+\.[0-9]+\.[0-9]+$" | sort -V | tail -n 1
}
install() { # install APP DIR: the documented single-server install, no questions
  case $1 in
    tech-radar) (cd "$2" && RADAR_YES=1 ./setup.sh "$IP") ;;
    ea-hub) (cd "$2" && EA_HUB_YES=1 EA_HUB_ADDRESS="$IP" ./setup.sh) ;;
  esac
}
case "$this" in
  tech-radar) other=ea-hub ;;
  ea-hub) other=tech-radar ;;
  *) echo "usage: two-apps.sh tech-radar|ea-hub" >&2; exit 2 ;;
esac
fail() {
  echo "::error::$*"
  docker ps -a --format '{{.Names}}\t{{.Status}}\t{{.Ports}}' || true
  docker logs --tail 60 "$GATEWAY" 2>&1 || true
  exit 1
}
# The answer of NAME through the gateway (waits for the site's first certificate).
answer() {
  i=0
  while :; do
    c=$(curl -sk -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$1:443:127.0.0.1" "https://$1/" || true)
    case "$c" in 2* | 3*) echo "$c"; return 0 ;; esac
    i=$((i + 1))
    [ "$i" -lt 30 ] || { echo "$c"; return 1; }
    sleep 3
  done
}
routes() {
  docker exec "$GATEWAY" node -e \
    "const r=JSON.parse(require('fs').readFileSync('/state/routes.json','utf8')).routes;for(const[n,s]of Object.entries(r))console.log(n+' '+s)"
}
check() {
  for name in "$BARE" "$(prefix_of "$this").$BARE"; do
    code=$(answer "$name") || fail "$name does not answer through the gateway (HTTP $code)"
    echo "https://$name: HTTP $code"
  done
  routes | tee /tmp/routes.txt
  grep -qx "$BARE $other--main" /tmp/routes.txt || fail "$BARE should stay with $other"
  grep -qx "$(prefix_of "$this").$BARE $this--main" /tmp/routes.txt || fail "$(prefix_of "$this").$BARE should be $this's"
}

work=$(mktemp -d)
url="https://github.com/$(repo_of "$other").git"
latest=$(latest_tag "$url")
echo "== $other $latest alone on ports 80/443"
git clone -q "$url" "$work/$other"
git -C "$work/$other" -c advice.detachedHead=false checkout -q "$latest"
install "$other" "$work/$other"

# A server folder cloned from this checkout: instances.sh migrate clones it again from here.
if [ "$mode" = upgrade ]; then
  # A stand-in release repository: this checkout, its tags, and later the new releases.
  releases=$work/releases
  git clone -q "$PWD" "$releases"
  previous=$(latest_tag "$releases")
  [ -n "$previous" ] || fail "no release tag to upgrade from"
  echo "== $this $previous joins"
  git clone -q "$releases" "$work/$this"
  git -C "$work/$this" -c advice.detachedHead=false checkout -q "$previous"
else
  echo "== this checkout ($this) joins"
  git clone -q "$PWD" "$work/$this"
fi
install "$this" "$work/$this"
docker ps --format '{{.Names}} {{.Ports}}' | grep -E '0\.0\.0\.0:(80|443)->' | tee /tmp/ports.txt
[ "$(grep -c . /tmp/ports.txt)" = 1 ] && grep -q "^$GATEWAY " /tmp/ports.txt || fail "only the shared gateway may publish ports 80/443"
check

if [ "$mode" != upgrade ]; then
  echo "== a gateway restart from this app keeps both"
  (cd "$work/$this" && bash selfhost/scripts/instances.sh gateway restart)
  check
  echo "two apps on one server: OK"
  exit 0
fi

running_router() { # node: the gateway image may have no sed
  docker exec "$GATEWAY" node -e \
    "console.log(require('fs').readFileSync('/gateway/router.mjs','utf8').match(/^export const GATEWAY_VERSION = (\d+);/m)[1])"
}
# release TAG VERSION: this checkout, with GATEWAY_VERSION VERSION, as the release TAG. (The commit may be\n# empty: when this checkout already has the version, there is nothing to change.)
release() {
  sed -i "s/^export const GATEWAY_VERSION = [0-9]*;/export const GATEWAY_VERSION = $2;/" "$releases/deploy/gateway/router.mjs"
  git -C "$releases" -c user.name=ci -c user.email=ci@localhost commit -q -a --allow-empty -m "CI release $1"
  git -C "$releases" tag "$1"
}
before=$(running_router)
[ -n "$before" ] || fail "the gateway router has no GATEWAY_VERSION"
case $this in tech-radar) next=99.0.0; after=99.0.1 ;; ea-hub) next=v99.0.0; after=v99.0.1 ;; esac
release "$next" $((before + 1))
site=$work/$this/instances/main

echo "== update the $this site from $previous to $next (router $before still running)"
case $this in
  tech-radar)
    echo RADAR_BUILD=1 >>"$site/.env" # no published image for the stand-in release: build it
    (cd "$work/$this" && bash selfhost/scripts/instances.sh update main "$next")
    ;;
  ea-hub)
    # No published image for the stand-in release: the installed one gets its name.
    image=$(sed -n "s/^EA_HUB_IMAGE=//p" "$site/.env" | tr -d "\047\042" | tail -n 1)
    docker tag "${image:-ghcr.io/e20e-tools/ea-hub-selfhost:latest}" "ghcr.io/e20e-tools/ea-hub-selfhost:${next#v}"
    (cd "$work/$this" && bash selfhost/scripts/instances.sh update main --version "$next" --yes)
    ;;
esac
[ "$(git -C "$site" describe --tags --exact-match)" = "$next" ] || fail "the site is not on $next"
check

echo "== update the server folder: the gateway takes router $((before + 1))"
if grep -q "gateway update\|gw_update" "$work/$this/selfhost/scripts/instances.sh"; then
  case $this in
    tech-radar) (cd "$work/$this" && bash selfhost/scripts/instances.sh gateway update "$next") ;;
    ea-hub) (cd "$work/$this" && bash selfhost/scripts/instances.sh gateway update --version "$next") ;;
  esac
else
  # $previous has no "gateway update" yet: the documented manual step.
  git -C "$work/$this" fetch -q --tags origin
  git -C "$work/$this" -c advice.detachedHead=false checkout -q "$next"
  (cd "$work/$this" && bash selfhost/scripts/instances.sh gateway join)
fi
[ "$(running_router)" = $((before + 1)) ] || fail "the gateway still runs router $(running_router)"
check

echo "== a second release, through this checkout's own \"gateway update\""
release "$after" $((before + 2))
case $this in
  tech-radar) (cd "$work/$this" && bash selfhost/scripts/instances.sh gateway update "$after") ;;
  ea-hub) (cd "$work/$this" && bash selfhost/scripts/instances.sh gateway update --version "$after") ;;
esac
[ "$(running_router)" = $((before + 2)) ] || fail "the gateway still runs router $(running_router)"
check

echo "== a restart from $other, which has the older router, keeps router $((before + 2))"
(cd "$work/$other" && bash selfhost/scripts/instances.sh gateway restart)
[ "$(running_router)" = $((before + 2)) ] || fail "an older router came back: $(running_router)"
check
echo "gateway upgrade with two apps: OK"
