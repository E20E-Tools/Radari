# Kubernetes, Rancher and OpenShift (Helm)

The chart in `deploy/helm/tech-radar` runs the site, its PostgreSQL 17 (or your own), the scheduled
jobs and daily backups. The address and HTTPS come from your ingress (and cert-manager), or from a
Route on OpenShift.

## Install

The one-command installer does these steps for you (it installs kubectl and helm when missing, asks
the address and the cert-manager issuer, and updates the release when run again):
`curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.sh | bash -s -- --target kubernetes`
(`--target openshift` on OpenShift; it also notices an OpenShift cluster by itself).

The chart and the image are published to GitHub Container Registry. While those packages are
private, log in with a token that has `read:packages` and give the cluster the same access with a
pull secret (once they are public, skip the login and the secret):

```sh
helm registry login ghcr.io -u YOUR-GITHUB-USER          # paste the token when asked
kubectl create namespace tech-radar
kubectl -n tech-radar create secret docker-registry ghcr-pull --docker-server=ghcr.io \
  --docker-username=YOUR-GITHUB-USER --docker-password=THE-TOKEN
helm upgrade --install tech-radar oci://ghcr.io/e20e-tools/charts/tech-radar --version 0.1.11 \
  -n tech-radar --set 'imagePullSecrets[0].name=ghcr-pull' \
  --set siteUrl=https://radar.example.com \
  --set ingress.enabled=true --set ingress.host=radar.example.com \
  --set ingress.tls=true --set ingress.annotations."cert-manager\.io/cluster-issuer"=letsencrypt
```

Then print the one-time setup code and create the first administrator at
`https://radar.example.com/setup`:

```sh
kubectl -n tech-radar exec deploy/tech-radar -- node selfhost/scripts/setup-code.mjs
```

The first start creates the database (one to three minutes). With no ingress, try it with
`kubectl -n tech-radar port-forward svc/tech-radar 8080:80` and `siteUrl=http://localhost:8080`.

From a checkout of the release tag, `./deploy/helm/tech-radar` works the same as the published
chart. The chart uses `ghcr.io/e20e-tools/tech-radar-selfhost:<version>` (amd64 and arm64); to use
your own registry, push the image there and set `image.repository`.

## What it creates

| Object                                    | Purpose                                                  |
| ----------------------------------------- | -------------------------------------------------------- |
| Deployment `<release>`                    | The site (port 3000); brings the database up to date     |
| Deployment `<release>-cron`               | Scheduled jobs, the same list as the compose `cron`      |
| StatefulSet `<release>-postgres` + volume | PostgreSQL 17 (`postgres.enabled=false` for your own)    |
| Cluster `<release>-pg` (CloudNativePG)    | Instead of the StatefulSet with `postgres.cloudnativepg` |
| Volume `<release>-storage`                | Uploaded files (kept on uninstall)                       |
| Secret `<release>`                        | Keys and passwords, generated once (kept on uninstall)   |
| CronJob `<release>-backup` + volume       | Daily backups into `<release>-backups` (kept)            |
| Job `<release>-backup-before-upgrade`     | A backup before each `helm upgrade` (a hook)             |
| Service, Ingress (optional)               | `ingress.enabled`, `ingress.host`, `ingress.tls`         |
| Route (OpenShift)                         | `openshift.enabled`, `openshift.route.host`              |

The pods run as user 1000, group 0 (the database and backups as user 70) with no added privileges.
On OpenShift the chart sets no user ids: the cluster assigns them (restricted-v2).

## Settings

All keys are in [values.yaml](../../deploy/helm/tech-radar/values.yaml). The main ones:

- `siteUrl` (required): the address people open.
- `secrets.appSecret`, `secrets.dbOwnerPassword`, `secrets.dbAppPassword`: empty = generated on
  the first install and kept on upgrades. Never change `appSecret` afterwards. Passwords: letters
  and digits. With `secrets.create=false`, `secrets.existingSecret` names your own Secret with the
  keys `app-secret`, `db-owner-password`, `db-app-password` (and optionally `smtp-password`,
  `openai-api-key`, `groq-api-key`, `openrouter-api-key`).
- `smtp.*`, `ai.*`: mail and AI providers (optional; secret values are kept once set).
- `externalDatabase.*` with `postgres.enabled=false`: PostgreSQL 16 or 17 with `pgcrypto`; the
  owner user creates the schema and the app's own login role (`radar_app`); `ssl: require` for
  managed databases.
- `trustProxyHops`: proxies in front of the app that add `X-Forwarded-For` (the ingress = 1).

## PostgreSQL high availability (CloudNativePG)

With the [CloudNativePG](https://cloudnative-pg.io) operator installed in the cluster,
`postgres.cloudnativepg.enabled=true` runs the database as a CloudNativePG `Cluster`
(`<release>-pg`, 3 instances by default) instead of the single StatefulSet. The site connects to
its read-write service (`<release>-pg-rw`), so a failover moves the site to the new primary.

```sh
helm upgrade --install tech-radar <chart> -n tech-radar --create-namespace   --set siteUrl=https://radar.example.com   --set postgres.cloudnativepg.enabled=true --set postgres.cloudnativepg.instances=3
```

- The owner `radar_owner` takes its password from the release Secret (`db-owner-password`, copied
  into `<release>-pg-owner`). With `secrets.create=false`, also create a `kubernetes.io/basic-auth`
  Secret `<existingSecret>-pg-owner` with `username: radar_owner` and the same password.
- `postgres.cloudnativepg.imageName` (empty = `ghcr.io/cloudnative-pg/postgresql:17`) must stay on
  the same major version as `postgres.image`, which the backup jobs use.
- The daily backups and their restore test work as before. `postgres.cloudnativepg.backup` takes
  CloudNativePG's own `backup` section (WAL archiving to object storage, point-in-time recovery);
  `postgres.cloudnativepg.podMonitor` adds a PodMonitor for the Prometheus Operator.
- To change the owner's password, put the same new value in `db-owner-password` (release Secret)
  and in `password` of `<release>-pg-owner`; CloudNativePG sets it on `radar_owner`. Then restart
  the site. (The `sts/<release>-postgres` command under Updates is for the built-in database.)
- Choose it when you install. Switching an existing release does not move its data: back up,
  install the new mode, then restore the backup.
- Tested in CI on kind with 2 instances: install, a backup and its restore test, and the site's
  database connection reaching the new primary after the old one is deleted.

## Updates

Run the same `helm upgrade --install` command with the new `--version` (or from a checkout of the
new release tag) and your values, or `--reset-then-reuse-values` to keep them (not
`--reuse-values`: it leaves out the defaults of settings added since, and the upgrade fails); the
site brings the database up to date when it starts. The pre-upgrade hook creates a backup and
verifies it in a temporary database before changing the release. The first upgrade from 0.1.10 or
older has no backup volume yet, so take a backup by hand.

## Backups

A CronJob (`backup.schedule`, default 02:00 in `cron.timeZone`, UTC) writes one `.tar` file (the
database dump and the uploaded files) to the `<release>-backups` volume, keeps daily copies
`backup.keepDays` days, and every Sunday restores the newest one into a scratch database to prove it
works. It is the same `backup.sh` as on Docker, so Server administration lists every backup and its
result. Pre-upgrade copies stay until you delete them. Back up now:

```sh
kubectl -n tech-radar create job --from=cronjob/tech-radar-backup backup-now
```

Run on the same day as the daily backup, that job takes a manual backup (kept until you delete it).

Copy a backup out of the cluster (the web pod mounts the volume read-only at `/backups` when
`replicaCount` is 1; the image has no shell or `tar`, so `kubectl cp` does not work):

```sh
kubectl -n tech-radar exec deploy/tech-radar -c app -- node -e \
  "require('fs').createReadStream('/backups/' + process.argv[1]).pipe(process.stdout)" FILE.tar > FILE.tar
```

Also keep a copy of the Secret `<release>` (without `app-secret`, sessions and saved keys cannot be
read) and, for disaster recovery, snapshot the volumes with your cluster's tools (Velero, the
storage's snapshots). `backup.enabled=false` turns the CronJob and the hook off.

To restore, see [backups.md](backups.md#on-kubernetes).

**Off-server copies** (S3, SFTP, WebDAV, SMB) are set up in Server administration > Backups, as on
Docker. The site pod copies each new backup, so it needs the backups volume: one site pod
(`replicaCount: 1`, no autoscaling). **Encrypt them** with `backup.encryption.publicKey` (see
[backups.md](backups.md#encrypted-off-server-copies)); the copies then leave as `FILE.tar.enc`.

## Secrets

The Secret `<release>` holds `app-secret`, `db-owner-password`, `db-app-password` and, with
metrics, `metrics-token`. Never change `app-secret`: sessions, signed links and saved keys depend
on it. To change a password (when you set it with `--set` or in your values, change it there
instead and run `helm upgrade`):

```sh
NS=tech-radar R=tech-radar
new=$(openssl rand -hex 24)
# The app's database password: the site sets it on radar_app when it starts.
kubectl -n $NS patch secret $R --type merge -p "{\"stringData\":{\"db-app-password\":\"$new\"}}"
kubectl -n $NS rollout restart deploy/$R
# The owner's password (built-in PostgreSQL): change it in the database first, then in the Secret.
kubectl -n $NS exec sts/$R-postgres -- psql -U radar_owner -d radar -c "alter role radar_owner with password '$new'"
kubectl -n $NS patch secret $R --type merge -p "{\"stringData\":{\"db-owner-password\":\"$new\"}}"
kubectl -n $NS rollout restart deploy/$R
```

With an external database, change the owner's password with the provider's tools, then patch the
Secret the same way. The metrics token: patch `metrics-token`, restart the site, and give the new
value to Prometheus. On Docker, `selfhost/scripts/rotate-secrets.sh` does all of this
([updating.md](updating.md#secrets)).

## Monitoring

`metrics.enabled=true` turns on `/metrics` (Prometheus text format) behind a bearer token, the
`metrics-token` key of the Secret (generated once). The metrics: `radar_up`, `radar_database_up`,
`radar_database_ping_seconds`, `radar_http_requests_total`, memory and uptime, and the backup
state (`radar_backup_last_success_timestamp_seconds`, `..._last_failure_...`,
`radar_backup_restore_test_failed`, `radar_backup_offsite_failed`).

With the [Prometheus Operator](https://prometheus-operator.dev/) (kube-prometheus-stack) the chart
also creates, each switchable under `metrics.*`:

- a **ServiceMonitor** (`serviceMonitor.labels`: the labels your Prometheus selects on);
- a **PrometheusRule**: site or database down, slow database, high memory
  (`prometheusRule.memoryBytes`), no successful backup for two days, failed backup, failed restore
  test, failed off-server copy;
- a **Grafana dashboard** as a ConfigMap with the label `grafana_dashboard: "1"` (picked up by the
  Grafana sidecar).

Without the operator, set `metrics.serviceMonitor.enabled=false` and
`metrics.prometheusRule.enabled=false`, and scrape `http://<release>.<namespace>/metrics` (the Service, port 80) with
`Authorization: Bearer <metrics-token>`. On Docker, set `METRICS_TOKEN` in `.env`.

## Scaling and network policies

- `autoscaling.enabled=true`: a HorizontalPodAutoscaler (`minReplicas` 2, `maxReplicas` 6, CPU 70%).
  Every pod must reach the uploaded files, so it needs `storage.accessMode=ReadWriteMany` (the chart
  refuses otherwise). Backups still run as CronJobs; off-server copies need one site pod.
- `podDisruptionBudget.enabled` (on by default): with more than one site pod, keeps one running while
  nodes are drained.
- `networkPolicy.enabled=true`: the site accepts connections on its port only from this release's
  pods and from the namespaces in `networkPolicy.ingressNamespaceSelectors` (your ingress
  controller, the OpenShift router, monitoring; empty = every namespace); the built-in PostgreSQL
  only from this release's pods. Outgoing traffic (mail, AI providers, off-server copies) is not
  limited.

## Rancher

The chart carries a Rancher form (`questions.yaml`): site address, ingress, storage, backups, mail
and AI keys. Two ways:

- **Installer**: run the one-command installer in Rancher's **kubectl shell**. The release shows
  under **Apps → Installed Apps**.
- **Apps → Repositories → Create**: target **HTTP(s) URL to an index**,
  `https://e20e-tools.github.io/tech-radar-selfhost` (the classic Helm repository, public), or
  **OCI repository** `oci://ghcr.io/e20e-tools/charts/tech-radar` (Rancher 2.9 or newer; while the
  package is private add a registry secret). Then **Apps → Charts → Tech Radar → Install** shows
  the form. While the image is private, the namespace still needs the pull secret above
  (`imagePullSecrets`).

Outside Rancher the same repository works with `helm repo add tech-radar
https://e20e-tools.github.io/tech-radar-selfhost`.

## Signing the chart (maintainers)

The Publish workflow signs the chart with GPG when the repository has a `HELM_SIGNING_KEY` secret
(an armored private key) and, if the key has one, `HELM_SIGNING_PASSPHRASE`. It then publishes
`tech-radar-X.Y.Z.tgz.prov` and `pgp-public-key.asc` next to `index.yaml`, and stamps
`artifacthub.io/signKey` so Artifact Hub shows the chart as signed. Without the secret the chart is
published unsigned, as before (the OCI chart is always signed with cosign). To create a key:

```sh
gpg --quick-gen-key "E20E-Tools Helm charts <ea@e20e.tools>" rsa4096 sign 2y
gpg --armor --export-secret-keys "E20E-Tools Helm charts" | gh secret set HELM_SIGNING_KEY -R E20E-Tools/tech-radar-selfhost
gh secret set HELM_SIGNING_PASSPHRASE -R E20E-Tools/tech-radar-selfhost   # paste the passphrase
```

Keep a copy of the key offline; a new key needs no other change.

## OpenShift

`--set openshift.enabled=true` gives the pods no fixed user ids (OpenShift's restricted-v2 assigns
them), uses the Debian `postgres:17` image (it runs under any user id), and replaces the Ingress
with a Route (edge TLS with the router's certificate, HTTP redirected to HTTPS):

```sh
helm upgrade --install tech-radar oci://ghcr.io/e20e-tools/charts/tech-radar -n tech-radar --create-namespace \
  --set openshift.enabled=true --set openshift.route.host=radar.apps.example.com \
  --set siteUrl=https://radar.apps.example.com
```

The installer finds the cluster's apps domain and offers `<release>-<namespace>.<apps domain>`.

## Without Helm (plain manifests)

`deploy/kubernetes/tech-radar.yaml` is the chart rendered with its defaults (regenerated by
`deploy/kubernetes/render.sh`). It expects a Secret you create:

```sh
kubectl apply -f deploy/kubernetes/namespace.yaml
cp deploy/kubernetes/secret.example.yaml my-secret.yaml   # outside the repository; replace every CHANGE_ME
kubectl apply -f my-secret.yaml
kubectl apply -n tech-radar -f deploy/kubernetes/tech-radar.yaml
```

Edit `SITE_URL` and the Ingress host in the file first. Helm is easier to update.

## Tested

In 0.1.7 on K3s 1.34 (in a container, with the image loaded into the cluster): install (ready in
27 seconds), the smoke test through a port forward, the site through the Traefik ingress, the app
and database pods deleted, `helm upgrade` (the Secret unchanged, the administrator still signs in),
scheduled jobs running. Not yet run: Rancher's Apps page, a cloud cluster, `postgres.enabled=false`
with an external database, `secrets.create=false`. After publishing: the chart installed from
`oci://ghcr.io/e20e-tools/charts/tech-radar` on a new K3s cluster, the smoke test passed.

In 0.1.11 on K3s 1.34: upgrade from the 0.1.10 chart (no pre-upgrade backup yet, the backups volume
created and bound), a backup from the CronJob (listed in `selfhost.backups`), a second run the same
day (a manual backup), the restore test in the cluster, a second upgrade (the pre-upgrade backup taken),
`helm test`, a backup copied out byte for byte, `restore.sh` (a table and a file added after the
backup were gone, the pre-restore copy taken, the site back). OpenShift mode with every pod under a
random user id (1000680000, as restricted-v2 assigns) and a Route resource: the site, the health
test and a backup with the Debian `postgres:17` image. The plain manifests with a hand-made Secret:
the site and a backup. On Rancher 2.12 (its own cluster): the chart repository added as a
ClusterRepo, the form (`questions.yaml`) and readme read through Rancher's catalog API, an install
and an upgrade through Rancher's Apps API (Rancher's `global` values pass the schema), a backup and
the pre-upgrade backup. Not run: a real OpenShift cluster (nor `restore.sh` in OpenShift mode), a
cloud cluster.
