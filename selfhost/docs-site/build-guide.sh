#!/usr/bin/env bash
# Tech Radar self-hosted: builds the whole deployment guide as one PDF and one Word file, from the
# English guides in the docs site's order. The docs workflow puts them on the docs site
# (Tech-Radar-Deployment-Guide.pdf / .docx); they are not kept in git.
# Build them before mkdocs: the site links to them.
#
#   selfhost/docs-site/build-guide.sh [OUT_DIR]      default: docs/en (git ignores the two files)
#
# Needs pandoc 3 and WeasyPrint (pip install weasyprint).
set -euo pipefail
cd "$(dirname "$0")/../.."
out=${1:-docs/en}
mkdir -p "$out"

files=(
  docs/en/index.md
  docs/en/platforms.md
  docs/en/install.md
  docs/en/multiple-sites.md
  docs/en/coolify.md
  docs/en/helm.md
  docs/en/cloud.md
  docs/en/gitops.md
  docs/en/airgap.md
  docs/en/operator.md
  docs/en/backups.md
  docs/en/updating.md
  docs/en/troubleshooting.md
  docs/en/known-limits.md
  docs/en/architecture.md
)
version=$(cat selfhost/VERSION)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# The guide's own download links mean nothing inside the guide.
for f in "${files[@]}"; do
  # Links outside docs/en point to GitHub; images there are read from this checkout.
  python3 selfhost/docs-site/hooks.py "$f" | grep -v 'Tech-Radar-Deployment-Guide' >"$work/$(basename "$f")"
  printf '\n' >>"$work/$(basename "$f")"
done
parts=()
for f in "${files[@]}"; do parts+=("$work/$(basename "$f")"); done
common=(--from gfm --toc --toc-depth=2 --resource-path=docs/en
  --metadata "title=Tech Radar self-hosted: deployment guide"
  --metadata "subtitle=Version $version. Docker, Kubernetes, Rancher, OpenShift, AWS, Azure and Google Cloud")
pandoc "${common[@]}" -o "$out/Tech-Radar-Deployment-Guide.docx" "${parts[@]}"
pandoc "${common[@]}" --standalone --embed-resources --css selfhost/docs-site/guide.css \
  -o "$work/guide.html" "${parts[@]}"
weasyprint "$work/guide.html" "$out/Tech-Radar-Deployment-Guide.pdf"
ls -l "$out"/Tech-Radar-Deployment-Guide.*
