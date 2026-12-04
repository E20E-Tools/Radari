#!/usr/bin/env bash
# Tech Radar self-hosted: builds an offline (air-gapped) installation bundle for one CPU architecture:
#   selfhost/airgap/build-bundle.sh <version> <amd64|arm64> [output-dir]
# The bundle (tech-radar-airgap-<version>-<arch>.tar.gz) holds every container image, the Helm
# chart, the Docker Compose files and scripts, and load.sh to import the images on a machine
# without internet access (or push them to an internal registry).
set -euo pipefail
cd "$(dirname "$0")/../.."
VERSION=${1:?usage: build-bundle.sh <version> <amd64|arm64> [output-dir]}
ARCH=${2:?arch: amd64 or arm64}
case "$ARCH" in amd64 | arm64) ;; *) echo "arch: amd64 or arm64" >&2; exit 2 ;; esac
OUT=${3:-dist}
NAME="tech-radar-airgap-${VERSION}-${ARCH}"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
WORK="$TMP/$NAME"
mkdir -p "$WORK/images" "$OUT"

# Every image the compose file and the Helm chart use (the chart's backup jobs use the postgres
# image; postgres:17 is the OpenShift default).
IMAGES=(
  "${RADAR_IMAGE:-ghcr.io/e20e-tools/tech-radar-selfhost}:${VERSION}"
  "postgres:17-alpine"
  "postgres:17"
  "caddy:2.11-alpine"
)
# A registry can drop a connection now and then: retry each pull a few times.
for img in "${IMAGES[@]}"; do
  echo "[bundle] pulling $img ($ARCH)"
  for try in 1 2 3 4 5 6; do
    docker pull -q --platform "linux/$ARCH" "$img" >/dev/null && break
    [ "$try" -lt 6 ] || { echo "[bundle] could not pull $img" >&2; exit 1; }
    echo "[bundle] pull failed, retrying in $((try * 10))s"
    sleep $((try * 10))
  done
done
echo "[bundle] saving images"
docker save --platform "linux/$ARCH" "${IMAGES[@]}" | gzip -1 >"$WORK/images/images.tar.gz"
printf '%s\n' "${IMAGES[@]}" >"$WORK/images/list.txt"

echo "[bundle] chart and files"
helm package deploy/helm/tech-radar --version "$VERSION" --app-version "$VERSION" -d "$WORK" >/dev/null
[ -f "$WORK/tech-radar-$VERSION.tgz" ] || { echo "[bundle] helm did not write the chart" >&2; exit 1; }
cp docker-compose.yml selfhost.env.example setup.sh update.sh "$WORK/"
mkdir -p "$WORK/deploy" "$WORK/selfhost/scripts"
cp -R deploy/compose "$WORK/deploy/" # same paths as in the repository
cp -R selfhost/backup "$WORK/selfhost/"
cp selfhost/scripts/pg-major-upgrade.sh selfhost/scripts/rotate-secrets.sh \
  selfhost/scripts/instances.sh selfhost/scripts/mount-offsite.sh "$WORK/selfhost/scripts/"
cp selfhost/airgap/load.sh "$WORK/"
cp docs/en/airgap.md "$WORK/README.md"
sed -i "s#^RADAR_VERSION=.*#RADAR_VERSION=${VERSION}#" "$WORK/selfhost.env.example"
if [ -n "${RADAR_IMAGE:-}" ]; then
  sed -i "s#^\# RADAR_IMAGE=.*#RADAR_IMAGE=${RADAR_IMAGE}#" "$WORK/selfhost.env.example"
fi
echo "$VERSION $ARCH $(date -u +%FT%TZ)" >"$WORK/BUNDLE"

tar -C "$TMP" -czf "$OUT/$NAME.tar.gz" "$NAME"
(cd "$OUT" && sha256sum "$NAME.tar.gz" >"$NAME.tar.gz.sha256")
echo "[bundle] $OUT/$NAME.tar.gz ($(du -h "$OUT/$NAME.tar.gz" | cut -f1))"
