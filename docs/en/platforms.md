# Platforms

| Platform                                        | Status in 0.1.x   | Address and HTTPS       | Backups                                |
| ----------------------------------------------- | ----------------- | ----------------------- | -------------------------------------- |
| Linux server, Docker Compose                    | Tested (1)        | Admin panel (Caddy)     | Admin panel, `backup` service          |
| Windows / Mac, Docker Desktop                   | Tested (1), trial | `localhost` or sslip.io | Admin panel, `backup` service          |
| Several sites on one server                     | Tested (1)        | Admin panel, per site   | Per site                               |
| Coolify (Compose file for Coolify)              | Tested (5)        | Coolify's proxy (HTTPS) | `backup` service, copy off the server  |
| Own Node.js + PostgreSQL                        | Tested (manual)   | Your proxy              | `backup.sh` as a service, or your own  |
| Kubernetes / Rancher (Helm)                     | Tested (2)        | Ingress + cert-manager  | CronJob ([helm.md](helm.md#backups))   |
| OpenShift (Helm, `openshift.enabled`)           | Tested (3)        | Route                   | CronJob ([helm.md](helm.md#openshift)) |
| Kubernetes without Helm (plain manifests)       | Tested (2)        | Ingress                 | CronJob                                |
| AWS ECS, Azure Container Apps, Google Cloud Run | Templates (4)     | The provider            | The provider's database backups        |

The one-command installer (`deploy/install.sh`, `deploy/install.ps1` on Windows) covers the
Linux server, Windows (Docker Desktop), Kubernetes / Rancher and OpenShift rows (on a Mac, run `./setup.sh`), and from 0.1.12 the cloud row: it installs what is missing, asks only
that platform's questions, and updates the installation when run again ([install.md](install.md#one-command)).

(1) Run end to end on Docker Desktop (Linux containers) in 0.1.2: install wizards, backups and
restore, updates with rollback, several sites behind the edge router. In 0.1.3 on Ubuntu 24.04 with
its own Docker Engine (in a container, without systemd): `prepare-server.sh`, `setup.sh`, automatic
updates from cron, SMB copies, `mount-offsite.sh disk`, several sites. In 0.1.4 on hosts booting
systemd (Ubuntu 24.04; Rocky Linux 9 with firewalld): install, restart, automatic updates from the
cron daemon, NFS copies. In 0.1.5 Debian 13 and Fedora 45 the same way. In 0.1.6 certificates
from a local ACME test server (Pebble, Let's Encrypt's test server) and the arm64 image (under
emulation). Not yet run: a real Let's Encrypt certificate on a public server. See
[CHANGELOG.md](../../CHANGELOG.md).

(2) In 0.1.7 on K3s (in a container, with the image loaded into the cluster): install, the smoke
test, ingress, pods deleted, `helm upgrade`, scheduled jobs. In 0.1.11 backups, restore, upgrades
with a backup first, the plain manifests, and Rancher 2.12 (install and upgrade through its Apps
API). Not yet on a cloud cluster.

(3) In 0.1.11 emulated on K3s: every pod under a random user id, as OpenShift's restricted-v2
assigns, and a Route resource. Not yet on a real OpenShift cluster.

(4) From 0.1.12 a template per cloud in [`deploy/cloud`](cloud.md)
(CloudFormation, Bicep, Terraform), checked offline in CI, plus `install.sh --target aws|azure|gcp`.
**None has been deployed on a live account yet.** What they rely on was tested locally: a
managed-style PostgreSQL whose owner is not a superuser, and the database address and passwords
given as separate variables (`DB_HOST`, `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD`, ...).

(5) A Compose file for Coolify (`docker-compose.coolify.yml`, [guide](coolify.md)), checked offline
in CI (`docker compose config`, no published ports) and deployed on a live Coolify server (generated address, HTTPS with Let's Encrypt, backup).

## Running on a container platform today

The image is the same for every platform. It runs as user 1000, group 0 (also under OpenShift's
random user ids) and writes only to `/data/storage`, `/backups` and `/tmp`.

- `node selfhost/scripts/start.mjs` (the default command) brings the database up to date and starts
  the site on port 3000. Set `MIGRATE_ON_START=false` and run `node selfhost/scripts/migrate.mjs`
  as a job if you prefer.
- Environment: `APP_SECRET`, `DATABASE_URL`, `DATABASE_OWNER_URL` (migrations only), `SITE_URL`,
  `RADAR_PLATFORM` (`kubernetes`, `openshift`, `cloudrun`, `ecs` or `aca`: the admin panel then
  leaves the address and backups to the platform), `TRUST_PROXY_HOPS` (proxies in front that add
  `X-Forwarded-For`), `DATABASE_SSL=require` for managed databases.
- `/data/storage` must be a persistent volume shared by all replicas (ReadWriteMany), or run one
  replica.
- Scheduled jobs: one CronJob per job running `node selfhost/scripts/run-job.mjs <job>` with
  `JOB_BASE_URL` pointing at the service; the job list and schedules are in
  `selfhost/scripts/jobs.mjs`.
- Health: `GET /_selfhost/v1/health`.
