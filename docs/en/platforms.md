# Platforms

| Platform                                        | Status in 0.1.x    | Address and HTTPS       | Backups                               |
| ----------------------------------------------- | ------------------ | ----------------------- | ------------------------------------- |
| Linux server, Docker Compose                    | Preview (1)        | Admin panel (Caddy)     | Admin panel, `backup` service         |
| Windows / Mac, Docker Desktop                   | Preview (1), trial | `localhost` or sslip.io | Admin panel, `backup` service         |
| Several sites on one server                     | Preview (1)        | Admin panel, per site   | Per site                              |
| Own Node.js + PostgreSQL                        | Tested (manual)    | Your proxy              | `backup.sh` as a service, or your own |
| Kubernetes / Rancher (Helm)                     | Not packaged yet   | Ingress + cert-manager  | CronJob (planned)                     |
| OpenShift                                       | Not packaged yet   | Route                   | CronJob (planned)                     |
| AWS ECS, Azure Container Apps, Google Cloud Run | Not packaged yet   | The provider            | The provider's database backups       |

(1) Built and checked, but not yet run end to end under Docker for 0.1.x (see
[CHANGELOG.md](../../CHANGELOG.md)). The parts underneath (app, backups, Caddy, edge router) were
run directly on the test machine.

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
