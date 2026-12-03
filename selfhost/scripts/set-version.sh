#!/bin/sh
# Tech Radar self-hosted: sets the release version in the files that name it, before tagging.
#   selfhost/scripts/set-version.sh 1.2.0
set -eu
cd "$(dirname "$0")/../.."
v="${1:-}"
echo "$v" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$' || { echo "usage: set-version.sh X.Y.Z" >&2; exit 1; }
printf '%s\n' "$v" >selfhost/VERSION
tmp=$(mktemp)
sed "s/^RADAR_VERSION=.*/RADAR_VERSION=$v/" selfhost.env.example >"$tmp" && cat "$tmp" >selfhost.env.example
rm -f "$tmp"
chart=deploy/helm/tech-radar/Chart.yaml
sed -e "s/^version: .*/version: $v/" -e "s/^appVersion: .*/appVersion: \"$v\"/" "$chart" >"$tmp" && cat "$tmp" >"$chart"
rm -f "$tmp"
echo "version $v: now commit, then: git tag $v && git push origin $v"
