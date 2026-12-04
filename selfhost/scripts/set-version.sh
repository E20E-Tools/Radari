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
sed -e "s/^version: .*/version: $v/" -e "s/^appVersion: .*/appVersion: \"$v\"/" \
  -e "s#tech-radar-selfhost:[0-9][0-9A-Za-z.-]*\$#tech-radar-selfhost:$v#" "$chart" >"$tmp" && cat "$tmp" >"$chart"
rm -f "$tmp"
# The cloud templates' default image (azuredeploy.json is main.bicep compiled; CI compares them
# without the build metadata).
for f in deploy/cloud/aws/tech-radar.cfn.yaml deploy/cloud/azure/main.bicep deploy/cloud/azure/azuredeploy.json; do
  sed "s#tech-radar-selfhost:[0-9][0-9]*\.[0-9][0-9A-Za-z.-]*#tech-radar-selfhost:$v#" "$f" >"$tmp" && cat "$tmp" >"$f"
done
sed "/^variable \"image_tag\"/,/^}/s/default = \"[^\"]*\"/default = \"$v\"/" deploy/cloud/gcp/main.tf >"$tmp" && cat "$tmp" >deploy/cloud/gcp/main.tf
# The operator bundle (OLM): its version, name and the operator image.
csv=deploy/operator/bundle/manifests/tech-radar.clusterserviceversion.yaml
sed -e "s/^  name: tech-radar\.v.*/  name: tech-radar.v$v/" -e "s/^  version: [0-9].*/  version: $v/" \
  -e "s#tech-radar-operator:[0-9][0-9A-Za-z.-]*\$#tech-radar-operator:$v#" "$csv" >"$tmp" && cat "$tmp" >"$csv"
# The GitOps examples pin the chart version.
for f in deploy/gitops/argocd/*.yaml deploy/gitops/fleet/*/fleet.yaml; do
  sed -e "s/^\( *targetRevision: \)[0-9][0-9A-Za-z.-]*\( #.*\)\$/\1$v\2/" \
    -e "s/^\(  version: \)[0-9][0-9A-Za-z.-]*\$/\1$v/" "$f" >"$tmp" && cat "$tmp" >"$f"
done
rm -f "$tmp"
# The plain Kubernetes manifests carry the version too.
if command -v helm >/dev/null 2>&1; then bash deploy/kubernetes/render.sh; else echo "helm not found: run deploy/kubernetes/render.sh before committing" >&2; fi
echo "version $v: now commit, then: git tag $v && git push origin $v"
