# Install

Tech Radar self-hosted needs about 1 CPU and 2 GB of memory for a small team, and 10 GB of disk for
the database, uploaded files and two weeks of backups.

## A Linux server

Supported: Ubuntu 22.04+, Debian 12+, RHEL / Rocky / Alma 8+, Fedora 41+; amd64 or arm64 (the
systems Docker still publishes packages for). Installed and run in tests: Ubuntu 24.04, Debian 13,
Rocky Linux 9, Fedora 45; Docker's packages found for Ubuntu 22.04, Debian 12, Rocky 8 and 10.
Ports 80 and 443 must reach the server (open them in the cloud provider's firewall or security
group too).

As a user with sudo rights (not root):

```sh
sudo mkdir /opt/tech-radar && sudo chown "$USER" /opt/tech-radar
git clone https://github.com/E20E-Tools/tech-radar-selfhost.git /opt/tech-radar
cd /opt/tech-radar
git checkout 0.1.7              # a release tag
sudo ./prepare-server.sh        # Docker Engine + Compose, cron, opens 80/443 when a firewall is on,
                                # adds you to the docker group
newgrp docker                   # or log out and back in, once
./setup.sh                      # asks for the site address and the database password
```

Docker publishes only ports 80 and 443 (the database and the app are not published), and it opens
them itself, also past ufw or firewalld: a host firewall rule does not close them.

While this repository is private, `git clone` needs a GitHub account with access (a personal
access token with read access, or an SSH key); automatic updates (`update.sh --auto`) use the same
credentials, so store them for the user that runs the updates.

The image is published privately too. Log in once, as the user that runs `setup.sh` and the
updates, with a personal access token (classic) that has the `read:packages` scope, so the wizard
downloads the image (about 30 seconds) instead of building it (several minutes):

```sh
docker login ghcr.io -u YOUR-GITHUB-USER     # paste the token when asked
```

An installation that already builds locally keeps doing so: remove the `RADAR_BUILD=1` line from
`.env` after logging in, and the next update downloads the image.

The wizard asks two questions:

1. **Site address**: a domain name whose DNS record points at the server (`radar.example.com`), or
   the server's public IP address. With an IP address the site gets a real certificate at
   `https://<ip-with-dashes>.sslip.io` (for example `https://203-0-113-7.sslip.io`); you can move it
   to a domain later in Server administration.
2. **Database password**: press Enter to generate one.

It writes `.env` (keep a copy somewhere safe: it holds this installation's keys), builds or downloads
the image, starts the services and prints the **setup code**:

```
Setup code: ABCDE-FGHJK
Open https://radar.example.com/setup to create the first administrator.
```

Open that page, enter the code, an e-mail address and a password. The page closes for good once an
administrator exists. To print the code again: `docker compose exec app node selfhost/scripts/setup-code.mjs`.

No questions: `./setup.sh radar.example.com` (the database password is generated).

## A Windows or Mac computer

1. Install [Docker Desktop](https://docs.docker.com/desktop/) and start it.
2. Download this repository (Code → Download ZIP, or `git clone`) and open a terminal in its folder.
3. Windows: `.\setup.ps1 localhost` — Mac: `./setup.sh localhost`
4. Open `http://localhost/setup` and create the first administrator with the printed code.

`localhost` runs on plain HTTP and is reachable only from that computer. For colleagues on the same
network, use the computer's IP address instead: the site becomes `https://<ip-with-dashes>.sslip.io`
with a certificate from Caddy's own authority (the wizard sets `TLS_ISSUER=internal` for private
addresses and for names under local-only domains such as `radar.internal`, `radar.lan` or
`two.localhost`), so browsers warn until that authority is trusted (see below). If port 80 or 443 is already in use, set
`HTTP_PORT` / `HTTPS_PORT` in `.env` and run the wizard again.

## Closed networks (no Internet access)

Let's Encrypt needs the server to be reachable from the Internet. In a closed network, add
`TLS_ISSUER=internal` to `.env`: Caddy then issues certificates from its own certificate authority.
Browsers warn until you trust Caddy's root certificate
(`docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .` and install it on the
clients, or through your organisation's device management).

## Without containers

You need Node.js 22+, PostgreSQL 16 or 17 (with the `pgcrypto` extension available) and Bun 1.4+
to build.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build
createdb radar
export APP_SECRET=$(openssl rand -hex 32)
export DATABASE_OWNER_URL=postgres://postgres@localhost:5432/radar     # creates the schema
export DATABASE_URL=postgres://radar_app:CHOOSE-A-PASSWORD@localhost:5432/radar  # created for you
export SITE_URL=https://radar.example.com PORT=3000
export STORAGE_DIR=/var/lib/tech-radar/files BACKUP_DIR=/var/lib/tech-radar/backups
node selfhost/scripts/start.mjs
node selfhost/scripts/setup-code.mjs     # the setup code
```

Put a TLS-terminating proxy in front and set `TRUST_PROXY_HOPS=1` so rate limits see the visitor's
address. Run the jobs with `node selfhost/scripts/cron.mjs` (with `JOB_BASE_URL` and `APP_SECRET`)
and the backups with `selfhost/backup/backup.sh` (with `BACKUP_DATABASE_URL`); both are plain
processes you can run under systemd (with `Restart=always` for the site: it restarts itself after a
restore). If you back up the database another way, set `RADAR_PLATFORM=manual`: the admin panel then
shows the backup history but leaves backups, the address and HTTPS to you.

## Settings (.env)

| Setting                                                | Meaning                                                           |
| ------------------------------------------------------ | ----------------------------------------------------------------- |
| `SITE_URL`                                             | The site's address (Server administration can change it)          |
| `APP_SECRET`                                           | Root key: signs sessions, derives the other keys. Never change it |
| `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD`                 | Database passwords (owner: migrations and backups; app: the site) |
| `RADAR_VERSION`, `RADAR_BUILD`                         | Version to run; `RADAR_BUILD=1` builds the image from this folder |
| `HTTP_PORT`, `HTTPS_PORT`, `TLS_ISSUER`                | Web ports; `internal` certificates for closed networks            |
| `BACKUP_HOUR`, `BACKUP_KEEP_DAYS`                      | Daily backup time (UTC) and how long daily backups are kept       |
| `SMTP_*`                                               | Mail; when set here, the Mail form in the admin panel is locked   |
| `OPENAI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | AI providers (optional)                                           |
