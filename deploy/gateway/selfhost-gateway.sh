#!/bin/sh
# Sourced, not run: . deploy/gateway/selfhost-gateway.sh
# Shared self-host gateway: one pair of ports 80/443 for every self-hosted app on one server
# (Tech Radar, EA-Hub, and any later app built the same way). The SAME file ships in every app at
# deploy/gateway/selfhost-gateway.sh, next to the same deploy/gateway/router.mjs: keep the copies
# identical. Sourced by each app's selfhost/scripts/instances.sh and setup.sh; it runs under POSIX
# sh and under bash with "set -euo pipefail".
#
# The gateway reads only the name a visitor asks for (TLS SNI on 443, Host on 80) and passes the
# connection unchanged, behind a PROXY protocol line, to the Caddy of the site that owns that name.
# Each site keeps its own Caddy, certificates, database and backups; the apps share nothing else.
#
# Layout (SG_DIR: SELFHOST_GATEWAY_DIR, else the folder of the running gateway, else
# /opt/selfhost-gateway when it can be written, else ~/.selfhost-gateway):
#   sites.d/<app>--<site>.env  one file per site, written by its app (sg_register):
#       APP, SITE, TARGET (its Caddy's alias on its edge network), NETWORK (that edge network,
#       internal, joined only by the gateway and that Caddy), PROBE (the path where its Caddy
#       answers "is this name mine?"), IMAGE (that app's image: the gateway only needs its Node.js)
#   router.mjs        the newest router any registered app brought (GATEWAY_VERSION)
#   config/sites      generated: "<app>--<site> <target> <probe>" lines, re-read by the router
#   compose.yml       generated: the Compose project "selfhost-gateway"
#   gateway.env       kept: HTTP_PORT / HTTPS_PORT (e.g. 8080/8443 behind another proxy)
#
# Each app's instances.sh offers "migrate NAME --yes [--address ADDRESS]" (its single installation
# becomes a site) and "gateway join" (its sites register here): sg_move_other calls them.

SG_PROJECT=selfhost-gateway

sg_say() { printf '[gateway] %s\n' "$*"; }
sg_val() { [ -f "$1" ] || return 0; sed -n "s/^$2=//p" "$1" | tail -n 1 | sed "s/^['\"]//; s/['\"]\$//"; }
sg_version() { [ -f "$1" ] || return 0; sed -n 's/^export const GATEWAY_VERSION = \([0-9][0-9]*\);.*/\1/p' "$1" | head -n 1; }

sg_find_dir() {
  if [ -n "${SELFHOST_GATEWAY_DIR:-}" ]; then echo "$SELFHOST_GATEWAY_DIR"; return 0; fi
  _d=$(docker ps -a --filter "label=com.docker.compose.project=$SG_PROJECT" \
    --format '{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | head -n 1 || true)
  if [ -n "$_d" ] && [ -d "$_d" ]; then echo "$_d"; return 0; fi
  if [ -w /opt/selfhost-gateway ] || { [ ! -e /opt/selfhost-gateway ] && [ -w /opt ]; }; then
    echo /opt/selfhost-gateway
  else
    echo "$HOME/.selfhost-gateway"
  fi
}
SG_DIR=$(sg_find_dir)

# One change at a time, whichever app makes it (held until the calling script exits).
sg_lock() {
  mkdir -p "$SG_DIR/sites.d" "$SG_DIR/config" || return 1
  [ -z "${SG_LOCKED:-}" ] || return 0
  if command -v flock >/dev/null 2>&1; then
    exec 7>"$SG_DIR/.lock"
    flock -w 300 7 || { sg_say "another app is changing the gateway: try again in a minute" >&2; return 1; }
  fi
  SG_LOCKED=1
}

# sg_ports HTTP HTTPS: the ports of a new gateway (an existing gateway.env is kept).
sg_ports() {
  sg_lock || return 1
  [ -f "$SG_DIR/gateway.env" ] && return 0
  printf '# Ports of the shared gateway (then: instances.sh gateway restart)\nHTTP_PORT=%s\nHTTPS_PORT=%s\n' \
    "${1:-80}" "${2:-443}" >"$SG_DIR/gateway.env"
}

# sg_register APP SITE TARGET NETWORK PROBE IMAGE ROUTER_FILE
sg_register() {
  sg_lock || return 1
  case "$1--$2" in *[!a-z0-9-]*) sg_say "invalid site name $1--$2" >&2; return 1 ;; esac
  _f="$SG_DIR/sites.d/$1--$2.env"
  printf 'APP=%s\nSITE=%s\nTARGET=%s\nNETWORK=%s\nPROBE=%s\nIMAGE=%s\n' "$1" "$2" "$3" "$4" "$5" "$6" >"$_f.tmp" &&
    mv "$_f.tmp" "$_f"
  sg_router "$7"
}

# sg_unregister APP SITE
sg_unregister() {
  sg_lock || return 1
  rm -f "$SG_DIR/sites.d/$1--$2.env"
}

# sg_sites APP: the site names this app has registered.
sg_sites() {
  for _f in "$SG_DIR"/sites.d/"$1"--*.env; do
    if [ -f "$_f" ]; then sg_val "$_f" SITE; fi
  done
  return 0
}

# sg_router FILE: keep the newest router of all apps (a newer app never runs an older router).
sg_router() {
  [ -f "$1" ] || return 0
  _new=$(sg_version "$1")
  _old=$(sg_version "$SG_DIR/router.mjs")
  if [ ! -f "$SG_DIR/router.mjs" ] || [ "${_new:-0}" -gt "${_old:-0}" ]; then
    cp "$1" "$SG_DIR/router.mjs.tmp" && chmod 644 "$SG_DIR/router.mjs.tmp" && mv "$SG_DIR/router.mjs.tmp" "$SG_DIR/router.mjs"
    SG_RECREATE=1 # a file bind mount keeps the old file until the container is recreated
  fi
  return 0
}

sg_port() { # sg_port HTTP_PORT|HTTPS_PORT DEFAULT: from gateway.env
  _v=$(sg_val "$SG_DIR/gateway.env" "$1")
  echo "${_v:-$2}"
}

# sg_holder [HTTP_PORT HTTPS_PORT]: what publishes one of these ports (default: the gateway's).
# Prints a Compose project name (or a container name), "host:<program>" for a program outside
# Docker, or nothing when both are free.
# shellcheck disable=SC2120 # the arguments are optional; setup.sh passes them
sg_holder() {
  _hp=${1:-$(sg_port HTTP_PORT 80)}
  _sp=${2:-$(sg_port HTTPS_PORT 443)}
  for _p in "$_sp" "$_hp"; do
    _c=$(docker ps --filter "publish=$_p" --format '{{.Label "com.docker.compose.project"}} {{.Names}}' 2>/dev/null | head -n 1 || true)
    # "<project> <container>", or " <container>" for a container outside Compose: the first word.
    if [ -n "$_c" ]; then
      echo "$_c" | awk '{print $1}'
      return 0
    fi
  done
  if command -v ss >/dev/null 2>&1; then
    for _p in "$_sp" "$_hp"; do
      _o=$(ss -ltnpH "sport = :$_p" 2>/dev/null | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | head -n 1 || true)
      if [ -n "$_o" ] && [ "$_o" != docker-proxy ]; then echo "host:$_o"; return 0; fi
    done
  fi
  return 0
}

# sg_project_dir PROJECT: the folder a Compose project was started from.
sg_project_dir() {
  docker ps -a --filter "label=com.docker.compose.project=$1" \
    --format '{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | head -n 1 || true
}

# sg_app_root DIR: the app folder (with selfhost/scripts/instances.sh) at or above DIR.
sg_app_root() {
  _r=$1
  while [ -n "$_r" ] && [ "$_r" != / ] && [ "$_r" != . ]; do
    if [ -f "$_r/selfhost/scripts/instances.sh" ]; then echo "$_r"; return 0; fi
    _r=$(dirname "$_r")
  done
  return 0
}

sg_compose() { (cd "$SG_DIR" && docker compose -p "$SG_PROJECT" --env-file gateway.env -f compose.yml "$@"); }

sg_container() { sg_compose ps -q gateway 2>/dev/null | head -n 1 || true; }

# sg_sync: writes the site list and the Compose file from sites.d/ and makes the gateway match.
# A running gateway only joins or leaves edge networks (the other sites are not interrupted);
# it is recreated only for a newer router (SG_RECREATE=1) or when it is not running.
# Refuses when another program holds the ports (move that app behind the gateway first).
sg_sync() {
  sg_lock || return 1
  touch "$SG_DIR/gateway.env"
  _sites=""
  _nets=""
  _defs=""
  _netlist=""
  _image=""
  _first=""
  for _f in "$SG_DIR"/sites.d/*.env; do
    [ -f "$_f" ] || continue
    _name=$(basename "$_f" .env)
    _target=$(sg_val "$_f" TARGET)
    _net=$(sg_val "$_f" NETWORK)
    _probe=$(sg_val "$_f" PROBE)
    _img=$(sg_val "$_f" IMAGE)
    if [ -z "$_target" ] || [ -z "$_net" ]; then continue; fi
    docker network inspect "$_net" >/dev/null 2>&1 || docker network create --internal "$_net" >/dev/null || return 1
    _sites="$_sites$_name $_target ${_probe:-/api/selfhost/tls/allowed}
"
    _nets="$_nets      - $_net
"
    _defs="$_defs  $_net:
    external: true
"
    _netlist="$_netlist $_net"
    [ -n "$_first" ] || _first=$_img
    if [ -z "$_image" ] && [ -n "$_img" ] && docker image inspect "$_img" >/dev/null 2>&1; then _image=$_img; fi
  done
  _cid=$(sg_container)
  if [ -z "$_sites" ]; then
    if [ -n "$_cid" ]; then sg_compose down --remove-orphans >/dev/null 2>&1 || true; fi
    sg_say "no site is registered: the gateway is stopped"
    return 0
  fi
  # Keep the image the gateway runs while it is still here (no restart only to change Node.js).
  _cur=""
  if [ -n "$_cid" ]; then _cur=$(docker inspect -f '{{.Config.Image}}' "$_cid" 2>/dev/null || true); fi
  if [ -n "$_cur" ] && docker image inspect "$_cur" >/dev/null 2>&1; then _image=$_cur; fi
  _image=${_image:-$_first}
  [ -f "$SG_DIR/router.mjs" ] || { sg_say "no router in $SG_DIR (register a site first)" >&2; return 1; }
  _holder=$(sg_holder)
  if [ -n "$_holder" ] && [ "$_holder" != "$SG_PROJECT" ]; then
    sg_say "ports $(sg_port HTTP_PORT 80)/$(sg_port HTTPS_PORT 443) are used by $_holder: move it behind the gateway first (docs: several apps on one server)" >&2
    return 1
  fi
  printf '# Generated by selfhost-gateway.sh from sites.d/: <site> <its Caddy> <probe path>\n%s' "$_sites" >"$SG_DIR/config/sites.tmp" &&
    chmod 644 "$SG_DIR/config/sites.tmp" && mv "$SG_DIR/config/sites.tmp" "$SG_DIR/config/sites"
  cat >"$SG_DIR/compose.yml.tmp" <<YAML
# Generated by deploy/gateway/selfhost-gateway.sh (an app's instances.sh): the shared gateway of
# every self-hosted app on this server. Do not edit; ports in gateway.env.
name: $SG_PROJECT
services:
  gateway:
    image: $_image
    restart: unless-stopped
    init: true
    user: "0:0"
    entrypoint: []
    command: ["node", "/gateway/router.mjs"]
    environment:
      SITES_FILE: /config/sites
      STATE_FILE: /state/routes.json
      HTTP_PORT: "8080"
      HTTPS_PORT: "8443"
    ports:
      - "\${HTTP_PORT:-80}:8080"
      - "\${HTTPS_PORT:-443}:8443"
    volumes:
      - ./router.mjs:/gateway/router.mjs:ro
      - ./config:/config:ro
      - state:/state
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    cpus: 1
    mem_limit: 256m
    pids_limit: 128
    healthcheck:
      test: ["CMD", "node", "-e", "require('net').connect(8080,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"]
      interval: 15s
      timeout: 5s
      retries: 3
    networks:
      - default
$_nets
networks:
  default: {}
$_defs
volumes:
  state: {}
YAML
  mv "$SG_DIR/compose.yml.tmp" "$SG_DIR/compose.yml"
  _running=""
  if [ -n "$_cid" ] && [ "$(docker inspect -f '{{.State.Running}}' "$_cid" 2>/dev/null || true)" = true ]; then _running=1; fi
  if [ -n "$_running" ] && [ "${SG_RECREATE:-0}" != 1 ]; then
    _have=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$_cid" 2>/dev/null || true)
    for _net in $_netlist; do
      case " $_have " in *" $_net "*) ;; *) docker network connect "$_net" "$_cid" >/dev/null || return 1 ;; esac
    done
    for _net in $_have; do
      case " $_netlist ${SG_PROJECT}_default " in *" $_net "*) ;; *) docker network disconnect -f "$_net" "$_cid" >/dev/null 2>&1 || true ;; esac
    done
  elif [ "${SG_RECREATE:-0}" = 1 ]; then
    sg_compose up -d --remove-orphans --force-recreate >/dev/null || return 1
  else
    sg_compose up -d --remove-orphans >/dev/null || return 1
  fi
  SG_RECREATE=0
  sg_say "ports $(sg_port HTTP_PORT 80)/$(sg_port HTTPS_PORT 443) for: $(printf '%s' "$_sites" | cut -d' ' -f1 | tr '\n' ' ')"
}

# sg_stop_project PROJECT: stops an app's own older gateway (before the shared one takes the ports).
sg_stop_project() {
  _ids=$(docker ps -aq --filter "label=com.docker.compose.project=$1" 2>/dev/null || true)
  # shellcheck disable=SC2086 # one word per container id
  if [ -n "$_ids" ]; then docker rm -f $_ids >/dev/null; fi
  return 0
}

# sg_move_other PROJECT: another app holds the ports. Its own instances.sh moves it behind the
# shared gateway: "migrate main --yes" for a single installation (same data, a backup first,
# rollback on failure), "gateway join" for its sites behind an older gateway of its own.
# Fails, changing nothing, when that app's release does not know the shared gateway yet.
sg_move_other() {
  _dir=$(sg_project_dir "$1")
  _root=""
  [ -z "$_dir" ] || _root=$(sg_app_root "$_dir")
  _script="$_root/selfhost/scripts/instances.sh"
  if [ -z "$_root" ] || ! grep -q selfhost-gateway "$_script" 2>/dev/null; then
    sg_say "ports 80/443 are used by $1${_dir:+ ($_dir)}, which cannot join the shared gateway yet: update it to its newest release, then run this again" >&2
    return 1
  fi
  if [ "$_dir" = "$_root" ] && [ -f "$_root/.env" ]; then
    sg_say "moving $1 ($_root) behind the shared gateway: its address, data and admins stay as they are"
    (cd "$_root" && bash "$_script" migrate main --yes) || return 1
  else
    sg_say "the sites of $_root move to the shared gateway"
    (cd "$_root" && bash "$_script" gateway join) || return 1
  fi
  _h=$(sg_holder)
  if [ -n "$_h" ] && [ "$_h" != "$SG_PROJECT" ]; then
    sg_say "ports 80/443 are still used by $_h" >&2
    return 1
  fi
  return 0
}

# sg_join_address URL PREFIX: an address on this server's bare IP (https://1-2-3-4.sslip.io) is
# shared by every app, so a site that joins the gateway gets its own name under it
# (https://PREFIX.1-2-3-4.sslip.io). Any other address is returned unchanged.
sg_join_address() {
  case "$1" in
    https://[0-9]*-[0-9]*-[0-9]*-[0-9]*.sslip.io | https://[0-9]*-[0-9]*-[0-9]*-[0-9]*.sslip.io/)
      echo "https://$2.${1#https://}" | sed 's#/$##' ;;
    *) echo "$1" ;;
  esac
}
