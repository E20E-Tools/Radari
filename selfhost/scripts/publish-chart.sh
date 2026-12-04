#!/usr/bin/env bash
# Tech Radar: publishes a release's Helm chart, as the Publish workflow does.
#
#   selfhost/scripts/publish-chart.sh 0.1.11                 OCI chart + the Helm repository on gh-pages
#   selfhost/scripts/publish-chart.sh 0.1.11 --pages-only    only the Helm repository
#       [--chart FILE.tgz]                                   an already packaged chart
#
# The OCI push needs `helm registry login ghcr.io` (a token with write:packages); the gh-pages push
# uses git's own credentials, or GH_TOKEN when set (in the workflow).
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO=E20E-Tools/tech-radar-selfhost
URL=https://e20e-tools.github.io/tech-radar-selfhost
v="${1:?usage: publish-chart.sh X.Y.Z [--pages-only] [--chart FILE.tgz]}"
shift
pages_only=0 chart=""
while [ $# -gt 0 ]; do
  case "$1" in
    --pages-only) pages_only=1 ;;
    --chart) chart=$(cd "$(dirname "$2")" && pwd)/$(basename "$2"); shift ;;
    *) echo "unknown option $1" >&2; exit 1 ;;
  esac
  shift
done
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [ -z "$chart" ]; then
  # The chart exactly as tagged.
  git rev-parse -q --verify "refs/tags/$v" >/dev/null || { echo "no tag $v" >&2; exit 1; }
  git archive "refs/tags/$v" deploy/helm/tech-radar | tar -x -C "$work"
  helm package "$work/deploy/helm/tech-radar" -d "$work" >/dev/null
  chart="$work/tech-radar-$v.tgz"
fi
[ -f "$chart" ] || { echo "no chart file $chart" >&2; exit 1; }
[ "$pages_only" = 1 ] || helm push "$chart" oci://ghcr.io/e20e-tools/charts

remote="https://github.com/$REPO.git"
[ -z "${GH_TOKEN:-}" ] || remote="https://x-access-token:$GH_TOKEN@github.com/$REPO.git"
remote=${PAGES_REMOTE:-$remote} # a test repository
if git ls-remote --exit-code --heads "$remote" gh-pages >/dev/null 2>&1; then
  git clone -q --depth 1 --branch gh-pages "$remote" "$work/pages"
else
  git init -q -b gh-pages "$work/pages"
fi
mkdir -p "$work/pages/charts"
cp "$chart" "$work/pages/charts/"
touch "$work/pages/.nojekyll"
cat >"$work/pages/index.html" <<HTML
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Tech Radar Helm repository</title></head>
<body><h1>Tech Radar Helm repository</h1>
<pre>helm repo add tech-radar $URL
helm install tech-radar tech-radar/tech-radar -n tech-radar --create-namespace --set siteUrl=https://radar.example.com</pre>
<p><a href="https://github.com/$REPO/blob/main/docs/en/helm.md">Installation guide</a></p></body></html>
HTML
merge=()
[ ! -f "$work/pages/index.yaml" ] || merge=(--merge "$work/pages/index.yaml")
helm repo index "$work/pages" --url "$URL" "${merge[@]}"
cd "$work/pages"
git add -A
git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit -q -m "Helm chart $v"
for i in 1 2 3 4 5; do
  git push -q "$remote" HEAD:refs/heads/gh-pages && { echo "published $URL/index.yaml ($v)"; exit 0; }
  git pull -q --rebase "$remote" gh-pages || exit 1
  sleep $((i * 5))
done
exit 1
