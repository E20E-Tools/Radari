# Coolify

[Coolify](https://coolify.io) is a self-hosted platform that deploys Docker Compose projects from Git,
with its own proxy (Traefik) for addresses and HTTPS. Tech Radar runs on it from a ready-made Compose
file, `docker-compose.coolify.yml`: the same services as the normal installation (database, site,
scheduled jobs, daily backup), without the bundled Caddy, because Coolify's proxy already listens
on ports 80 and 443.

**Nothing has to be typed.** Coolify generates the passwords, the secret key and a public address
for you; mail, AI providers and your own domain are optional and can be set later.

!!! note "Status"
The file is checked in CI (`docker compose config` with no variables set, no published ports) and was
deployed on a live Coolify server (v4, Docker 29, generated `sslip.io` address): database, site,
scheduled jobs and the daily backup start, and HTTPS gets a Let's Encrypt certificate.

## Quick start

1. In Coolify: **New Resource > Public Repository**, paste
   `https://github.com/E20E-Tools/tech-radar-selfhost/tree/coolify` and press **Check Repository**.
   Coolify has no one-click "deploy" link; this address is the one link you need. (The `coolify`
   branch is generated from `main`: its `docker-compose.yml` is the Coolify file, so Coolify picks it
   without being told.)
2. **Build Pack: Docker Compose** is already selected. Press **Continue**.
3. **Use HTTPS (recommended).** Open **Domains** on the `app` service (**Configuration > Manage
   Domains > ... > Edit**), set **Protocol** to `https` and **Save**. Coolify's proxy then gets a free
   Let's Encrypt certificate (about a minute after the first deployment). Skip this only if the
   server cannot be reached from the internet on ports 80 and 443 (a closed network): the site then
   works over plain HTTP.
4. Press **Deploy**.
5. Open the link Coolify shows for the **app** service. In the deployment log of the `app` service a
   line says `First administrator: open <address>/setup and enter the code XXXXX-XXXXX`: open that
   address, enter the code and create the first administrator.

That is all. The code stops working once an administrator exists; Coolify's **Terminal** on the
`app` service can print it again with `node selfhost/scripts/setup-code.mjs`.

Starting from `main` instead of the `coolify` branch also works: pick `docker-compose.coolify.yml`
as the **Docker Compose Location** (Coolify preselects `docker-compose.yml`, the normal install).

## What Coolify generates for you

| Value                       | Where it comes from                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Secret key (`APP_SECRET`)   | Generated on the first deployment and kept: signs sessions, derives the other keys                         |
| Database passwords          | Generated on the first deployment and kept; the database is reachable only inside Coolify's Docker network |
| Public address (`SITE_URL`) | The address Coolify gives the `app` service, with the protocol you chose (`sslip.io` by default)           |
| Mail, AI providers          | Empty: the site works without them                                                                         |

A server on your own network gets an address that works inside that network (or wherever you
forward the server's ports). A free HTTPS certificate needs a name that resolves from the internet
and ports 80 and 443 open to it. On a closed network keep `http`.

## Change things later

All of this can be done after the first deployment, in any order.

- **Your own address:** in Coolify, **Domains** on the `app` service, for example
  `https://radar.example.com:3000` (the `:3000` is the site's port), point the name's DNS at the server, then **Redeploy**. The site address and the HTTPS route follow it.
- **Mail:** in the site, **Server administration > Mail** (no redeploy), or the `SMTP_*` variables.
- **AI providers:** the `OPENAI_API_KEY`, `GROQ_API_KEY` and `OPENROUTER_API_KEY` variables.
- **Version:** set `RADAR_VERSION` to a release tag such as `1.0.20` (default `latest`) and redeploy.
- **Several proxies:** `TRUST_PROXY_HOPS` is `1` (Coolify alone); set `2` behind Cloudflare.
- **Do not change** `APP_SECRET` or the database passwords after the first deployment: the database
  keeps the passwords it was created with, and backups need the same ones.

## What differs from the normal installation

- The admin panel runs in `RADAR_PLATFORM=manual` mode: it shows the backup history but leaves the
  address, HTTPS and certificate renewal to Coolify.
- Daily backups still run (the `backup` service) into the `backups` volume of this resource. Copy
  them off the server yourself (for example with a scheduled job that copies the volume to another
  machine); how to restore a backup is in [Backups and restore](backups.md).
- The backup script is copied into the Compose file (Coolify deletes the cloned repository after a
  deployment, so a file from the repository cannot be mounted). `selfhost/scripts/coolify-compose.mjs`
  keeps the copy current; CI fails when it is stale.
- The site restarts itself after a restore: keep `restart: unless-stopped` as in the file.

## Update

Press **Redeploy** (with `RADAR_VERSION=latest`) or set a new version tag and deploy. The site
brings the database up to date on start. Before clicking **Redeploy**, open the terminal of this
resource's `backup` service and run:

```sh
sh /opt/backup.sh once pre-update
sh /opt/backup.sh once restore-test radar-YYYYMMDD-HHMMSS-pre-update.tar
```

Use the archive name printed by the first command. Continue with the redeploy only after the
restore test passes. **Server administration > Backups** shows the date of the last verified copy.

## Several sites

Deploy the same repository again as a second Coolify resource: each one gets its own generated
address, secrets, database and volumes.

## Troubleshooting

| Symptom                                | Check                                                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| "No available server" / 502            | Wait until the `app` container is healthy; the address must route to port 3000                           |
| No address was generated               | Set **Domains** on the `app` service to `https://your-name:3000` and set `SITE_URL` to match             |
| The setup code is not in the log       | The image is older than 1.0.21: run `node selfhost/scripts/setup-code.mjs` in the Terminal               |
| Certificate error (browser warning)    | Wait a minute after the first deploy; ports 80 and 443 must reach the server (Let's Encrypt checks them) |
| Sign-in or rate limits see one address | Wrong `TRUST_PROXY_HOPS`: `2` behind Cloudflare, `1` otherwise                                           |
| The backup service does not start      | Open its log in Coolify: it needs the `db` service healthy first                                         |
