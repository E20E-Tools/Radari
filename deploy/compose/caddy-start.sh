#!/bin/sh
# Tech Radar self-hosted: starts Caddy. "New SSL certificate" in the admin panel writes the host
# name to /control/renew and stops Caddy; Docker restarts it and this script deletes that stored
# certificate first, so Caddy requests a new one.
set -eu
mkdir -p /control
# The app (group 0) writes the renew file and uses the admin socket.
chgrp 0 /control && chmod 2770 /control
if [ -f /control/renew ]; then
  while read -r host; do
    case "$host" in
      ''|*[!A-Za-z0-9.-]*) continue ;;
    esac
    for dir in /data/caddy/certificates/*/"$host"; do
      [ -d "$dir" ] && rm -rf "$dir" && echo "[caddy-start] removed the stored certificate of $host"
    done
  done </control/renew
  rm -f /control/renew
fi
rm -f /control/admin.sock
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
