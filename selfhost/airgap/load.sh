#!/usr/bin/env bash
# Tech Radar self-hosted: imports the images of an offline bundle.
#   ./load.sh                                    load into the local Docker (then ./setup.sh)
#   ./load.sh registry.internal:5000/tech-radar  also tag and push every image to an internal
#                                                registry (Kubernetes/OpenShift; see README.md)
set -euo pipefail
cd "$(dirname "$0")"
REGISTRY=${1:-}
NAME=$(basename "$PWD")
# The bundle's checksum file, when it was unpacked next to it.
if [ -f "../$NAME.tar.gz.sha256" ] && [ -f "../$NAME.tar.gz" ]; then
  (cd .. && sha256sum -c "$NAME.tar.gz.sha256") || { echo "[load] the bundle does not match its checksum" >&2; exit 1; }
fi
echo "[load] loading images (a few minutes)"
gunzip -c images/images.tar.gz | docker load
if [ -n "$REGISTRY" ]; then
  while read -r img; do
    [ -n "$img" ] || continue
    target="$REGISTRY/${img##*/}"
    echo "[load] $img -> $target"
    docker tag "$img" "$target"
    docker push "$target"
  done <images/list.txt
fi
echo "[load] done. Next: ./setup.sh (Docker Compose), or helm install with the README's values."
