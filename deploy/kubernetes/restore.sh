#!/usr/bin/env bash
# Tech Radar on Kubernetes: restore a backup from the <release>-backups volume.
#
#   deploy/kubernetes/restore.sh radar-20261204-020000-daily.tar [-n tech-radar] [-r tech-radar] [--yes]
#
# It stops the app (and the scheduled jobs), runs the chart's backup job in restore mode, and starts
# the app again. backup.sh first proves the file with a restore test and takes a "pre-restore"
# backup, so a failed or wrong restore can be undone by restoring that file. The file names are
# listed in Server administration > Backups.
set -euo pipefail

FILE="" NAMESPACE=tech-radar RELEASE=tech-radar YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    -n|--namespace) NAMESPACE=${2:?}; shift ;;
    -r|--release) RELEASE=${2:?}; shift ;;
    -y|--yes) YES=1 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    -*) echo "unknown option $1" >&2; exit 1 ;;
    *) FILE=$1 ;;
  esac
  shift
done
FILE=$(basename "${FILE:?usage: restore.sh FILE.tar [-n namespace] [-r release] [--yes]}")
case "$FILE" in *.tar) ;; *) echo "not a backup file name: $FILE" >&2; exit 1 ;; esac
case "$RELEASE" in *tech-radar*) full=$RELEASE ;; *) full=$RELEASE-tech-radar ;; esac
k() { kubectl -n "$NAMESPACE" "$@"; }

k get cronjob "$full-backup" >/dev/null || { echo "no CronJob $full-backup in $NAMESPACE (backup.enabled=false?)" >&2; exit 1; }
if [ "$YES" != 1 ]; then
  echo "Restore $FILE into the release $RELEASE in $NAMESPACE?"
  echo "The site stops for a few minutes, and its database and uploaded files are replaced."
  printf 'Type the release name to continue: '
  read -r answer </dev/tty
  [ "$answer" = "$RELEASE" ] || { echo "Stopped."; exit 1; }
fi

web=$(k get deploy "$full" -o jsonpath='{.spec.replicas}')
cron=$(k get deploy "$full-cron" -o jsonpath='{.spec.replicas}' 2>/dev/null || echo "")
start_again() {
  echo "Starting the app again"
  [ -z "$cron" ] || k scale deploy "$full-cron" --replicas="$cron" >/dev/null
  k scale deploy "$full" --replicas="${web:-1}" >/dev/null
  k rollout status deploy "$full" --timeout=15m
}
trap start_again EXIT

echo "Stopping the app"
[ -z "$cron" ] || k scale deploy "$full-cron" --replicas=0 >/dev/null
k scale deploy "$full" --replicas=0 >/dev/null
k wait --for=delete pod -l "app.kubernetes.io/instance=$RELEASE,app.kubernetes.io/component=web" --timeout=5m || true

# The backup job, changed for a restore: the uploads volume writable, no affinity to the (stopped)
# web pod, and on clusters with fixed user ids the app's user (1000, group 0) so it can replace the
# app's files, with the postgres group (70) for the backups volume. OpenShift assigns one user id to
# every pod of the namespace, so its settings stay.
job="$full-restore-$(date -u +%Y%m%d%H%M%S)"
patch='[{"op":"replace","path":"/spec/template/spec/containers/0/command","value":["/bin/sh","/opt/backup/backup.sh","once","restore","'"$FILE"'"]},
{"op":"replace","path":"/spec/template/spec/containers/0/volumeMounts/2","value":{"name":"storage","mountPath":"/data/storage"}},
{"op":"add","path":"/spec/template/spec/affinity","value":{}},
{"op":"replace","path":"/spec/backoffLimit","value":0}'
if [ -n "$(k get cronjob "$full-backup" -o jsonpath='{.spec.jobTemplate.spec.template.spec.securityContext.runAsUser}')" ]; then
  patch="$patch"',{"op":"replace","path":"/spec/template/spec/securityContext","value":{"runAsNonRoot":true,"runAsUser":1000,"runAsGroup":0,"supplementalGroups":[70],"seccompProfile":{"type":"RuntimeDefault"}}}'
fi
k create job "$job" --from="cronjob/$full-backup" --dry-run=client -o json |
  kubectl patch --local -f - --type=json -p "$patch]" -o json |
  k apply -f - >/dev/null
echo "Restoring $FILE (job $job)"
for _ in $(seq 1 720); do # up to an hour
  done_=$(k get job "$job" -o jsonpath='{.status.succeeded}{.status.failed}')
  [ -z "$done_" ] || break
  sleep 5
done
k logs "job/$job" | tail -n 5
[ "$(k get job "$job" -o jsonpath='{.status.succeeded}')" = 1 ] || { echo "The restore failed: see the lines above." >&2; exit 1; }
echo "Restored. The app brings the database up to date when it starts."
