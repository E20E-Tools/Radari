#!/bin/sh
# Tech Radar self-hosted: prepares a new Linux server (Ubuntu, Debian, RHEL family) for setup.sh:
# installs Docker Engine with the Compose plugin and opens the web ports when a firewall is on.
# Run as root (or with sudo):   sudo ./prepare-server.sh
set -eu
say() { printf '[prepare] %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { say "run as root: sudo ./prepare-server.sh"; exit 1; }

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  say "Docker and Compose are already installed"
else
  . /etc/os-release
  case "${ID:-}:${ID_LIKE:-}" in
    ubuntu:*|debian:*|*:*debian*)
      apt-get update -q
      apt-get install -y -q ca-certificates curl
      install -m 0755 -d /etc/apt/keyrings
      curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
      chmod a+r /etc/apt/keyrings/docker.asc
      echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID ${VERSION_CODENAME} stable" \
        >/etc/apt/sources.list.d/docker.list
      apt-get update -q
      apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-compose-plugin
      ;;
    rhel:*|centos:*|rocky:*|almalinux:*|fedora:*|*:*rhel*|*:*fedora*)
      dnf -y install dnf-plugins-core
      repo=centos; [ "$ID" = fedora ] && repo=fedora
      dnf config-manager --add-repo "https://download.docker.com/linux/$repo/docker-ce.repo"
      dnf -y install docker-ce docker-ce-cli containerd.io docker-compose-plugin
      ;;
    *) say "unsupported system ($ID): install Docker Engine with the Compose plugin yourself"; exit 1 ;;
  esac
  systemctl enable --now docker
  say "Docker installed"
fi

# cron runs the automatic updates (./update.sh --auto weekly); minimal images leave it out.
if ! command -v crontab >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    apt-get install -y -q cron && systemctl enable --now cron
  elif command -v dnf >/dev/null 2>&1; then
    dnf -y install cronie && systemctl enable --now crond
  fi
  command -v crontab >/dev/null 2>&1 && say "cron installed"
fi

# "Status: inactive" also contains "active": match the whole line.
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q '^Status: active'; then
  ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
  say "firewall (ufw): opened 80 and 443"
elif command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-service=http --add-service=https --add-port=443/udp && firewall-cmd --reload
  say "firewall (firewalld): opened 80 and 443"
fi
say "ready: now run ./setup.sh your.domain.name"
