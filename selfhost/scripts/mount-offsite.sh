#!/bin/sh
# Tech Radar self-hosted: mounts an NFS share or a second disk at ./offsite-folder, where the
# "Mounted folder" off-server copy (Server administration > Backups) writes. Run once, as root:
#   sudo selfhost/scripts/mount-offsite.sh nfs fileserver.example.com:/exports/radar
#   sudo selfhost/scripts/mount-offsite.sh disk /dev/sdb1
# The mount is added to /etc/fstab with "nofail" (the server still starts without it) and is
# mounted before Docker starts. Copies stop with an error while it is not mounted.
set -eu
cd "$(dirname "$0")/../.."
say() { printf '[offsite] %s\n' "$*"; }
die() { say "Error: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run as root (sudo)"
kind="${1:-}"; source="${2:-}"
[ -n "$source" ] || die "usage: mount-offsite.sh nfs HOST:/PATH | disk /dev/DEVICE"
target="$(pwd)/offsite-folder"
mkdir -p "$target"
# In a site moved by instances.sh migrate, offsite-folder links to the mounted folder.
# readlink, not cd: root may not enter an NFS share (root_squash).
target=$(readlink -f "$target")
# At boot, systemd mounts the folder before starting Docker (with nofail, Docker still starts when
# the share is unreachable; then copies stop with an error, see .not-mounted below).
order="nofail,x-systemd.before=docker.service,x-systemd.mount-timeout=30"
case "$kind" in
  nfs)
    command -v mount.nfs >/dev/null 2>&1 || die "install the NFS client first (nfs-common or nfs-utils)"
    # soft: when the file server is gone, a copy fails after about 30 seconds (timeo is in tenths
    # of a second, three tries) instead of waiting forever; a failed copy is retried later.
    line="$source $target nfs defaults,_netdev,soft,timeo=100,retrans=2,$order 0 0" ;;
  disk)
    [ -b "$source" ] || die "$source is not a disk device"
    fstype=$(blkid -o value -s TYPE "$source" 2>/dev/null || true)
    [ -n "$fstype" ] || die "$source has no file system (format it first, for example: mkfs.ext4 $source)"
    uuid=$(blkid -o value -s UUID "$source")
    # A missing disk delays Docker (and the site) by at most 30 seconds at boot, not systemd's 90.
    line="UUID=$uuid $target $fstype defaults,$order,x-systemd.device-timeout=30 0 2" ;;
  *) die "the first argument is nfs or disk" ;;
esac
existing=$(awk -v t="$target" '$2 == t { print $1 }' /etc/fstab | head -n 1)
want=${line%% *}
if [ -z "$existing" ]; then
  printf '%s\n' "$line" >>/etc/fstab
elif [ "$existing" != "$want" ]; then
  die "/etc/fstab already mounts $existing at $target. To use $source instead: sudo umount $target, remove that line from /etc/fstab, then run this again."
elif ! grep -qxF "$line" /etc/fstab; then
  # Same source, options from an older version: replace the line.
  tmp=$(mktemp)
  awk -v t="$target" -v l="$line" '$2 == t { print l; next } { print }' /etc/fstab >"$tmp"
  cat "$tmp" >/etc/fstab && rm -f "$tmp"
  say "updated the /etc/fstab line for $target"
fi
command -v systemctl >/dev/null 2>&1 && systemctl daemon-reload 2>/dev/null || true
if mountpoint -q "$target"; then
  say "$target is already mounted; checking it again"
  # Mounted by an earlier version: put the marker in the folder under the mount, reached through a
  # non-recursive bind of the parent folder (it does not include the mount itself).
  under=$(mktemp -d)
  if mount --bind "$(dirname "$target")" "$under" 2>/dev/null; then
    chmod 755 "$under/$(basename "$target")" 2>/dev/null || true
    : >"$under/$(basename "$target")/.not-mounted" 2>/dev/null || true
    umount "$under"
  fi
  rmdir "$under"
else
  # Seen by the app only when the share is not mounted over the folder (offsite.ts checks it).
  # The app (user 1000) must be able to look inside: setup.sh created the folder under umask 077.
  chmod 755 "$target"
  : >"$target/.not-mounted"
  mount "$target" || die "mounting failed; check the share and /etc/fstab"
fi
# The app runs as user 1000, group 0. On NFS, root usually may not change the owner (root_squash):
# then the file server must let user id 1000 write.
if [ "$(stat -c %u "$target")" != 1000 ]; then
  chown 1000:0 "$target" 2>/dev/null && chmod 2770 "$target" 2>/dev/null ||
    say "the owner of the share cannot be set from here (normal on NFS); checking that the app can write"
fi
docker_root=$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)
if [ "$(stat -c %d "$target")" = "$(stat -c %d "$docker_root" 2>/dev/null)" ]; then
  say "warning: this folder is on the same disk as the backups; it does not protect against losing that disk"
fi
# A running container keeps seeing the folder as it was before the mount: start a new one.
docker compose up -d --force-recreate app >/dev/null 2>&1 || die "restarting the app failed: docker compose logs app"
# The app must see the mounted file system itself (same device number), not the folder under it.
# The host only compares numbers: root may not read an NFS share (root_squash).
app_dev=$(docker compose exec -T app node -e "process.stdout.write(String(require('fs').statSync('/offsite').dev))" 2>/dev/null || true)
[ "$app_dev" = "$(stat -c %d "$target")" ] ||
  die "the app does not see the mounted folder (restart Docker and run this again)"
docker compose exec -T app node -e "require('fs').writeFileSync('/offsite/.write-test','ok');require('fs').unlinkSync('/offsite/.write-test')" >/dev/null 2>&1 ||
  die "the app (user id 1000) cannot write to $source. Let user id 1000 write there (on an NFS server, for example: chown 1000 on the exported folder), then run this again."
say "mounted $source at $target; choose \"Mounted folder\" in Server administration > Backups"
