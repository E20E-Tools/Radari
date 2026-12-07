#!/bin/sh
# Checks that the shared gateway files of this app are the same as in the other self-hosted apps
# (Tech Radar, EA-Hub, APM, ...). They are copied byte for byte into every app: a copy changed in
# one app only would make that app's gateway behave differently on a server it shares with the
# others. Run by CI:
#   sh deploy/gateway/check-shared.sh
# For each other app (its main branch on GitHub; a private or unreachable app is skipped):
#   same GATEWAY_VERSION (router.mjs) but different files -> error: a shared file was changed
#     without raising GATEWAY_VERSION (raise it, then copy the files to every app);
#   that app has a newer GATEWAY_VERSION -> warning: copy its files here;
#   this app has the newer one -> notice: copy these files to that app.
set -eu
cd "$(dirname "$0")"
FILES="selfhost-gateway.sh router.mjs router.d.mts check-shared.sh"
APPS="E20E-Tools/tech-radar-selfhost E20E-Tools/ea-hub-selfhost E20E-Tools/apm-selfhost"
here=$(git config --get remote.origin.url 2>/dev/null | sed -e 's#\.git$##' -e 's#.*github\.com[:/]##' || true)

version() { sed -n 's/^export const GATEWAY_VERSION = \([0-9][0-9]*\);.*/\1/p' "$1"; }
sum() { sha256sum "$1" | cut -d' ' -f1; }

for f in $FILES; do [ -f "$f" ] || { echo "::error::deploy/gateway/$f is missing"; exit 1; }; done
ours=$(version router.mjs)
[ -n "$ours" ] || { echo "::error::router.mjs has no GATEWAY_VERSION"; exit 1; }
echo "this app: GATEWAY_VERSION $ours"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
status=0
for app in $APPS; do
  [ "$app" = "${GITHUB_REPOSITORY:-$here}" ] && continue
  base="https://raw.githubusercontent.com/$app/main/deploy/gateway"
  if ! curl -fsS --max-time 20 -o "$tmp/router.mjs" "$base/router.mjs" 2>/dev/null; then
    echo "$app: not readable (private or not reachable), skipped"
    continue
  fi
  theirs=$(version "$tmp/router.mjs")
  if [ -z "$theirs" ]; then
    echo "$app: no shared gateway yet, skipped"
  elif [ "$theirs" -gt "$ours" ]; then
    echo "::warning::$app has a newer shared gateway (GATEWAY_VERSION $theirs, here $ours): copy its deploy/gateway files here"
  elif [ "$theirs" -lt "$ours" ]; then
    echo "::notice::this app has a newer shared gateway than $app ($ours, there $theirs): copy these files there"
  else
    same=1
    for f in $FILES; do
      if ! curl -fsS --max-time 20 -o "$tmp/$f" "$base/$f" 2>/dev/null; then
        echo "$app: no $f yet, skipped"
        continue
      fi
      if [ "$(sum "$f")" != "$(sum "$tmp/$f")" ]; then
        echo "::error file=deploy/gateway/$f::$f differs from $app with the same GATEWAY_VERSION $ours: shared files change only together with a higher GATEWAY_VERSION in router.mjs, and are then copied to every app"
        status=1; same=0
      fi
    done
    [ "$same" = 0 ] || echo "$app: same files (GATEWAY_VERSION $ours)"
  fi
done
exit "$status"
