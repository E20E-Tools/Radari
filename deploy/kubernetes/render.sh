#!/usr/bin/env bash
# Regenerates deploy/kubernetes/tech-radar.yaml from the Helm chart (set-version.sh runs it, and CI
# checks the file is current). The plain manifests expect a Secret you create yourself from
# secret.example.yaml, so no secret value is ever written into this repository.
set -euo pipefail
cd "$(dirname "$0")/../.."
{
  echo "# GENERATED from deploy/helm/tech-radar by deploy/kubernetes/render.sh: do not edit by hand."
  echo "# Apply:  kubectl apply -f deploy/kubernetes/namespace.yaml"
  echo "#         kubectl apply -f my-secret.yaml        (a copy of secret.example.yaml with your values)"
  echo "#         kubectl apply -n tech-radar -f deploy/kubernetes/tech-radar.yaml   (resources carry no namespace: use -n)"
  echo "# Then edit SITE_URL and the Ingress host below, or better: use Helm (docs/en/helm.md)."
  helm template tech-radar deploy/helm/tech-radar --skip-tests \
    --namespace tech-radar \
    --set siteUrl=http://tech-radar.local \
    --set ingress.enabled=true --set ingress.host=tech-radar.local \
    --set secrets.create=false --set secrets.existingSecret=tech-radar \
    --set backup.beforeUpgrade=false |
    # Helm 3 and 4 differ only in blank lines before "---": drop them so both give the same file.
    awk '/^[[:space:]]*$/ { blank = blank $0 "\n"; next } /^---/ { blank = "" } { printf "%s", blank; blank = ""; print }'
} >deploy/kubernetes/tech-radar.yaml
echo "wrote deploy/kubernetes/tech-radar.yaml"
