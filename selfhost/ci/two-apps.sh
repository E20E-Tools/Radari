#!/bin/sh
# CI: two self-hosted apps on one server (the same file in Tech Radar and EA-Hub).
# The other app, at its latest release, is installed first and holds ports 80/443. Then this
# checkout's ./setup.sh must join the shared gateway next to it instead of failing with "port is
# already allocated": the other app keeps the server's bare address, this one gets its own name
# under it, both answer through the gateway, and a gateway restart keeps both.
#   sh selfhost/ci/two-apps.sh tech-radar|ea-hub      (the app of this checkout)
set -eu
this=${1:?usage: two-apps.sh tech-radar|ea-hub}
# A private address: each app's Caddy uses its own certificate authority (no Let's Encrypt in CI).
IP=10.20.30.40
BARE=10-20-30-40.sslip.io
GATEWAY=selfhost-gateway-gateway-1

repo_of() { case $1 in tech-radar) echo E20E-Tools/tech-radar-selfhost ;; ea-hub) echo E20E-Tools/ea-hub-selfhost ;; esac; }
prefix_of() { case $1 in tech-radar) echo radar ;; ea-hub) echo hub ;; esac; }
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
latest=$(git ls-remote --tags --refs "$url" | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1)
echo "== $other $latest alone on ports 80/443"
git clone -q "$url" "$work/$other"
git -C "$work/$other" -c advice.detachedHead=false checkout -q "$latest"
install "$other" "$work/$other"

echo "== this checkout ($this) joins"
# A server folder cloned from this checkout: instances.sh migrate clones it again from here.
git clone -q "$PWD" "$work/$this"
install "$this" "$work/$this"
docker ps --format '{{.Names}} {{.Ports}}' | grep -E '0\.0\.0\.0:(80|443)->' | tee /tmp/ports.txt
[ "$(grep -c . /tmp/ports.txt)" = 1 ] && grep -q "^$GATEWAY " /tmp/ports.txt || fail "only the shared gateway may publish ports 80/443"
check

echo "== a gateway restart from this app keeps both"
(cd "$work/$this" && bash selfhost/scripts/instances.sh gateway restart)
check
echo "two apps on one server: OK"
