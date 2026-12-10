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
REPO=E20E-Tools/Radari
URL=https://e20e-tools.github.io/Radari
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
# A signed chart: its provenance file next to it, and the public key Artifact Hub's signKey names.
[ ! -f "$chart.prov" ] || cp "$chart.prov" "$work/pages/charts/"
key="$(dirname "$chart")/pgp-public-key.asc"
[ ! -f "$key" ] || cp "$key" "$work/pages/pgp-public-key.asc"
touch "$work/pages/.nojekyll"
# Artifact Hub repository metadata, once the repository is registered there (repositoryID set).
if grep -Eq '^repositoryID: [0-9a-f-]{36}$' deploy/helm/artifacthub-repo.yml; then
  cp deploy/helm/artifacthub-repo.yml "$work/pages/artifacthub-repo.yml"
fi
sh selfhost/docs-site/pages-index.sh >"$work/pages/index.html"
merge=()
[ ! -f "$work/pages/index.yaml" ] || merge=(--merge "$work/pages/index.yaml")
helm repo index "$work/pages" --url "$URL" "${merge[@]}"
# Entries merged from before the rename to Radari still name the old path, which no longer serves files.
sed -i 's#https://e20e-tools.github.io/tech-radar-selfhost/#https://e20e-tools.github.io/Radari/#g' "$work/pages/index.yaml"
cd "$work/pages"
# Set in the clone, not only for the commit: the retry below rebases, which commits again.
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
git commit -q -m "Helm chart $v"
for i in 1 2 3 4 5; do
  git push -q "$remote" HEAD:refs/heads/gh-pages && { echo "published $URL/index.yaml ($v)"; exit 0; }
  git pull -q --rebase "$remote" gh-pages || exit 1
  sleep $((i * 5))
done
exit 1
