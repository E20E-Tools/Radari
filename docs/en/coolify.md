# Coolify

[Coolify](https://coolify.io) is a self-hosted platform that deploys Docker Compose projects from Git,
with its own proxy (Traefik) for domains and HTTPS. Tech Radar runs on it from a ready-made Compose
file, `docker-compose.coolify.yml`: the same services as the normal installation (database, site,
scheduled jobs, daily backup), without the bundled Caddy, because Coolify's proxy already listens
on ports 80 and 443.

!!! note "Status"
The file is checked in CI (`docker compose config`, no published ports). It has **not** been
deployed on a live Coolify server yet; report what you find in an issue.

## Before you start

- A server with Coolify (v4) running, and a domain name pointing at it (an `A` record).
- Do not run the normal installer (`setup.sh`) on the same server's ports 80 and 443: Coolify owns them.

## Deploy

1. In Coolify: **New Resource > Public Repository**, address
   `https://github.com/E20E-Tools/tech-radar-selfhost`, branch `main`.
2. **Build Pack: Docker Compose**. **Docker Compose Location:** `/docker-compose.coolify.yml`.
   Keep the **Base Directory** as `/`: the backup service reads `selfhost/backup/backup.sh` from the clone.
3. Open the **app** service and set **Domains** to `https://radar.example.com:3000` (your address,
   with `:3000` so the proxy forwards to the site's port).
4. In **Environment Variables** set the values below, then press **Deploy**.
5. When the deployment is healthy, create the first administrator:

   In Coolify open the **app** service > **Terminal** and run:

   ```sh
   node selfhost/scripts/setup-code.mjs
   ```

   Open `https://radar.example.com/setup` and enter the code.

## Settings

| Variable                               | Required | Meaning                                                                         |
| -------------------------------------- | -------- | ------------------------------------------------------------------------------- |
| `SITE_URL`                             | yes      | The public address, the same as the domain above, without a trailing slash      |
| `APP_SECRET`                           | yes      | Root key: `openssl rand -hex 32`. Keep a copy; never change it                  |
| `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD` | yes      | Two different long random passwords (`openssl rand -hex 24`)                    |
| `RADAR_VERSION`                        | no       | A release tag such as `1.0.19` (default `latest`); pin one for production       |
| `TRUST_PROXY_HOPS`                     | no       | `1` (default) for Coolify alone; `2` if Cloudflare or another proxy is in front |
| `BACKUP_HOUR`, `BACKUP_KEEP_DAYS`      | no       | Daily backup time (UTC) and how long daily backups are kept                     |
| `SMTP_*`, `OPENAI_API_KEY`, ...        | no       | Mail and AI providers, as in [Install](install.md#settings-env)                 |

Set the secrets once. After the first deployment do not change `APP_SECRET` or the `DB_*`
passwords in Coolify: the database keeps the passwords it was created with, and backups need the
same ones.

## What differs from the normal installation

- The admin panel runs in `RADAR_PLATFORM=manual` mode: it shows the backup history but leaves the
  address, HTTPS and certificate renewal to Coolify. Change the address in Coolify (Domains) and in
  `SITE_URL`, then redeploy.
- Daily backups still run (the `backup` service) into the `backups` volume of this resource. Copy
  them off the server yourself (for example with a scheduled job that copies the volume to another
  machine); how to restore a backup is in [Backups and restore](backups.md).
- The site restarts itself after a restore: keep `restart: unless-stopped` as in the file.

## Update

Change `RADAR_VERSION` to the new tag and press **Deploy** (or redeploy with `latest`). The site
brings the database up to date on start. Take a backup first: **Server administration > Backups**,
or copy the newest file from the `backups` volume.

## Several sites

Deploy the same repository again as a second Coolify resource with its own domain and its own
variables: each one gets its own database and volumes.

## Troubleshooting

| Symptom                                | Check                                                                                        |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| "No available server" / 502            | The domain on the `app` service must end with `:3000`, and the app container must be healthy |
| A required variable is missing         | Set `SITE_URL`, `APP_SECRET`, `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD` and deploy again        |
| Sign-in or rate limits see one address | Wrong `TRUST_PROXY_HOPS`: set 2 behind Cloudflare, 1 otherwise                               |
| The backup service does not start      | **Base Directory** must be `/` so `selfhost/backup/backup.sh` exists in the deployed folder  |
