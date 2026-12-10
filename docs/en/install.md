# Install

Tech Radar self-hosted needs about 1 CPU and 2 GB of memory for a small team, and 10 GB of disk for
the database, uploaded files and two weeks of backups.

## One command

`deploy/install.sh` (Linux, macOS for Kubernetes) and `deploy/install.ps1` (Windows) do the steps
below for you. They check what the platform needs, install what is missing, ask only that
platform's questions, and print the setup link. Run them again later and they update the
installation (a backup first, your settings kept).

```sh
# Own server: Docker, the firewall and the rest of prepare-server.sh, then the setup wizard
curl -fsSL https://raw.githubusercontent.com/E20E-Tools/Radari/main/deploy/install.sh | sudo bash
# The Kubernetes or Rancher cluster kubectl points to (installs kubectl and helm when missing)
curl -fsSL https://raw.githubusercontent.com/E20E-Tools/Radari/main/deploy/install.sh | bash -s -- --target kubernetes
```

```powershell
# Windows, Docker Desktop (offers to install it with winget when it is missing)
irm https://raw.githubusercontent.com/E20E-Tools/Radari/main/deploy/install.ps1 | iex
```

| Option (`install.sh`) | `install.ps1` | Environment       | What it does                                                                                                         |
| --------------------- | ------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| `--target T`          |               | `RADAR_TARGET`    | `docker`, `kubernetes`, `rancher`, `openshift`, or (from 0.1.12) `aws`, `azure`, `gcp` ([cloud templates](cloud.md)) |
| `--address A`         | `-Address A`  | `RADAR_ADDRESS`   | The site's domain (or the server's IP on Docker)                                                                     |
| `--version V`         | `-Version V`  | `RADAR_VERSION`   | A release such as `0.1.10` (default: the newest)                                                                     |
| `--dir D`             | `-Dir D`      | `RADAR_DIR`       | Docker: the folder (default `/opt/tech-radar`, Windows `~\tech-radar`)                                               |
| `--namespace N`       |               | `RADAR_NAMESPACE` | Kubernetes namespace (default `tech-radar`)                                                                          |
| `--release R`         |               | `RADAR_RELEASE`   | Helm release name (default `tech-radar`)                                                                             |
| `--set K=V`           |               |                   | Helm: an extra chart value (repeatable)                                                                              |
| `--from F`            | `-From F`     | `RADAR_FROM`      | Install from a local copy of this repository instead of downloading                                                  |
| `--no-firewall`       |               |                   | Docker: leave the firewall as it is                                                                                  |
| `--yes`               | `-Yes`        | `RADAR_YES=1`     | No questions: the defaults and the options given                                                                     |
| `--check`             | `-Check`      |                   | Show what would happen, change nothing                                                                               |
| `--uninstall`         | `-Uninstall`  |                   | Remove Tech Radar; its data stays, so installing again picks it up                                                   |
| `--purge`             | `-Purge`      |                   | With uninstall: delete the data too (Docker copies the backups out first)                                            |

The setup wizard reads `RADAR_ADDRESS` and `RADAR_YES=1` too, so `RADAR_YES=1 ./setup.sh` installs
with no questions: the server's public IP as the address (HTTPS through sslip.io), else `localhost`.

## A Linux server

Supported: Ubuntu 22.04+, Debian 12+, RHEL / Rocky / Alma 8+, Fedora 41+, Amazon Linux 2023; amd64 or arm64 (the
systems Docker still publishes packages for). Installed and run in tests: Ubuntu 24.04, Debian 13,
Rocky Linux 9, Fedora 45; Docker's packages found for Ubuntu 22.04, Debian 12, Rocky 8 and 10.
Ports 80 and 443 must reach the server (open them in the cloud provider's firewall or security
group too).

As a user with sudo rights (not root):

```sh
sudo mkdir /opt/tech-radar && sudo chown "$USER" /opt/tech-radar
git clone https://github.com/E20E-Tools/Radari.git /opt/tech-radar
cd /opt/tech-radar
git checkout "$(git describe --tags --abbrev=0)"   # the newest release tag
sudo ./prepare-server.sh        # Docker Engine + Compose, cron, NFS client, clock, swap, firewall
                                # (80, 443, 443/udp), security updates, HTTPS checks; adds you to
                                # the docker group. --check shows what it would do.
newgrp docker                   # or log out and back in, once
./setup.sh                      # asks for the site address and the database password
```

Docker publishes only ports 80 and 443 (the database and the app are not published), and it opens
them itself, also past ufw or firewalld: a host firewall rule does not close them.

The image is downloaded from GitHub Container Registry (about 30 seconds). If the download is
refused or there is no Internet access, the wizard builds the image from the folder instead (several
minutes, `RADAR_BUILD=1` in `.env`); remove that line later to download the image on the next update.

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

### Demo data

A new installation (every type: Docker, Kubernetes, Helm, OpenShift, cloud, native, air-gapped)
starts with the look of the hosted radar at radar.e20e.tools and its public example technologies, so
the radar is not empty. When you are ready to enter your own technologies, open **Server
administration** (`/server-admin`) → **Demo data** → **Remove demo data** and type `REMOVE`. Only
the examples are deleted (with their comments and assessments); an example whose name, description
or rationale you changed is kept as yours, and technologies you added, the look and the quadrant
names stay. An existing installation that never saved its look gets the hosted look once on update. This happens
once per database: the examples never come back after removal, a restore or an update, and an
installation that already has technologies or saved quadrants never gets them. Change the look in
Settings → Appearance.

Maintainers refresh the examples from the hosted radar's public feed with
`node selfhost/scripts/demo-refresh.mjs` (only what guests can already see).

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

## Checking the images

From 0.1.13 the published images and the Helm chart are signed with [cosign](https://docs.sigstore.dev)
(keyless, by this repository's Publish workflow). The app and operator images also carry a build
provenance attestation, and the app image an SPDX software bill of materials (SBOM). To check a
version before you install it:

```sh
v=0.1.13
# Versions released before the repository was renamed to Radari were signed as tech-radar-selfhost:
id='^https://github.com/E20E-Tools/(Radari|tech-radar-selfhost)/.github/workflows/publish.yml@refs/tags/'
cosign verify ghcr.io/e20e-tools/tech-radar-selfhost:$v   --certificate-identity-regexp "$id" --certificate-oidc-issuer https://token.actions.githubusercontent.com
cosign verify ghcr.io/e20e-tools/charts/tech-radar:$v   --certificate-identity-regexp "$id" --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/e20e-tools/tech-radar-selfhost:$v -R E20E-Tools/Radari
```

Releases up to 0.1.12 are not signed. From 0.1.14 the files attached to each GitHub Release (offline
bundles, chart, operator bundle, SBOM) also have a build provenance attestation:
`gh attestation verify FILE -R E20E-Tools/Radari`.

When the chart is GPG-signed (a `.prov` file next to it in the Helm repository and on the GitHub
Release), Helm checks it too: import the key from
`https://e20e-tools.github.io/Radari/pgp-public-key.asc`, then
`helm install --verify ...` or `helm verify tech-radar-X.Y.Z.tgz`.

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
