#!/usr/bin/env bash
# Tech Radar self-hosted: prepares a new Linux server to run Tech Radar (optional, for anyone new to
# setting up servers).
#
#   curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/prepare-server.sh | sudo bash
#   sudo ./prepare-server.sh [options]
#
# What it does (each step is skipped when already done, so running it again is safe):
#   1. checks the server: Linux distribution, CPU architecture, memory, disk space
#   2. installs the basics: curl, git, openssl, certificates; cron (automatic updates:
#      update.sh --auto) and the NFS client (backups to an NFS share from the admin panel)
#   3. installs Docker Engine + Docker Compose v2 from Docker's official repository (Compose
#      2.24.4+ and container CPU/memory limits: needed for several sites on one server)
#   4. keeps Docker's logs small (log rotation) and the clock synchronised (needed for HTTPS)
#   5. adds swap on small servers (less than 4 GB of memory)
#   6. opens ports 22, 80 and 443 (TCP, and UDP 443 for HTTP/3) in the firewall, if one is active
#   7. turns on automatic security updates of the operating system
#   8. checks what HTTPS needs: ports 80/443 free, Let's Encrypt and sslip.io reachable, and
#      whether the server is behind NAT (then its public IP is typed in the wizard)
#   9. downloads Tech Radar (latest release) to /opt/tech-radar and offers to start the setup wizard
#
# Supported: Ubuntu 22.04+, Debian 12+, RHEL / Rocky / AlmaLinux / CentOS Stream 8+, Fedora 41+,
# Amazon Linux 2023. amd64 (x86-64) or arm64.
#
# Options:
#   --yes            do not ask questions (accept the defaults)
#   --dir DIR        where to put Tech Radar (default /opt/tech-radar)
#   --version X.Y.Z  Tech Radar version to download (default: latest release)
#   --no-clone       prepare the server only, do not download Tech Radar
#   --no-firewall    do not change firewall rules
#   --no-swap        do not create swap
#   --no-os-updates  do not turn on automatic security updates of the operating system
#   --setup          start the setup wizard at the end without asking
#   --check          only check the server and show what would be done; change nothing
set -euo pipefail

REPO_URL="https://github.com/E20E-Tools/tech-radar-selfhost.git"
DIR=/opt/tech-radar
RADAR_VERSION=""
YES=0 CLONE=1 FIREWALL=1 SWAP=1 RUN_SETUP=0 CHECK=0 OS_UPDATES=1

bold() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
info() { printf '  %s\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
fail() { printf '\n\033[31mx %s\033[0m\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --yes|-y) YES=1 ;;
    --dir) DIR=${2:?--dir needs a folder}; shift ;;
    --version) RADAR_VERSION=${2:?--version needs a release like 0.1.9}; RADAR_VERSION=${RADAR_VERSION#v}; shift ;;
    --no-clone) CLONE=0 ;;
    --no-firewall) FIREWALL=0 ;;
    --no-swap) SWAP=0 ;;
    --no-os-updates) OS_UPDATES=0 ;;
    --setup) RUN_SETUP=1 ;;
    --check) CHECK=1 ;;
    -h|--help) sed -n '2,34p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) fail "Unknown option: $1 (see --help)" ;;
  esac
  shift
done

# Questions come from the terminal even when the script is piped from curl.
TTY=""
if [ -r /dev/tty ] && [ -w /dev/tty ] && (exec </dev/tty) 2>/dev/null; then TTY=/dev/tty; fi
[ -n "$TTY" ] || YES=1
confirm() { # confirm "question" (default yes)
  [ "$YES" = 1 ] && return 0
  local a; printf '  %s [Y/n] ' "$1" >"$TTY"; read -r a <"$TTY" || a=""
  case "$a" in [nN]*) return 1 ;; *) return 0 ;; esac
}
run() { # run a command, or only show it in --check mode
  if [ "$CHECK" = 1 ]; then info "would run: $*"; else "$@"; fi
}

if [ "$(id -u)" -ne 0 ]; then
  if [ "$CHECK" = 0 ]; then
    if [ -f "$0" ] && command -v sudo >/dev/null 2>&1; then exec sudo -E bash "$0" "$@"; fi
    fail "Run as root: curl … | sudo bash, or sudo ./prepare-server.sh"
  fi
fi
TARGET_USER=${SUDO_USER:-}
[ "$TARGET_USER" = root ] && TARGET_USER=""

in_container() { [ -f /.dockerenv ] || [ -f /run/.containerenv ] || grep -qa container= /proc/1/environ 2>/dev/null; }
has_systemd() { [ -d /run/systemd/system ]; }

printf '\033[1mTech Radar — server preparation\033[0m\n'
[ "$CHECK" = 1 ] && info "Check mode: nothing will be changed."

# ---------------------------------------------------------------- 1. the server
bold "1. Server check"
[ -r /etc/os-release ] || fail "Cannot detect the Linux distribution (/etc/os-release is missing)."
# shellcheck disable=SC1091
. /etc/os-release
OS_ID=${ID:-unknown}; OS_LIKE=" ${ID_LIKE:-} "; OS_VER=${VERSION_ID:-0}; OS_MAJOR=${OS_VER%%.*}
case "$OS_ID" in
  ubuntu|debian) FAMILY=$OS_ID ;;
  raspbian) FAMILY=debian ;;
  linuxmint|pop|elementary|zorin) FAMILY=ubuntu ;;
  rhel) FAMILY=rhel ;;
  rocky|almalinux|centos|ol) FAMILY=centos ;;
  fedora) FAMILY=fedora ;;
  amzn) FAMILY=amzn ;;
  *)
    if [[ "$OS_LIKE" == *" debian "* ]]; then FAMILY=debian
    elif [[ "$OS_LIKE" == *" rhel "* || "$OS_LIKE" == *" centos "* ]]; then FAMILY=centos
    else fail "Unsupported distribution: ${PRETTY_NAME:-$OS_ID}. Use Ubuntu 22.04/24.04 or Debian 12/13 (recommended), or install Docker yourself: https://docs.docker.com/engine/install/"
    fi ;;
esac
ok "System: ${PRETTY_NAME:-$OS_ID $OS_VER}"
if [ "$OS_ID" = amzn ] && [ "${OS_MAJOR:-0}" -lt 2023 ] 2>/dev/null; then fail "Amazon Linux 2 is end-of-life: use Amazon Linux 2023 or Ubuntu."; fi
# Docker no longer publishes packages for Debian 11 (apt-get fails on its repository).
if [ "$OS_ID" = debian ] && [ "${OS_MAJOR:-0}" -lt 12 ] 2>/dev/null; then fail "Debian ${OS_VER} is no longer supported by Docker: use Debian 12 or newer."; fi

case "$(uname -m)" in
  x86_64|amd64) ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) fail "Unsupported CPU architecture $(uname -m): Tech Radar images are built for amd64 and arm64." ;;
esac
ok "CPU: $ARCH, $(nproc 2>/dev/null || echo '?') core(s)"
[ "$(nproc 2>/dev/null || echo 2)" -ge 2 ] || warn "One CPU core: it works, but 2 or more are recommended."

MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
SWAP_MB=$(awk '/SwapTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 1800 ]; then warn "Memory: ${MEM_MB} MB — below the 2 GB minimum; swap will be added, but expect it to be slow."
elif [ "$MEM_MB" -lt 3800 ]; then warn "Memory: ${MEM_MB} MB — enough to try; 4 GB or more is recommended (swap will be added)."
else ok "Memory: ${MEM_MB} MB"; fi

disk_dir=$DIR; while [ ! -d "$disk_dir" ]; do disk_dir=$(dirname "$disk_dir"); done
FREE_GB=$(df -Pk "$disk_dir" | awk 'NR==2 {print int($4/1024/1024)}')
if [ "$FREE_GB" -lt 10 ]; then warn "Free disk: ${FREE_GB} GB on $disk_dir — at least 10 GB is needed (30 GB+ recommended)."
else ok "Free disk: ${FREE_GB} GB"; fi
if in_container; then warn "This looks like a container: Docker and swap may not work inside it (use a real server or VM)."; fi

# ---------------------------------------------------------------- 2. basic tools
bold "2. Basic tools"
pkg_install() {
  case "$FAMILY" in
    ubuntu|debian)
      run env DEBIAN_FRONTEND=noninteractive apt-get update -qq
      run env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" ;;
    *) if command -v dnf >/dev/null 2>&1; then run dnf install -y -q "$@"; else run yum install -y -q "$@"; fi ;;
  esac
}
NEED=()
for c in curl git openssl tar gzip; do command -v "$c" >/dev/null 2>&1 || NEED+=("$c"); done
case "$FAMILY" in ubuntu|debian) [ -d /etc/ssl/certs ] && [ -f /etc/ssl/certs/ca-certificates.crt ] || NEED+=(ca-certificates) ;; esac
if [ ${#NEED[@]} -eq 0 ]; then ok "curl, git, openssl, tar, gzip are installed"
else info "Installing: ${NEED[*]}"; pkg_install "${NEED[@]}"; ok "Installed ${NEED[*]}"; fi
# cron: automatic updates (update.sh --auto). NFS client: backups to an NFS share.
case "$FAMILY" in
  ubuntu|debian) CRON_PKG=cron; CRON_SVC=cron; NFS_PKG=nfs-common ;;
  *) CRON_PKG=cronie; CRON_SVC=crond; NFS_PKG=nfs-utils ;;
esac
EXTRA=()
[ -d /etc/cron.d ] && command -v crontab >/dev/null 2>&1 || EXTRA+=("$CRON_PKG")
command -v mount.nfs >/dev/null 2>&1 || [ -x /sbin/mount.nfs ] || [ -x /usr/sbin/mount.nfs ] || EXTRA+=("$NFS_PKG")
if [ ${#EXTRA[@]} -eq 0 ]; then ok "cron and the NFS client are installed"
else info "Installing: ${EXTRA[*]}"; pkg_install "${EXTRA[@]}"; ok "Installed ${EXTRA[*]}"; fi
if has_systemd && ! in_container; then
  run systemctl enable --now "$CRON_SVC" >/dev/null 2>&1 || warn "Could not start $CRON_SVC (automatic updates need it)."
fi

# ---------------------------------------------------------------- 3. Docker
bold "3. Docker Engine + Compose v2"
docker_major() { docker --version 2>/dev/null | sed -n 's/^Docker version \([0-9]*\).*/\1/p'; }
docker_ok() {
  command -v docker >/dev/null 2>&1 || return 1
  docker compose version >/dev/null 2>&1 || return 1
  [ "$(docker_major)" -ge 24 ] 2>/dev/null
}
# Downloads from GitHub releases sometimes fail for a moment (an HTTP error such as 502 or 618):
# try again a few times. --retry alone does not retry HTTP errors; --retry-all-errors does
# (curl 7.71+), so it is added only where curl knows it.
download() { # download URL FILE
  local retry=(--retry 5 --retry-delay 3 --connect-timeout 20)
  if curl --help all 2>/dev/null | grep -- '--retry-all-errors' >/dev/null; then retry+=(--retry-all-errors); fi
  run curl -fsSL "${retry[@]}" -o "$2" "$1"
}
install_compose_plugin() { # for distributions whose Docker package has no compose plugin
  local m; m=$(uname -m); [ "$m" = arm64 ] && m=aarch64
  local base="https://github.com/docker/compose/releases/latest/download"
  local dest=/usr/local/lib/docker/cli-plugins/docker-compose tmp
  tmp=$(mktemp -d)
  download "$base/docker-compose-linux-$m" "$tmp/docker-compose"
  download "$base/docker-compose-linux-$m.sha256" "$tmp/docker-compose.sha256"
  if [ "$CHECK" = 0 ]; then
    (cd "$tmp" && sed "s#[^ ]*\$#docker-compose#" docker-compose.sha256 | sha256sum -c - >/dev/null) || fail "Docker Compose download failed its checksum."
    install -D -m 0755 "$tmp/docker-compose" "$dest"
  fi
  rm -f "$tmp/docker-compose" "$tmp/docker-compose.sha256"; rmdir "$tmp"
}
if docker_ok; then
  ok "Already installed: $(docker --version | cut -d, -f1), Compose $(docker compose version --short 2>/dev/null)"
else
  # Distribution packages that clash with Docker's own (from Docker's install guide).
  case "$FAMILY" in
    ubuntu|debian) CONFLICTS="docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc" ;;
    *) CONFLICTS="docker docker-client docker-client-latest docker-common docker-latest docker-latest-logrotate docker-logrotate docker-engine podman runc" ;;
  esac
  [ "$FAMILY" = amzn ] && CONFLICTS=""
  FOUND=""
  for p in $CONFLICTS; do
    case "$FAMILY" in
      ubuntu|debian) dpkg -s "$p" >/dev/null 2>&1 && FOUND="$FOUND $p" ;;
      *) rpm -q "$p" >/dev/null 2>&1 && FOUND="$FOUND $p" ;;
    esac
  done
  if [ -n "$FOUND" ]; then
    warn "These packages conflict with Docker's official packages:$FOUND"
    confirm "Remove them? (existing containers and images are kept in /var/lib/docker)" || fail "Docker was not installed. Remove$FOUND yourself, or install Docker: https://docs.docker.com/engine/install/"
    case "$FAMILY" in
      ubuntu|debian) run env DEBIAN_FRONTEND=noninteractive apt-get remove -y -qq $FOUND ;;
      *) if command -v dnf >/dev/null 2>&1; then run dnf remove -y -q $FOUND; else run yum remove -y -q $FOUND; fi ;;
    esac
  fi
  info "Installing Docker from download.docker.com …"
  case "$FAMILY" in
    ubuntu|debian)
      CODENAME=${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}
      REPO_OS=$FAMILY; [ "$OS_ID" = raspbian ] && REPO_OS=raspbian
      [ -n "$CODENAME" ] || fail "Cannot find the release codename in /etc/os-release."
      pkg_install ca-certificates curl
      run install -m 0755 -d /etc/apt/keyrings
      run curl -fsSL "https://download.docker.com/linux/$REPO_OS/gpg" -o /etc/apt/keyrings/docker.asc
      run chmod a+r /etc/apt/keyrings/docker.asc
      line="deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$REPO_OS $CODENAME stable"
      if [ "$CHECK" = 1 ]; then info "would write /etc/apt/sources.list.d/docker.list: $line"
      else echo "$line" > /etc/apt/sources.list.d/docker.list; fi
      pkg_install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin ;;
    rhel|centos|fedora)
      REPO_OS=$FAMILY
      run curl -fsSL "https://download.docker.com/linux/$REPO_OS/docker-ce.repo" -o /etc/yum.repos.d/docker-ce.repo
      pkg_install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin ;;
    amzn)
      pkg_install docker
      install_compose_plugin ;;
  esac
  [ "$CHECK" = 1 ] || docker_ok || fail "Docker was installed but 'docker compose version' does not work."
  [ "$CHECK" = 1 ] || ok "Installed: $(docker --version | cut -d, -f1), Compose $(docker compose version --short 2>/dev/null)"
fi

# Log rotation: without it, container logs can fill a small disk over months.
if [ -f /etc/docker/daemon.json ]; then
  ok "Docker daemon settings exist (/etc/docker/daemon.json): left unchanged"
else
  info "Limiting Docker logs to 3 × 10 MB per container"
  if [ "$CHECK" = 0 ]; then
    mkdir -p /etc/docker
    printf '{\n  "log-driver": "json-file",\n  "log-opts": { "max-size": "10m", "max-file": "3" }\n}\n' > /etc/docker/daemon.json
  fi
  DAEMON_CHANGED=1
fi

if has_systemd; then
  run systemctl enable --now docker >/dev/null 2>&1 || run systemctl enable --now docker
  if [ "${DAEMON_CHANGED:-0}" = 1 ]; then run systemctl restart docker; fi
  [ "$CHECK" = 1 ] || { docker info >/dev/null 2>&1 && ok "Docker service is running and starts at boot"; } || warn "Docker service is not running: sudo systemctl status docker"
else
  warn "No systemd here: start the Docker service yourself (e.g. 'sudo service docker start')."
fi

if [ -n "$TARGET_USER" ] && getent group docker >/dev/null 2>&1; then
  if id -nG "$TARGET_USER" | tr ' ' '\n' | grep -x docker >/dev/null; then ok "User $TARGET_USER can use Docker"
  else run usermod -aG docker "$TARGET_USER"; ok "Added $TARGET_USER to the docker group (takes effect at the next login)"; fi
fi

# Several sites on one server (selfhost/scripts/instances.sh) need Compose 2.24.4+ (the site
# override removes the published ports) and cgroup limits (each site's CPU and memory cap).
compose_new_enough() {
  local v; v=$(docker compose version --short 2>/dev/null | sed 's/^v//')
  [ -n "$v" ] && printf '%s
%s
' 2.24.4 "$v" | sort -V -C
}
if [ "$CHECK" = 0 ] && command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  if ! compose_new_enough; then
    warn "Docker Compose $(docker compose version --short 2>/dev/null) is older than 2.24.4 (needed for several sites on one server)."
    if confirm "Update Docker Compose?"; then
      if [ "$FAMILY" = amzn ]; then ( install_compose_plugin ) || warn "Could not update Docker Compose."
      else ( pkg_install docker-compose-plugin ) || warn "Could not update Docker Compose (install it from Docker's repository)."; fi
      compose_new_enough && ok "Docker Compose $(docker compose version --short)"
    fi
  fi
  if docker info 2>&1 | grep -iE 'No (memory|cpu cfs quota) limit support' >/dev/null; then
    warn "This kernel does not apply container memory/CPU limits: the per-site limits of several sites on one server will not work (use a cgroup v2 system, e.g. Ubuntu 22.04+)."
  else
    ok "Container CPU and memory limits are supported (per-site limits)"
  fi
fi

# ---------------------------------------------------------------- 4. clock
bold "4. Clock"
if command -v timedatectl >/dev/null 2>&1 && has_systemd; then
  if [ "$(timedatectl show -p NTP --value 2>/dev/null)" = yes ]; then ok "Time synchronisation is on"
  else run timedatectl set-ntp true 2>/dev/null && ok "Turned on time synchronisation" || warn "Could not turn on time synchronisation (HTTPS certificates need a correct clock)."; fi
else
  info "timedatectl not available: make sure the clock is correct (HTTPS certificates depend on it)."
fi

# ---------------------------------------------------------------- 5. swap
bold "5. Swap"
if [ "$SWAP" = 0 ]; then info "Skipped (--no-swap)"
elif [ "$SWAP_MB" -gt 0 ]; then ok "Swap already present: ${SWAP_MB} MB"
elif [ "$MEM_MB" -ge 3800 ]; then ok "Not needed: ${MEM_MB} MB of memory"
elif in_container; then info "Skipped inside a container"
else
  SIZE_GB=2; [ "$MEM_MB" -lt 1800 ] && SIZE_GB=4
  if [ "$FREE_GB" -lt $((SIZE_GB + 10)) ]; then warn "Not enough free disk for a ${SIZE_GB} GB swap file: skipped"
  elif confirm "Create a ${SIZE_GB} GB swap file (/swapfile)? Recommended below 4 GB of memory"; then
    if [ "$CHECK" = 1 ]; then info "would create /swapfile (${SIZE_GB} GB) and add it to /etc/fstab"
    else
      fallocate -l "${SIZE_GB}G" /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=$((SIZE_GB * 1024)) status=none
      chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
      grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
      ok "Swap of ${SIZE_GB} GB is on (and survives reboots)"
    fi
  fi
fi

# ---------------------------------------------------------------- 6. firewall
bold "6. Firewall"
if [ "$FIREWALL" = 0 ]; then info "Skipped (--no-firewall)"
elif command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep "Status: active" >/dev/null; then
  run ufw allow OpenSSH >/dev/null 2>&1 || run ufw allow 22/tcp >/dev/null
  run ufw allow 80/tcp >/dev/null; run ufw allow 443/tcp >/dev/null; run ufw allow 443/udp >/dev/null
  ok "ufw: ports 22 (SSH), 80 and 443 (TCP, and UDP for HTTP/3) are open"
elif command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  # firewall-cmd takes services and ports in separate calls.
  run firewall-cmd --permanent --add-service=ssh --add-service=http --add-service=https >/dev/null
  run firewall-cmd --permanent --add-port=443/udp >/dev/null
  run firewall-cmd --reload >/dev/null
  ok "firewalld: ssh, http, https and 443/udp (HTTP/3) are open"
else
  info "No active firewall found: nothing changed."
fi
info "Cloud servers (AWS, Azure, Google, Hetzner…) also have a firewall / security group in the"
info "provider's console: allow TCP 80 and 443 there for HTTPS."

# ---------------------------------------------------------------- 7. OS security updates
bold "7. Security updates"
if [ "$OS_UPDATES" = 0 ]; then info "Skipped (--no-os-updates)"
elif in_container || ! has_systemd; then info "Skipped (no systemd here)"
else
  case "$FAMILY" in
    ubuntu|debian)
      if dpkg -s unattended-upgrades >/dev/null 2>&1 && [ -f /etc/apt/apt.conf.d/20auto-upgrades ]; then
        ok "Automatic security updates are on (unattended-upgrades)"
      else
        pkg_install unattended-upgrades
        if [ "$CHECK" = 1 ]; then info "would write /etc/apt/apt.conf.d/20auto-upgrades"
        else printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades; fi
        ok "Turned on automatic security updates (unattended-upgrades; no automatic reboot)"
      fi ;;
    *)
      if systemctl is-enabled dnf-automatic-install.timer >/dev/null 2>&1 || systemctl is-enabled dnf-automatic.timer >/dev/null 2>&1; then
        ok "Automatic security updates are on (dnf-automatic)"
      elif command -v dnf >/dev/null 2>&1; then
        pkg_install dnf-automatic
        if [ "$CHECK" = 1 ]; then info "would set upgrade_type = security and enable dnf-automatic-install.timer"
        else
          for f in /etc/dnf/automatic.conf /etc/dnf/dnf-automatic.conf; do
            [ -f "$f" ] && sed -i 's/^upgrade_type *=.*/upgrade_type = security/' "$f"
          done
          systemctl enable --now dnf-automatic-install.timer >/dev/null 2>&1 \
            || systemctl enable --now dnf-automatic.timer >/dev/null 2>&1 \
            || warn "Could not enable dnf-automatic"
        fi
        ok "Turned on automatic security updates (dnf-automatic, security only)"
      else info "No dnf here: keep the system updated yourself."; fi ;;
  esac
fi

# ---------------------------------------------------------------- 8. HTTPS checks
# Tech Radar serves HTTPS only (Caddy gets a free Let's Encrypt certificate). Check what that needs.
bold "8. HTTPS checks"
BUSY=""
if command -v ss >/dev/null 2>&1; then
  for port in 80 443; do
    owner=$(ss -ltnpH "sport = :$port" 2>/dev/null | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | head -n 1 || true)
    if [ -n "$owner" ] && [ "$owner" != docker-proxy ]; then BUSY="$BUSY $port($owner)"; fi
  done
fi
if [ -n "$BUSY" ]; then warn "Ports in use by another program:$BUSY. Stop it (e.g. sudo systemctl disable --now nginx apache2 httpd) or Tech Radar cannot get HTTPS."
else ok "Ports 80 and 443 are free"; fi
if curl -fsS -m 10 -o /dev/null https://acme-v02.api.letsencrypt.org/directory; then ok "Let's Encrypt is reachable (free HTTPS certificates)"
else warn "Let's Encrypt is not reachable from this server: public certificates will fail (closed network: TLS_ISSUER=internal, see docs)."; fi
if getent hosts 1-1-1-1.sslip.io >/dev/null 2>&1; then ok "sslip.io resolves (temporary HTTPS address before a domain is set)"
else warn "sslip.io does not resolve here: set a domain name in the wizard instead of an IP."; fi
LOCAL_IP=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit }}' || true)
case "$LOCAL_IP" in
  10.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*|100.6[4-9].*|100.[7-9][0-9].*|100.1[01][0-9].*|100.12[0-7].*)
    warn "This server's address $LOCAL_IP is private (behind NAT, like most cloud servers): in the wizard type its public IP or a domain." ;;
  "") ;;
  *) ok "Public address: $LOCAL_IP (the wizard suggests it; HTTPS at ${LOCAL_IP//./-}.sslip.io until a domain is set)" ;;
esac

# ---------------------------------------------------------------- 9. Tech Radar
bold "9. Tech Radar"
if [ "$CLONE" = 0 ]; then info "Skipped (--no-clone)"
else
  if [ -z "$RADAR_VERSION" ]; then
    RADAR_VERSION=$(git ls-remote --tags --refs "$REPO_URL" 2>/dev/null | sed 's#.*refs/tags/##' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1 || true)
    [ -n "$RADAR_VERSION" ] || RADAR_VERSION=main
  fi
  if [ -d "$DIR/.git" ]; then
    ok "Already downloaded in $DIR (to update later: sudo $DIR/update.sh)"
  elif [ -e "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
    fail "$DIR exists and is not empty: choose another folder with --dir."
  else
    info "Downloading Tech Radar $RADAR_VERSION to $DIR"
    run git -c advice.detachedHead=false clone -q --depth 1 --branch "$RADAR_VERSION" "$REPO_URL" "$DIR"
    if [ "$CHECK" = 0 ]; then chmod +x "$DIR"/setup.sh "$DIR"/update.sh "$DIR"/prepare-server.sh 2>/dev/null || true; fi
    if [ -n "$TARGET_USER" ]; then run chown -R "$TARGET_USER": "$DIR"; fi
    ok "Tech Radar $RADAR_VERSION is in $DIR"
  fi
fi

# ---------------------------------------------------------------- done
bold "Done"
if [ "$CHECK" = 1 ]; then info "Check finished: run again without --check to apply."; exit 0; fi
info "The server is ready for Tech Radar."
if [ "$CLONE" = 1 ] && [ -f "$DIR/setup.sh" ]; then
  info "Next: the setup wizard asks for the site address and the database password, then starts Tech Radar:"
  info "    cd $DIR && sudo bash setup.sh"
  info "Several separate sites on this server instead: docs/en/multiple-sites.md"
  info "    cd $DIR && sudo selfhost/scripts/instances.sh create <name> --address <domain>"
  if [ "$RUN_SETUP" = 1 ] || { [ "$YES" = 0 ] && confirm "Start the setup wizard now?"; }; then
    cd "$DIR"
    if [ -n "$TTY" ]; then bash ./setup.sh <"$TTY"; else bash ./setup.sh; fi
    if [ -n "$TARGET_USER" ]; then chown -R "$TARGET_USER": "$DIR"; fi
  fi
fi
