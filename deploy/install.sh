#!/usr/bin/env bash
# Tech Radar installer: one command for every place Tech Radar runs. It checks (and installs) what
# is needed, asks only what that platform needs, installs Tech Radar, and on a later run finds the
# installation and updates it instead.
#
#   Own server (Docker):   curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.sh | sudo bash
#   Kubernetes / Rancher:  curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.sh | bash -s -- --target kubernetes
#   OpenShift:             curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.sh | bash -s -- --target openshift
#   AWS / Azure / Google:  … | bash -s -- --target aws (or azure, gcp), best from the provider's Cloud Shell
#
# Options:
#   --target T        docker | kubernetes | rancher | openshift | aws | azure | gcp (asked when
#                     not given; the cloud targets create billable resources after you confirm)
#   --address A       the site's domain (or the server's IP on Docker)
#   --namespace N     Kubernetes namespace (default tech-radar)
#   --release R       Helm release name (default tech-radar)
#   --version V       a release such as 0.1.10 (default: the newest)
#   --dir D           Docker: the installation folder (default /opt/tech-radar)
#   --from F          install from a downloaded copy of this repository (a git clone) instead of
#                     downloading the release
#   --set K=V         Helm: an extra chart value (repeatable), e.g. --set storage.size=20Gi
#   --no-firewall     Docker: leave the server's firewall as it is
#   --uninstall       remove Tech Radar; its data stays (database, uploads, backups), so installing
#                     again picks it up
#   --purge           with --uninstall: delete the data too (Docker: the backups are copied out
#                     first). Cannot be undone.
#   --yes, -y         no questions: the defaults and the options above
#   --check           show what would happen, change nothing
#   -h, --help        this help
#
# Every answer can also come from the environment: RADAR_TARGET, RADAR_ADDRESS, RADAR_NAMESPACE,
# RADAR_RELEASE, RADAR_VERSION, RADAR_DIR, RADAR_FROM, RADAR_YES=1. Cloud targets: RADAR_STACK
# (AWS), RADAR_RESOURCE_GROUP, RADAR_APP_NAME (Azure), RADAR_PROJECT, RADAR_REGION (Google Cloud);
# for a private image RADAR_REGISTRY_CREDENTIALS_ARN (AWS) or RADAR_REGISTRY_USER and
# RADAR_REGISTRY_PASSWORD (Azure).
set -euo pipefail

REPO=E20E-Tools/tech-radar-selfhost
CHART=oci://ghcr.io/e20e-tools/charts/tech-radar
HELM_VERSION=v3.22.1    # installed into ~/.local/bin when helm is missing
KUBECTL_VERSION=v1.37.3 # same for kubectl

TARGET=${RADAR_TARGET:-}
ADDRESS=${RADAR_ADDRESS:-}
NAMESPACE=${RADAR_NAMESPACE:-}
RELEASE=${RADAR_RELEASE:-tech-radar}
VERSION=${RADAR_VERSION:-}
DIR=${RADAR_DIR:-/opt/tech-radar}
YES=${RADAR_YES:-0}
FROM=${RADAR_FROM:-}
# Docker Compose reads RADAR_VERSION from the environment before .env: it must not reach the
# installation's commands (an update or a rollback would start the wrong image).
unset RADAR_VERSION
CHECK=0
NO_FIREWALL=0
UNINSTALL=0
PURGE=0
EXTRA=()

bold() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
info() { printf '  %s\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
fail() { printf '\n\033[31mx %s\033[0m\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET=${2:?--target needs docker, kubernetes, rancher, openshift, aws, azure or gcp}; shift ;;
    --address) ADDRESS=${2:?--address needs a domain or IP}; shift ;;
    --namespace) NAMESPACE=${2:?--namespace needs a name}; shift ;;
    --release) RELEASE=${2:?--release needs a name}; shift ;;
    --version) VERSION=${2:?--version needs a release such as 0.1.10}; shift ;;
    --dir) DIR=${2:?--dir needs a folder}; shift ;;
    --from) FROM=${2:?--from needs a folder}; shift ;;
    --set) EXTRA+=(--set "${2:?--set needs key=value}"); shift ;;
    --no-firewall) NO_FIREWALL=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --purge) PURGE=1 ;;
    --yes|-y) YES=1 ;;
    --check) CHECK=1 ;;
    -h|--help) sed -n '2,35p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//' || true; exit 0 ;;
    *) fail "Unknown option: $1 (see --help)" ;;
  esac
  shift
done
[ "$PURGE" = 0 ] || [ "$UNINSTALL" = 1 ] || fail "--purge goes with --uninstall."

# Questions come from the terminal even when this script is piped from curl.
TTY=""
if [ -r /dev/tty ] && [ -w /dev/tty ] && (exec </dev/tty) 2>/dev/null; then TTY=/dev/tty; fi
[ -n "$TTY" ] || YES=1

ask() { # ask VAR "question" default — the default when --yes or no terminal
  local __var=$1 __q=$2 __def=${3:-} __a=""
  if [ "$YES" = 1 ]; then printf -v "$__var" '%s' "$__def"; return; fi
  if [ -n "$__def" ]; then printf '  %s [%s]: ' "$__q" "$__def" >"$TTY"; else printf '  %s: ' "$__q" >"$TTY"; fi
  read -r __a <"$TTY" || true
  printf -v "$__var" '%s' "${__a:-$__def}"
}
confirm() { # confirm "question" (default yes)
  [ "$YES" = 1 ] && return 0
  local a; printf '  %s [Y/n] ' "$1" >"$TTY"; read -r a <"$TTY" || a=""
  case "$a" in [nN]*) return 1 ;; *) return 0 ;; esac
}
confirm_removal() { # confirm_removal "what goes" — --purge asks to type "delete"
  bold "Remove Tech Radar"
  local line
  while IFS= read -r line; do info "- $line"; done <<<"$1"
  [ "$CHECK" = 1 ] && return 0
  [ "$YES" = 1 ] && return 0
  if [ "$PURGE" = 1 ]; then
    local a; printf '  The data is deleted for good. Type delete to go on: ' >"$TTY"; read -r a <"$TTY" || a=""
    [ "$a" = delete ] || fail "Stopped: nothing was removed."
  else confirm "Remove it?" || fail "Stopped: nothing was removed."; fi
}
run() { # run a command, or only show it with --check
  if [ "$CHECK" = 1 ]; then info "would run: $*"; else "$@"; fi
}
have() { command -v "$1" >/dev/null 2>&1; }

printf '\033[1mTech Radar installer\033[0m\n'
[ "$CHECK" = 1 ] && info "Check mode: nothing will be changed."
have curl || fail "curl is needed: install it (apt install curl, dnf install curl), then run this again."

# ---------------------------------------------------------------- which release
newest_release() { # the GitHub API, else the repository's tags (the API limits anonymous calls)
  local v
  # The newest published release, pre-releases included (releases/latest skips those: 0.1.x).
  v=$(curl -fsSL -m 20 "https://api.github.com/repos/$REPO/releases?per_page=1" 2>/dev/null |
    sed -n 's/.*"tag_name": *"v\{0,1\}\([0-9][0-9.]*\)".*/\1/p' | head -n 1) || true
  if [ -z "$v" ] && have git; then
    v=$(git ls-remote --tags --refs "https://github.com/$REPO.git" 2>/dev/null |
      sed -n 's#.*refs/tags/v\{0,1\}\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$#\1#p' | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1) || true
  fi
  printf '%s' "$v"
}
if [ -n "$FROM" ]; then
  FROM=$(cd "$FROM" && pwd) || fail "--from: no such folder"
  [ -f "$FROM/deploy/helm/tech-radar/Chart.yaml" ] || fail "--from $FROM is not a copy of Tech Radar self-host."
  VERSION=$(sed -n 's/^version: *//p' "$FROM/deploy/helm/tech-radar/Chart.yaml")
  info "Tech Radar $VERSION from $FROM"
else
  if [ -z "$VERSION" ]; then
    VERSION=$(newest_release)
    [ -n "$VERSION" ] || fail "Could not read the newest release from GitHub: give one with --version 0.1.10."
  fi
  VERSION=${VERSION#v}
  info "Tech Radar $VERSION"
fi
# Release tags have no leading v (0.1.10).
TAG=$VERSION
version_ge() { # version_ge A B: A >= B
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -t. -k1,1n -k2,2n -k3,3n | head -n 1)" = "$2" ]
}
MIN_VERSION=0.1.10 # the first release whose prepare-server.sh and setup wizards this installer drives

# ---------------------------------------------------------------- where
if [ -z "$TARGET" ]; then
  # A guess for the default: a reachable cluster, else this server.
  guess=docker
  if have kubectl && kubectl version --request-timeout=5s >/dev/null 2>&1; then guess=kubernetes; fi
  if [ "$YES" = 1 ]; then TARGET=$guess
  else
    bold "Where should Tech Radar run?"
    info "1) docker      this server (Docker Compose, HTTPS included)"
    info "2) kubernetes  the cluster kubectl points to (also Rancher clusters)"
    info "3) openshift   an OpenShift / OKD cluster"
    info "4) aws         AWS ECS on Fargate (CloudFormation)"
    info "5) azure       Azure Container Apps"
    info "6) gcp         Google Cloud Run (Terraform)"
    ask TARGET "Choice" "$guess"
  fi
fi
case "$TARGET" in
  1|docker|compose|server) TARGET=docker ;;
  2|kubernetes|k8s|helm) TARGET=kubernetes ;;
  rancher) TARGET=rancher ;;
  3|openshift|okd) TARGET=openshift ;;
  4|aws|ecs) TARGET=aws ;;
  5|azure|aca) TARGET=azure ;;
  6|gcp|google|cloudrun) TARGET=gcp ;;
  *) fail "Unknown target: $TARGET (docker, kubernetes, rancher, openshift, aws, azure or gcp)" ;;
esac

# ================================================================ Docker (own server)
as_root() {
  if [ "$(id -u)" -eq 0 ]; then "$@"
  elif have sudo; then sudo -E "$@"
  else fail "Run as root: curl … | sudo bash"; fi
}
in_dir() { (cd "$DIR" && "$@"); }
docker_target() {
  if [ "$UNINSTALL" = 1 ]; then
    if [ ! -f "$DIR/.env" ] && ls "$DIR"/instances/*/.env >/dev/null 2>&1; then
      fail "Several sites run in $DIR: remove each with $DIR/selfhost/scripts/instances.sh remove <name>."
    fi
    [ -f "$DIR/.env" ] || fail "No Tech Radar installation in $DIR (another folder: --dir)."
    local keep
    keep="$DIR-backups-$(date +%Y%m%d-%H%M)"
    if [ "$PURGE" = 1 ]; then
      confirm_removal "Tech Radar's containers and scheduled tasks in $DIR
Its data: the database, the uploaded files, the certificates and the folder $DIR
A last backup is taken, and every backup is copied to $keep first"
    else
      confirm_removal "Tech Radar's containers and scheduled tasks in $DIR
Kept: the data and the backups (Docker volumes) and $DIR; installing again picks them up"
    fi
    # The schedule this installation added (automatic updates).
    run as_root sh "$DIR/update.sh" --auto off </dev/null >/dev/null 2>&1 || true
    if [ "$PURGE" = 1 ]; then
      run in_dir as_root docker compose exec -T backup sh /opt/backup.sh once backup </dev/null ||
        warn "No last backup (the backup service is not running): the existing ones are kept."
      # The backups live in a Docker volume: copy them out before it is deleted (a one-off
      # container, so this works after a plain --uninstall too).
      run as_root mkdir -p "$keep"
      run in_dir as_root docker compose run --rm --no-deps -T --entrypoint sh -v "$keep:/out" backup \
        -c 'cp -a /backups/. /out/' </dev/null ||
        fail "The backups could not be copied to $keep: nothing was removed."
      run in_dir as_root docker compose down -v --remove-orphans </dev/null
      run as_root rm -rf "$DIR"
      [ "$CHECK" = 1 ] || ok "Tech Radar and its data are removed. The backups are in $keep."
    else
      run in_dir as_root docker compose down --remove-orphans </dev/null
      [ "$CHECK" = 1 ] || ok "Tech Radar is removed; its data and backups stay in the Docker volumes and $DIR. Delete them too: --uninstall --purge"
    fi
    return
  fi
  # Already installed: update it (backup first, back to the previous version if it fails).
  if [ -f "$DIR/.env" ] && [ -f "$DIR/update.sh" ]; then
    bold "Tech Radar is installed in $DIR: updating it"
    if [ "$CHECK" = 1 ]; then
      if [ -n "$FROM" ]; then :
      elif grep -- '--check' "$DIR/update.sh" >/dev/null 2>&1; then as_root sh "$DIR/update.sh" --check "$TAG" </dev/null
      else info "would run: $DIR/update.sh --yes $TAG"; fi
      return
    fi
    if [ -n "$FROM" ]; then
      info "Installed from a local copy: update it with $DIR/update.sh."
    else
      # The installed update.sh (also of older releases) takes the version as its argument.
      as_root sh "$DIR/update.sh" --yes "$TAG" </dev/null
    fi
    # Running again after --uninstall (which keeps everything but the containers): start it.
    if [ -z "$(in_dir as_root docker compose ps -q 2>/dev/null </dev/null)" ]; then
      info "Starting Tech Radar again with its data"
      in_dir as_root docker compose up -d --remove-orphans </dev/null
      ok "Tech Radar is running again."
    fi
    return
  fi
  if ls "$DIR"/instances/*/.env >/dev/null 2>&1; then
    bold "Several sites run in $DIR: updating each one"
    local d
    for d in "$DIR"/instances/*/; do
      [ -f "$d.env" ] || continue
      run as_root sh "$DIR/selfhost/scripts/instances.sh" update "$(basename "$d")" </dev/null
    done
    return
  fi
  # New installation: prepare the server (Docker, firewall, swap, …), download this release,
  # then the setup wizard (address, database password) starts Tech Radar.
  bold "New installation on this server"
  # The wizard reads these: no questions with --yes, and the address given here.
  export RADAR_YES=$YES RADAR_ADDRESS=$ADDRESS
  local args=(--dir "$DIR")
  [ "$CHECK" = 1 ] && args+=(--check)
  [ "$YES" = 1 ] && args+=(--yes)
  [ "$NO_FIREWALL" = 1 ] && args+=(--no-firewall)
  local tty_in=/dev/null
  [ -n "$TTY" ] && tty_in=$TTY
  if [ -n "$FROM" ]; then
    # A local copy: prepare the server only, then put the copy in place and run its wizard.
    as_root bash "$FROM/prepare-server.sh" "${args[@]}" --no-clone
    [ "$CHECK" = 1 ] && return
    if [ ! -d "$DIR" ] || [ -z "$(ls -A "$DIR" 2>/dev/null)" ]; then
      info "Copying $FROM to $DIR"
      as_root mkdir -p "$DIR"
      as_root cp -a "$FROM/." "$DIR/"
    fi
    in_dir as_root sh ./setup.sh <"$tty_in"
    return
  fi
  version_ge "$VERSION" "$MIN_VERSION" ||
    fail "Tech Radar $VERSION is older than this installer ($MIN_VERSION or newer): give a newer --version, or install $VERSION by hand (docs/en/install.md)."
  local prep
  prep=$(mktemp)
  curl -fsSL "https://raw.githubusercontent.com/$REPO/$TAG/prepare-server.sh" -o "$prep" ||
    fail "Could not download prepare-server.sh of $TAG."
  args+=(--version "$TAG")
  [ "$CHECK" = 1 ] || args+=(--setup)
  as_root bash "$prep" "${args[@]}" <"$tty_in"
  rm -f "$prep"
}

# ================================================================ Kubernetes / Rancher
TOOLS=${RADAR_TOOLS_DIR:-$HOME/.local/bin}
platform() {
  local os arch
  case "$(uname -s)" in Linux) os=linux ;; Darwin) os=darwin ;; *) fail "Unsupported system $(uname -s): install kubectl and helm yourself." ;; esac
  case "$(uname -m)" in x86_64|amd64) arch=amd64 ;; aarch64|arm64) arch=arm64 ;; *) fail "Unsupported CPU $(uname -m): install kubectl and helm yourself." ;; esac
  printf '%s %s' "$os" "$arch"
}
sha256_of() { if have sha256sum; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
install_tool() { # install_tool kubectl|helm — into $TOOLS, checked against the published checksum
  local name=$1 os arch tmp want got
  read -r os arch <<<"$(platform)"
  tmp=$(mktemp -d)
  info "Installing $name into $TOOLS"
  if [ "$name" = kubectl ]; then
    curl -fsSL -o "$tmp/kubectl" "https://dl.k8s.io/release/$KUBECTL_VERSION/bin/$os/$arch/kubectl"
    want=$(curl -fsSL "https://dl.k8s.io/release/$KUBECTL_VERSION/bin/$os/$arch/kubectl.sha256")
    got=$(sha256_of "$tmp/kubectl")
  else
    local f="helm-$HELM_VERSION-$os-$arch.tar.gz"
    curl -fsSL -o "$tmp/$f" "https://get.helm.sh/$f"
    want=$(curl -fsSL "https://get.helm.sh/$f.sha256sum" | cut -d' ' -f1)
    got=$(sha256_of "$tmp/$f")
    tar -xzf "$tmp/$f" -C "$tmp" "$os-$arch/helm"
    mv "$tmp/$os-$arch/helm" "$tmp/helm"
  fi
  [ -n "$want" ] && [ "$want" = "$got" ] || { rm -rf "$tmp"; fail "$name: the download does not match its checksum."; }
  mkdir -p "$TOOLS"
  install -m 0755 "$tmp/$name" "$TOOLS/$name"
  rm -rf "$tmp"
  ok "$name installed ($TOOLS/$name)"
}

kubernetes_target() {
  # The published chart of this release, or the chart of a local copy (--from).
  local CHART_REF
  if [ -n "$FROM" ]; then CHART_REF=("$FROM/deploy/helm/tech-radar"); else CHART_REF=("$CHART" --version "$VERSION"); fi
  bold "1. Tools"
  case ":$PATH:" in *":$TOOLS:"*) ;; *) PATH="$TOOLS:$PATH" ;; esac
  local t
  for t in kubectl helm; do
    if have "$t"; then ok "$t found"
    elif [ "$CHECK" = 1 ]; then info "would install $t into $TOOLS"
    else install_tool "$t"; fi
  done
  if have helm && ! helm upgrade --help 2>/dev/null | grep -- --reset-then-reuse-values >/dev/null; then
    fail "This helm is too old (needs 3.14 or newer): update it, or remove it so the installer installs $HELM_VERSION."
  fi
  [ "$CHECK" = 1 ] && ! have kubectl && { info "Check finished (kubectl not installed yet)."; return; }

  bold "2. Cluster"
  kubectl version --request-timeout=15s >/dev/null 2>&1 ||
    fail "kubectl cannot reach a cluster. Point it at yours (KUBECONFIG, or kubectl config use-context …), then run this again."
  ok "Connected: $(kubectl config current-context 2>/dev/null || echo 'in-cluster')"
  local openshift=0
  if kubectl api-resources --api-group=route.openshift.io -o name 2>/dev/null | grep '^routes' >/dev/null; then openshift=1; fi
  if [ "$TARGET" = openshift ] && [ "$openshift" = 0 ]; then fail "This cluster is not OpenShift (no Routes): use --target kubernetes."; fi
  if [ "$openshift" = 1 ] && [ "$TARGET" != openshift ]; then info "This is an OpenShift cluster: installing for OpenShift."; TARGET=openshift; fi
  if kubectl get namespace cattle-system >/dev/null 2>&1; then info "Rancher manages this cluster: the release shows in Rancher under Apps → Installed Apps."; fi

  if [ -z "$NAMESPACE" ]; then ask NAMESPACE "Namespace" "tech-radar"; fi
  local full
  case "$RELEASE" in *tech-radar*) full=$RELEASE ;; *) full=$RELEASE-tech-radar ;; esac

  if [ "$UNINSTALL" = 0 ] && [ -z "$FROM" ] && ! helm show chart "$CHART" --version "$VERSION" >/dev/null 2>&1; then
    fail "The chart $CHART $VERSION cannot be downloaded. While the packages are private, sign in with
  helm registry login ghcr.io (a token with read:packages) and add a pull secret (docs/en/helm.md),
  or install from a checkout of the release with --from."
  fi

  # ------------------------------------------------ remove it
  if [ "$UNINSTALL" = 1 ]; then
    helm status "$RELEASE" -n "$NAMESPACE" >/dev/null 2>&1 || fail "No release $RELEASE in the namespace $NAMESPACE."
    if [ "$PURGE" = 1 ]; then
      confirm_removal "The Helm release $RELEASE in $NAMESPACE
Its volumes (database, uploads) and its secrets (the keys): everything labelled
app.kubernetes.io/instance=$RELEASE. Copy a backup out first if you may need it (docs/en/helm.md)"
      run helm uninstall "$RELEASE" -n "$NAMESPACE" --wait
      run kubectl -n "$NAMESPACE" delete pvc,secret -l "app.kubernetes.io/instance=$RELEASE" --wait=true
      [ "$CHECK" = 1 ] || ok "Tech Radar and its data are removed (the namespace $NAMESPACE itself stays)."
    else
      confirm_removal "The Helm release $RELEASE in $NAMESPACE (the app, the jobs, the services)
Kept: the volumes (database, uploads) and the secret with the keys; installing again in
$NAMESPACE picks them up"
      run helm uninstall "$RELEASE" -n "$NAMESPACE" --wait
      [ "$CHECK" = 1 ] || ok "Tech Radar is removed; its volumes and secrets stay in $NAMESPACE. Delete them too: --uninstall --purge"
    fi
    return
  fi

  # ------------------------------------------------ already installed: update it
  if helm status "$RELEASE" -n "$NAMESPACE" >/dev/null 2>&1; then
    bold "3. Tech Radar is installed (release $RELEASE in $NAMESPACE): updating it"
    # Installs owned by GitOps are updated there, not here.
    local meta
    meta=$(kubectl -n "$NAMESPACE" get deploy "$full" -o jsonpath='{.metadata.labels}{.metadata.annotations}' 2>/dev/null || true)
    case "$meta" in
      *argocd.argoproj.io*) fail "Argo CD manages this installation: change the chart version in Git." ;;
      *objectset.rio.cattle.io*|*fleet.cattle.io*) fail "Rancher Fleet manages this installation: change the chart version in Git." ;;
    esac
    local current
    current=$(helm list -n "$NAMESPACE" -f "^${RELEASE}\$" -o json | sed -n 's/.*"chart":"[^"]*-\([0-9][0-9.]*\)".*/\1/p')
    if [ "$current" = "$VERSION" ]; then ok "Already on $VERSION: nothing to do."; return; fi
    info "Installed: ${current:-unknown}, new: $VERSION (your settings are kept)"
    info "Back up the database first if you have no recent copy (docs/en/helm.md)."
    confirm "Update to $VERSION?" || fail "Stopped."
    run helm upgrade "$RELEASE" "${CHART_REF[@]}" -n "$NAMESPACE" \
      --reset-then-reuse-values ${EXTRA[@]+"${EXTRA[@]}"} --wait --timeout 20m
    [ "$CHECK" = 1 ] || ok "Tech Radar $VERSION is running."
    return
  fi

  # ------------------------------------------------ new installation
  bold "3. Settings"
  local sets=() url=""
  if [ "$TARGET" = openshift ]; then
    # A Route with the router's certificate (edge TLS); the default host is in the apps domain.
    local apps def=""
    apps=$(kubectl get ingresses.config.openshift.io cluster -o jsonpath='{.spec.domain}' 2>/dev/null || true)
    [ -z "$apps" ] || def="$full-$NAMESPACE.$apps"
    info "The site's host name (the Route's host). Default: the cluster's apps domain."
    [ -n "$ADDRESS" ] || ask ADDRESS "Site address" "$def"
    ADDRESS=$(printf '%s' "$ADDRESS" | sed -E 's#^https?://##; s#/.*$##')
    [ -n "$ADDRESS" ] || fail "A site address is needed on OpenShift: give one with --address."
    url="https://$ADDRESS"
    sets+=(--set openshift.enabled=true --set "openshift.route.host=$ADDRESS" --set "siteUrl=$url")
  else
    info "The domain name of the site (its DNS must point at your ingress controller)."
    info "Empty: no ingress; open it with kubectl port-forward."
    [ -n "$ADDRESS" ] || ask ADDRESS "Site address" ""
    ADDRESS=$(printf '%s' "$ADDRESS" | sed -E 's#^https?://##; s#/.*$##')
    if [ -n "$ADDRESS" ]; then
      local classes issuers issuer=""
      classes=$(kubectl get ingressclass -o name 2>/dev/null | sed 's#.*/##' | tr '\n' ' ')
      [ -n "$classes" ] || warn "No ingress controller found (no IngressClass): install one (ingress-nginx, Traefik), or the address will not answer."
      issuers=$(kubectl get clusterissuers.cert-manager.io -o name 2>/dev/null | sed 's#.*/##' | tr '\n' ' ' || true)
      if [ -n "$issuers" ]; then
        info "cert-manager issuers: $issuers(type none for no HTTPS)"
        ask issuer "Issuer for the HTTPS certificate" "${issuers%% *}"
        [ "$issuer" = none ] && issuer=""
      else
        warn "cert-manager is not installed: the site starts on HTTP. HTTPS: install cert-manager, then run this again, or set it in your ingress."
      fi
      sets+=(--set ingress.enabled=true --set "ingress.host=$ADDRESS")
      if [ -n "$issuer" ]; then
        sets+=(--set ingress.tls=true --set-string "ingress.annotations.cert-manager\.io/cluster-issuer=$issuer")
        url="https://$ADDRESS"
      else url="http://$ADDRESS"; fi
    else
      url="http://localhost:8080"
    fi
    sets+=(--set "siteUrl=$url")
  fi
  if ! kubectl get storageclass -o jsonpath='{range .items[*]}{.metadata.annotations.storageclass\.kubernetes\.io/is-default-class}{"\n"}{end}' 2>/dev/null | grep true >/dev/null; then
    warn "No default StorageClass: the volumes may stay Pending. Set one, or add --set storage.storageClass=… with helm later."
  fi

  bold "4. Install"
  info "Release $RELEASE, namespace $NAMESPACE, chart $VERSION, address $url"
  confirm "Install Tech Radar now?" || fail "Stopped."
  run helm upgrade --install "$RELEASE" "${CHART_REF[@]}" -n "$NAMESPACE" --create-namespace \
    "${sets[@]}" ${EXTRA[@]+"${EXTRA[@]}"} --wait --timeout 20m
  [ "$CHECK" = 1 ] && return
  ok "Tech Radar is running: $url"
  local code
  code=$(kubectl -n "$NAMESPACE" exec "deploy/$full" -c app -- node selfhost/scripts/setup-code.mjs 2>/dev/null || true)
  echo
  printf '\033[1mCreate the admin account: open %s/setup\033[0m\n' "$url"
  if [ -n "$code" ]; then printf '%s\n' "$code" | sed -n 's/^\(Setup code:.*\)/  \1/p'
  else info "Setup code: kubectl -n $NAMESPACE exec deploy/$full -c app -- node selfhost/scripts/setup-code.mjs"; fi
  [ -n "$ADDRESS" ] || info "Open it first with: kubectl -n $NAMESPACE port-forward svc/$full 8080:80"
  info "Run this installer again later to update Tech Radar."
}

# ================================================================ cloud services
# The installer never asks for cloud credentials: the provider's CLI signs in itself (its own
# login command, in your terminal or browser). In the provider's Cloud Shell the CLI is there
# and signed in already. Nothing is created before you confirm the billable resources.
TERRAFORM_VERSION=1.17.2
STATE=${RADAR_STATE_DIR:-$HOME/.tech-radar}
IMAGE_REPO=ghcr.io/e20e-tools/tech-radar-selfhost

secret() { openssl rand -hex "${1:-32}" 2>/dev/null || head -c "${1:-32}" /dev/urandom | od -An -tx1 | tr -d ' \n'; }
release_file() { # release_file <path in the repository> <local file>
  if [ -n "$FROM" ]; then cp "$FROM/$1" "$2"
  else curl -fsSL "https://raw.githubusercontent.com/$REPO/$TAG/$1" -o "$2" || fail "Could not download $1 of $TAG."; fi
}
use_tools_dir() { case ":$PATH:" in *":$TOOLS:"*) ;; *) PATH="$TOOLS:$PATH" ;; esac; mkdir -p "$TOOLS"; }
billable() { # billable "what is created" — shown, then confirmed, before anything is created
  bold "This creates billable resources in your account"
  local line
  while IFS= read -r line; do info "- $line"; done <<<"$1"
  info "The provider bills them until you delete them (deploy/cloud/README.md, Deleting)."
  confirm "Create them now?" || fail "Stopped: nothing was created."
}
signed_in() { # signed_in "check command" "login command" "name"
  if eval "$1" >/dev/null 2>&1; then ok "$3: signed in"; return; fi
  [ "$CHECK" = 1 ] && { info "would ask you to sign in: $2"; return; }
  [ "$YES" = 1 ] && fail "$3: not signed in. Run: $2 (or use the provider's Cloud Shell), then run this again."
  info "$3: not signed in. The provider's own sign-in starts now ($2)."
  eval "$2" <"$TTY" || fail "Sign-in did not finish."
  eval "$1" >/dev/null 2>&1 || fail "$3: still not signed in."
}

# ------------------------------------------------ AWS (ECS on Fargate, CloudFormation)
aws_uninstall() { # aws_uninstall stack status template
  local stack=$1 status=$2 tpl=$3 efs db protect
  [ -n "$status" ] || fail "No stack $stack in $AWS_REGION (another name: RADAR_STACK)."
  case "$status" in *_IN_PROGRESS) fail "The stack $stack is busy ($status): run this again when it is done." ;; esac
  res() { aws cloudformation describe-stack-resources --stack-name "$stack" --logical-resource-id "$1" \
    --query 'StackResources[0].PhysicalResourceId' --output text 2>/dev/null || true; }
  efs=$(res Files); db=$(res Database)
  if [ "$PURGE" = 1 ]; then
    confirm_removal "The stack $stack: the site, load balancer, CloudFront, NAT gateway and the database
Then what the template keeps on purpose: the final database snapshot and the EFS file system ${efs:-} (uploads)"
  else
    confirm_removal "The stack $stack: the site, load balancer, CloudFront, NAT gateway and the database server
Kept by the template: a final snapshot of the database and the EFS file system ${efs:-} (uploads)"
  fi
  protect=$(aws cloudformation describe-stacks --stack-name "$stack" \
    --query "Stacks[0].Parameters[?ParameterKey=='DatabaseDeletionProtection'].ParameterValue" --output text 2>/dev/null || true)
  if [ "$protect" = true ]; then
    info "Turning off the database's deletion protection first"
    run aws cloudformation deploy --stack-name "$stack" --template-file "$tpl" --capabilities CAPABILITY_IAM \
      --no-fail-on-empty-changeset --parameter-overrides DatabaseDeletionProtection=false
  fi
  run aws cloudformation delete-stack --stack-name "$stack"
  run aws cloudformation wait stack-delete-complete --stack-name "$stack"
  rm -f "$tpl"
  if [ "$PURGE" = 1 ]; then
    if [ -n "$efs" ] && [ "$efs" != None ]; then run aws efs delete-file-system --file-system-id "$efs"; fi
    if [ -n "$db" ] && [ "$db" != None ]; then
      local snap
      for snap in $(aws rds describe-db-snapshots --db-instance-identifier "$db" --snapshot-type manual \
          --query 'DBSnapshots[].DBSnapshotIdentifier' --output text 2>/dev/null); do
        run aws rds delete-db-snapshot --db-snapshot-identifier "$snap" >/dev/null
      done
    fi
    [ "$CHECK" = 1 ] || ok "Tech Radar and its data are removed from $AWS_REGION."
  else
    [ "$CHECK" = 1 ] || ok "Tech Radar is removed. Kept: the database snapshot (RDS → Snapshots) and the EFS file system $efs; delete them too: --uninstall --purge"
  fi
}

aws_target() {
  use_tools_dir
  bold "1. AWS CLI"
  if have aws; then ok "aws found"
  elif [ "$CHECK" = 1 ]; then info "would install the AWS CLI into $HOME/.local/aws-cli"
  else
    [ "$(uname -s)" = Linux ] || fail "Install the AWS CLI (https://aws.amazon.com/cli/), or use AWS CloudShell, then run this again."
    have unzip || fail "unzip is needed to install the AWS CLI: install it (apt install unzip), then run this again."
    local tmp; tmp=$(mktemp -d)
    info "Installing the AWS CLI into $HOME/.local/aws-cli (from awscli.amazonaws.com)"
    curl -fsSL -o "$tmp/awscli.zip" "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip"
    unzip -q "$tmp/awscli.zip" -d "$tmp"
    "$tmp/aws/install" -i "$HOME/.local/aws-cli" -b "$TOOLS" --update >/dev/null
    rm -rf "$tmp"; ok "aws installed"
  fi
  signed_in "aws sts get-caller-identity" "aws configure" "AWS"
  local region
  region=$(aws configure get region 2>/dev/null || true); region=${AWS_REGION:-${AWS_DEFAULT_REGION:-$region}}
  [ -n "$region" ] || ask region "AWS region" "eu-central-1"
  export AWS_REGION=$region
  local stack=${RADAR_STACK:-tech-radar} tpl; tpl=$(mktemp)
  release_file deploy/cloud/aws/tech-radar.cfn.yaml "$tpl"

  local status
  status=$(aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0].StackStatus' --output text 2>/dev/null || true)
  if [ "$UNINSTALL" = 1 ]; then aws_uninstall "$stack" "$status" "$tpl"; return; fi
  case "$status" in
    ROLLBACK_COMPLETE|ROLLBACK_FAILED|DELETE_FAILED)
      fail "The stack $stack is $status (a failed first creation): delete it (deploy/cloud/README.md), then run this again." ;;
    *_IN_PROGRESS) fail "The stack $stack is busy ($status): run this again when it is done." ;;
  esac
  local params=("Image=$IMAGE_REPO:$VERSION")
  # A private image: a Secrets Manager secret with the registry user and token (you create it).
  [ -n "${RADAR_REGISTRY_CREDENTIALS_ARN:-}" ] && params+=("RegistryCredentialsArn=$RADAR_REGISTRY_CREDENTIALS_ARN")
  if [ -n "$status" ]; then
    bold "2. Tech Radar runs in the stack $stack ($region): updating it"
    # The release's template with the new image; every other parameter keeps its value, and the
    # secrets stay in Secrets Manager. The site brings the database up to date when it starts.
    confirm "Update to $VERSION?" || fail "Stopped."
    run aws cloudformation deploy --stack-name "$stack" --template-file "$tpl" --capabilities CAPABILITY_IAM \
      --no-fail-on-empty-changeset --parameter-overrides "${params[@]}"
  else
    bold "2. Settings"
    local free=n
    ask free "Is this account on the AWS Free plan (small database, 1-day backups)? y/n" "n"
    case "$free" in [yY]*) params+=(DbInstanceClass=db.t4g.micro DbBackupRetentionDays=1) ;; esac
    [ "$CHECK" = 1 ] || billable "A VPC with a NAT gateway, an Application Load Balancer and CloudFront (HTTPS)
ECS on Fargate (the site and a small scheduled-jobs task), RDS PostgreSQL 17, EFS (uploads), Secrets Manager
Region $region, stack $stack: 15 to 25 minutes"
    run aws cloudformation deploy --stack-name "$stack" --template-file "$tpl" --capabilities CAPABILITY_IAM \
      --parameter-overrides "${params[@]}"
  fi
  rm -f "$tpl"
  [ "$CHECK" = 1 ] && return
  local url setup
  url=$(aws cloudformation describe-stacks --stack-name "$stack" --query "Stacks[0].Outputs[?OutputKey=='Url'].OutputValue" --output text)
  setup=$(aws cloudformation describe-stacks --stack-name "$stack" --query "Stacks[0].Outputs[?OutputKey=='SetupCode'].OutputValue" --output text)
  ok "Tech Radar $VERSION is running: $url"
  if have node && [ -n "$setup" ] && [ "$setup" != None ]; then
    printf '\033[1mCreate the admin account: open %s/setup\033[0m\n' "$url"
    info "Setup code: $(eval "$setup" 2>/dev/null || echo "run: $setup")"
  else
    info "Setup code for $url/setup (run in AWS CloudShell): $setup"
  fi
  info "Run this installer again later to update Tech Radar."
}

# ------------------------------------------------ Azure (Container Apps)
azure_target() {
  use_tools_dir
  bold "1. Azure CLI"
  if have az; then ok "az found"
  elif [ "$CHECK" = 1 ]; then info "would install the Azure CLI into $HOME/.local/azure-cli"
  else
    have python3 || fail "Install the Azure CLI (https://aka.ms/installazurecli), or use Azure Cloud Shell, then run this again."
    info "Installing the Azure CLI into $HOME/.local/azure-cli (from PyPI, a few minutes)"
    python3 -m venv "$HOME/.local/azure-cli" || fail "python3 venv is missing (apt install python3-venv), or install the Azure CLI yourself."
    "$HOME/.local/azure-cli/bin/pip" install -q azure-cli
    ln -sf "$HOME/.local/azure-cli/bin/az" "$TOOLS/az"; ok "az installed"
  fi
  signed_in "az account show" "az login --use-device-code" "Azure"
  # The containerapp commands come from an az extension: installed when needed, without asking.
  export AZURE_EXTENSION_USE_DYNAMIC_INSTALL=yes_without_prompt
  local rg=${RADAR_RESOURCE_GROUP:-} name=${RADAR_APP_NAME:-techradar}
  [ -n "$rg" ] || ask rg "Resource group" "tech-radar-rg"
  local image="$IMAGE_REPO:$VERSION"

  if [ "$UNINSTALL" = 1 ]; then
    az group show -n "$rg" >/dev/null 2>&1 || fail "No resource group $rg (another one: RADAR_RESOURCE_GROUP)."
    if [ "$PURGE" = 1 ]; then
      confirm_removal "The resource group $rg and everything in it: the site, its jobs app, the PostgreSQL
server with the data, the storage account with the uploads"
      run az group delete -n "$rg" --yes
      [ "$CHECK" = 1 ] || { rm -f "$STATE/azure-$rg.env"; ok "Tech Radar and its data are removed ($rg)."; }
    else
      confirm_removal "The apps $name and $name-jobs and their environment $name-env
Kept: the PostgreSQL server (still billed: az postgres flexible-server stop pauses it) and the
storage account with the uploads; installing again in $rg picks them up"
      run az containerapp delete -n "$name-jobs" -g "$rg" --yes -o none
      run az containerapp delete -n "$name" -g "$rg" --yes -o none
      run az containerapp env delete -n "$name-env" -g "$rg" --yes -o none
      [ "$CHECK" = 1 ] || ok "Tech Radar is removed; the database and the uploads stay in $rg. Delete them too: --uninstall --purge"
    fi
    return
  fi

  if az containerapp show -n "$name" -g "$rg" >/dev/null 2>&1; then
    bold "2. Tech Radar runs in $rg: updating it"
    # Only the image of the site and of its jobs app: the secrets and the database stay.
    confirm "Update to $VERSION?" || fail "Stopped."
    run az containerapp update -n "$name" -g "$rg" --image "$image" -o none
    run az containerapp update -n "$name-jobs" -g "$rg" --image "$image" -o none
  else
    bold "2. Settings"
    local location
    location=$(az group show -n "$rg" --query location -o tsv 2>/dev/null || true)
    [ -n "$location" ] || ask location "Azure region" "westeurope"
    [ "$CHECK" = 1 ] || billable "Container Apps environment, the Tech Radar app and a small scheduled-jobs app
Azure Database for PostgreSQL Flexible Server 17 (Burstable B1ms)
A storage account with a file share (uploads), Log Analytics
Resource group $rg in $location: about 10 minutes"
    # The keys are generated here and kept in a file only you can read: the root key must never
    # change, and Azure does not show secure parameters again. Installed here before (--uninstall
    # kept the data): the same keys.
    mkdir -p "$STATE"; chmod 700 "$STATE"
    local keep="$STATE/azure-$rg.env"
    if [ "$CHECK" = 1 ]; then : # nothing is written in check mode
    elif [ ! -f "$keep" ]; then
      # Azure wants upper- and lowercase letters and digits in the administrator password.
      ( umask 077
        printf 'APP_SECRET=%s\nDB_OWNER_PASSWORD=Tr%s9\nDB_APP_PASSWORD=%s\n' \
          "$(secret 32)" "$(secret 20)" "$(secret 24)" >"$keep" )
    fi
    local APP_SECRET="" DB_OWNER_PASSWORD="" DB_APP_PASSWORD=""
    # shellcheck disable=SC1090
    [ -f "$keep" ] && . "$keep"
    local tpl extra=(); tpl=$(mktemp)
    # A private image: the registry user and a token with read access (you supply them).
    [ -n "${RADAR_REGISTRY_USER:-}" ] && extra+=("registryUser=$RADAR_REGISTRY_USER" "registryPassword=${RADAR_REGISTRY_PASSWORD:-}")
    release_file deploy/cloud/azure/azuredeploy.json "$tpl"
    run az group create -n "$rg" -l "$location" -o none
    run az deployment group create -g "$rg" -n main --template-file "$tpl" -o none -p \
      "name=$name" "image=$image" "appSecret=$APP_SECRET" "dbOwnerPassword=$DB_OWNER_PASSWORD" \
      "dbAppPassword=$DB_APP_PASSWORD" ${extra[@]+"${extra[@]}"}
    rm -f "$tpl"
    [ "$CHECK" = 1 ] || info "The keys and passwords are in $keep (only you can read it): keep a copy."
  fi
  [ "$CHECK" = 1 ] && return
  local url
  url=$(az deployment group show -g "$rg" -n main --query properties.outputs.url.value -o tsv 2>/dev/null || true)
  ok "Tech Radar $VERSION is running${url:+: $url}"
  printf '\033[1mCreate the admin account: open %s/setup\033[0m\n' "${url:-the site}"
  info "Setup code: az containerapp exec -g $rg -n $name --command \"node selfhost/scripts/setup-code.mjs\""
  info "Run this installer again later to update Tech Radar."
}

# ------------------------------------------------ Google Cloud (Cloud Run, Terraform)
gcp_target() {
  use_tools_dir
  bold "1. Tools"
  if have gcloud; then ok "gcloud found"
  elif [ "$CHECK" = 1 ]; then info "would install the Google Cloud CLI into $HOME/.local/google-cloud-sdk"
  else
    local os arch; read -r os arch <<<"$(platform)"
    [ "$arch" = amd64 ] && arch=x86_64; [ "$arch" = arm64 ] && arch=arm
    info "Installing the Google Cloud CLI into $HOME/.local/google-cloud-sdk (from dl.google.com)"
    curl -fsSL "https://dl.google.com/dl/cloudsdk/channels/rapid/downloads/google-cloud-cli-$os-$arch.tar.gz" | tar -xz -C "$HOME/.local"
    ln -sf "$HOME/.local/google-cloud-sdk/bin/gcloud" "$TOOLS/gcloud"; ok "gcloud installed"
  fi
  if have terraform; then ok "terraform found"
  elif [ "$CHECK" = 1 ]; then info "would install terraform $TERRAFORM_VERSION into $TOOLS"
  else
    have unzip || fail "unzip is needed to install terraform: install it (apt install unzip), then run this again."
    local os arch tmp f; read -r os arch <<<"$(platform)"; tmp=$(mktemp -d)
    f="terraform_${TERRAFORM_VERSION}_${os}_${arch}.zip"
    curl -fsSL -o "$tmp/$f" "https://releases.hashicorp.com/terraform/$TERRAFORM_VERSION/$f"
    curl -fsSL -o "$tmp/sums" "https://releases.hashicorp.com/terraform/$TERRAFORM_VERSION/terraform_${TERRAFORM_VERSION}_SHA256SUMS"
    [ "$(sha256_of "$tmp/$f")" = "$(grep " $f\$" "$tmp/sums" | cut -d' ' -f1)" ] || { rm -rf "$tmp"; fail "terraform: the download does not match its checksum."; }
    unzip -q -o "$tmp/$f" terraform -d "$TOOLS"; rm -rf "$tmp"; ok "terraform installed"
  fi
  signed_in "gcloud auth print-access-token" "gcloud auth login --no-launch-browser" "Google Cloud"
  signed_in "gcloud auth application-default print-access-token" "gcloud auth application-default login --no-launch-browser" "Terraform's Google credentials"
  local project=${RADAR_PROJECT:-} region=${RADAR_REGION:-} name=tech-radar
  [ -n "$project" ] || project=$(gcloud config get-value project 2>/dev/null || true)
  ask project "Google Cloud project" "$project"
  [ -n "$project" ] || fail "A project is needed: give one with RADAR_PROJECT."
  [ -n "$region" ] || ask region "Region" "europe-west1"
  # Terraform keeps what it created in this folder: the next run updates from it.
  local work="$STATE/gcp-$project"
  if [ "$CHECK" = 1 ]; then info "would keep Terraform's state in $work"
  else mkdir -p "$work"; chmod 700 "$STATE"; release_file deploy/cloud/gcp/main.tf "$work/main.tf"; fi
  local vars=(-var "project=$project" -var "region=$region" -var "image_tag=$VERSION")
  if [ "$UNINSTALL" = 1 ]; then
    local g=(--project "$project" --quiet)
    if [ "$PURGE" = 1 ]; then
      [ -f "$work/terraform.tfstate" ] ||
        fail "Deleting the data needs the Terraform folder of the installation ($work), on the computer that installed it."
      confirm_removal "Everything Terraform created in $project: Cloud Run, the scheduled jobs, the Cloud SQL
database with the data, the uploads bucket ($project-$name-uploads), the secrets"
      # The database is protected against deletion, and a bucket with files is not deleted.
      run gcloud sql instances patch "$name-sql" --no-deletion-protection "${g[@]}"
      run gcloud storage rm -r "gs://$project-$name-uploads/**" "${g[@]}" || true
      run terraform -chdir="$work" init -input=false >/dev/null
      run terraform -chdir="$work" destroy -input=false -auto-approve "${vars[@]}"
      [ "$CHECK" = 1 ] || { rm -rf "$work"; ok "Tech Radar and its data are removed from $project."; }
    else
      gcloud run services describe "$name" --region "$region" --project "$project" >/dev/null 2>&1 ||
        fail "Tech Radar does not run in $project ($region)."
      confirm_removal "The Cloud Run service $name and its scheduled jobs
Kept: the Cloud SQL database (still billed), the uploads bucket and the secrets; installing again picks them up"
      local job
      for job in $(gcloud scheduler jobs list --location "$region" "${g[@]}" --format='value(ID)' 2>/dev/null | grep "^$name-"); do
        run gcloud scheduler jobs delete "$job" --location "$region" "${g[@]}"
      done
      run gcloud run services delete "$name" --region "$region" "${g[@]}"
      [ "$CHECK" = 1 ] || ok "Tech Radar is removed; the database and the uploads stay in $project. Delete them too: --uninstall --purge"
    fi
    return
  fi
  if [ -f "$work/terraform.tfstate" ]; then
    bold "2. Tech Radar runs in $project ($region): updating it"
    confirm "Update to $VERSION?" || fail "Stopped."
  elif gcloud run services describe "$name" --region "$region" --project "$project" >/dev/null 2>&1; then
    # Installed from another computer (its Terraform folder is not here): only the image moves.
    bold "2. Tech Radar runs in $project ($region), installed from elsewhere: updating its image"
    confirm "Update to $VERSION?" || fail "Stopped."
    local cur; cur=$(gcloud run services describe "$name" --region "$region" --project "$project" --format='value(spec.template.spec.containers[0].image)')
    run gcloud run services update "$name" --region "$region" --project "$project" --image "${cur%:*}:$VERSION" --quiet
    [ "$CHECK" = 1 ] || ok "Tech Radar $VERSION is running. Keep updating from the computer that has $work, or from here."
    return
  else
    [ "$CHECK" = 1 ] || billable "Cloud Run (the site), Cloud SQL PostgreSQL 17 (db-custom-1-3840)
A Cloud Storage bucket (uploads), Secret Manager, 17 Cloud Scheduler jobs, an Artifact Registry mirror
Project $project, region $region: about 15 minutes"
  fi
  run terraform -chdir="$work" init -input=false -upgrade >/dev/null
  run terraform -chdir="$work" apply -input=false -auto-approve "${vars[@]}"
  [ "$CHECK" = 1 ] && return
  local url
  url=$(terraform -chdir="$work" output -raw url)
  ok "Tech Radar $VERSION is running: $url"
  printf '\033[1mCreate the admin account: open %s/setup\033[0m\n' "$url"
  info "Setup code: $(terraform -chdir="$work" output -raw setup_code)"
  info "Keep $work: Terraform updates Tech Radar from it. Run this installer again later to update."
}

case "$TARGET" in
  docker) docker_target ;;
  kubernetes|rancher|openshift) kubernetes_target ;;
  aws|azure|gcp)
    # The first release whose image reads the database address and passwords as separate
    # variables and runs on a managed database (no superuser).
    version_ge "$VERSION" 0.1.12 || fail "The cloud targets need Tech Radar 0.1.12 or newer (this is $VERSION)."
    "${TARGET}_target" ;;
esac
