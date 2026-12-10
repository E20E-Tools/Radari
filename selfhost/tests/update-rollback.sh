#!/bin/sh
# Run the real updater with a disposable installation and controlled Compose failures.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$root/update.sh" "$work/update.sh"
cd "$work"
export TRACE="$work/trace"
export PATH="$work:$PATH"
cat >docker <<'MOCK'
#!/bin/sh
set -eu
echo "$*" >>"$TRACE"
case "$*" in
  'compose ps -q app') echo container ;;
  "inspect -f {{.Image}} container") echo sha256:original ;;
  "inspect -f {{.Config.Image}} container") echo fixture:latest ;;
  *'once pre-update') echo radar-fixture.tar ;;
  *'once restore-test radar-fixture.tar') [ "$CASE" != verify ] ;;
  'compose up -d db backup app') [ "$CASE" != start ] && [ "$CASE" != restore ] ;;
  'compose exec -T app node '*)
    if [ "$CASE" = health ] && ! grep -q 'once restore radar-fixture.tar' "$TRACE"; then exit 1; fi ;;
  'inspect -f {{.RestartCount}} container') echo 3 ;;
  *'once restore radar-fixture.tar') [ "$CASE" != restore ] ;;
esac
MOCK
chmod +x docker
for CASE in success verify start health restore; do
  export CASE
  echo RADAR_VERSION=latest >.env
  : >"$TRACE"
  if sh update.sh --yes latest; then test "$CASE" = success; else test "$CASE" != success; fi
  grep -q '^image tag sha256:original radar-update-local:' "$TRACE"
  grep -q 'once restore-test radar-fixture.tar' "$TRACE"
  if [ "$CASE" = verify ]; then
    ! grep -q '^compose up -d db backup app$' "$TRACE" || exit 1
    ! grep -q 'once restore radar-fixture.tar' "$TRACE" || exit 1
    grep -q '^compose up -d --no-build --pull never app cron caddy$' "$TRACE"
    grep -q '^RADAR_VERSION=latest$' .env
  elif [ "$CASE" = success ]; then
    ! grep -q 'once restore radar-fixture.tar' "$TRACE" || exit 1
  else
    grep -q 'once restore radar-fixture.tar' "$TRACE"
    grep -q '^image tag radar-update-local:.* fixture:latest$' "$TRACE"
    if [ "$CASE" = restore ]; then
      test "$(tail -n 1 "$TRACE")" = 'compose exec -T backup sh /opt/backup.sh once restore radar-fixture.tar'
    else
      grep -q '^compose up -d --no-deps --no-build --pull never cron caddy$' "$TRACE"
    fi
  fi
done
echo 'Five update scenarios passed.'
