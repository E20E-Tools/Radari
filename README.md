# Tech Radar — self-hosted

Run [Tech Radar](https://github.com/E20E-Tools/tech-radar-v2) on any server you own, inside your
organization's network or on the internet, **without Supabase, Neon or Vercel**. All you need is
Docker, or a Kubernetes cluster if you have one. Nothing is sent to an outside service unless you
turn on a feature that needs one (mail, AI).

- **Few containers:** the app (Node.js), the official PostgreSQL 17 database, Caddy for HTTPS, and
  small `cron` and `backup` services.
- **One command** installs it on a Linux server, a Windows computer or a Kubernetes / Rancher
  cluster, and updates it when you run it again.
- **A setup wizard** asks only the site's address (and a database password, Enter = generated),
  generates every secret key and starts the site. The first administrator is created in the
  browser on the first visit, with a one-time setup code.
- **HTTPS from the start:** automatic certificates, and a temporary `…sslip.io` address until you set
  your domain in the admin panel.
- **Backups from the admin panel:** nightly backups, a weekly restore test, back up now, restore,
  upload, download, and off-server copies to S3, SFTP, SMB, WebDAV or a mounted folder (NFS).
- **Safe updates:** `./update.sh` backs up first and rolls back by itself if the new version is not
  healthy; `--auto weekly` turns on automatic updates.
- **Several sites on one server:** separate radars (own address, database, backups, limits) behind
  one small gateway on ports 80/443, each managed with `instances.sh`.
- **Kept up to date** with the original app through a repeatable upstream sync
  ([docs/en/upstream-sync.md](docs/en/upstream-sync.md)); the app's own code is not changed.

> **Status: pre-release (0.1.x).** [CHANGELOG.md](CHANGELOG.md) lists what was tested by running it
> and what was only checked. See also the [known limits](docs/en/known-limits.md).

**Contents:** [One command](#one-command) · [Choose your platform](#choose-your-platform) ·
[Docker Compose](#1-docker-compose-one-server) · [Windows or Mac](#2-a-windows-or-mac-computer) ·
[Helm](#3-kubernetes-with-helm) · [Rancher](#4-rancher) · [Without containers](#5-without-containers) ·
[After installing](#after-installing) · [Updating](#updating)

---

## One command

The installer checks what the platform needs and installs what is missing (Docker on a new server;
kubectl and helm for a cluster). It asks only that platform's questions, installs Tech Radar, and
prints the admin setup link. Run it again later and it finds the installation and updates it: your
settings are kept and a backup is taken first.

```bash
# Your own Linux server (Docker, HTTPS included)
curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.sh | sudo bash

# The Kubernetes cluster kubectl points to (also Rancher clusters)
curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.sh | bash -s -- --target kubernetes

# OpenShift / OKD
curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.sh | bash -s -- --target openshift
```

**Windows** (Docker Desktop, in PowerShell; it offers to install Docker Desktop when it is missing):

```powershell
irm https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.ps1 | iex
```

With options such as `-Yes`, `-Address`, `-Uninstall` or `-Purge`, run it as
`& ([scriptblock]::Create((irm …/deploy/install.ps1))) -Yes`.

Without questions: add `--yes --address radar.example.com`. To see what it would do: add `--check`.
To remove Tech Radar: `--uninstall` (its data stays, so installing again picks it up) or
`--uninstall --purge` (the data too; on Docker the backups are copied out first). All options:
`deploy/install.sh --help`, or the [installer guide](docs/en/install.md#one-command). The sections
below are the same steps by hand.

## Choose your platform

All guides are also on the **[documentation site](https://e20e-tools.github.io/tech-radar-selfhost/docs/)**,
with the whole guide as one PDF or Word file.

Each platform has its own questions and needs, and some manage the address, the HTTPS certificate
and backups themselves: see the **[platform comparison](docs/en/platforms.md)**.

| Where                                                       | Best for                                                 | Full guide                                                 |
| ----------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------- |
| [Docker Compose](#1-docker-compose-one-server)              | One server: the simplest for everyone                    | [install.md](docs/en/install.md#a-linux-server)            |
| [Several sites on one server](#several-sites-on-one-server) | Separate radars (own address, data) on one Docker server | [multiple-sites.md](docs/en/multiple-sites.md)             |
| Coolify                                                     | A server managed with Coolify (Git deploys, its HTTPS)   | [coolify.md](docs/en/coolify.md)                           |
| [Windows or Mac](#2-a-windows-or-mac-computer)              | A trial or a small team on Docker Desktop                | [install.md](docs/en/install.md#a-windows-or-mac-computer) |
| [Helm](#3-kubernetes-with-helm)                             | Any Kubernetes cluster (k3s, AKS, EKS, GKE, on-premises) | [helm.md](docs/en/helm.md)                                 |
| [Rancher](#4-rancher)                                       | Clusters managed by Rancher                              | [helm.md](docs/en/helm.md#rancher)                         |
| OpenShift / OKD                                             | Red Hat clusters (a Route, random user ids)              | [helm.md](docs/en/helm.md#openshift)                       |
| [Without containers](#5-without-containers)                 | Your own PostgreSQL and Node.js                          | [install.md](docs/en/install.md#without-containers)        |
| AWS ECS, Azure Container Apps, Google Cloud Run             | Managed containers and database (templates, from 0.1.12) | [cloud.md](docs/en/cloud.md)                               |
| GitOps (Argo CD, Rancher Fleet)                             | Staging and production driven from Git                   | [gitops.md](docs/en/gitops.md)                             |
| No internet access                                          | Air-gapped networks (offline bundle)                     | [airgap.md](docs/en/airgap.md)                             |
| OperatorHub (OLM)                                           | Clusters that install software through operators         | [operator.md](docs/en/operator.md)                         |

---

## 1. Docker Compose (one server)

**Requirements:** a Linux server (Ubuntu 22.04+, Debian 12+, RHEL / Rocky / Alma 8+, Fedora 41+,
Amazon Linux 2023; amd64 or arm64), 1 vCPU, 2 GB RAM, 10 GB disk. For a public site: ports 80 and
443 open, and a domain name pointing to the server (optional: an IP address works too).

**Step 1 — Prepare the server (new Linux server, optional).** Installs Docker and everything the
features need (firewall, NFS client, cron, clock, swap, security updates), checks the HTTPS
requirements, downloads Tech Radar to `/opt/tech-radar` and offers to start the wizard:

```bash
curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/prepare-server.sh | sudo bash
```

**Step 2 — Get the code** (skip it if Step 1 downloaded it):

```bash
git clone https://github.com/E20E-Tools/tech-radar-selfhost.git /opt/tech-radar
cd /opt/tech-radar
git checkout "$(git describe --tags --abbrev=0)"   # the newest release, not the development branch
```

**Step 3 — Run the setup wizard** (Windows: `.\setup.ps1`):

```bash
./setup.sh
```

It asks:

| Question          | Example                              | Note                                                                                                                                     |
| ----------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Site address      | `radar.example.com` or an IP address | It suggests the server's public address. An IP address gets a temporary `…sslip.io` name with a real certificate; move to a domain later |
| Database password | Enter                                | Generated (recommended)                                                                                                                  |

The wizard generates `APP_SECRET` (the other keys are derived from it) and the database passwords,
saves them in `.env` (keep it private, and keep a copy off the server), starts the site and prints
its address and a **setup code**.

**Step 4 — Create the admin account:** open `https://<your-address>/setup`, enter the setup code,
your e-mail and a password. The code works once: the page closes for good after the account exists.
Lost the code? `docker compose exec app node selfhost/scripts/setup-code.mjs`.

**Step 5 — Finish in Server administration** (`/server-admin`): the site address and HTTPS
certificate, mail (SMTP), AI keys, and off-server backup copies.

Full guide: [install.md](docs/en/install.md).

### Several sites on one server

Run several separate radars on one server: each has its own address, database, admins, backups,
updates and CPU/memory limits, and none can reach another. A small shared gateway owns ports 80 and
443 and sends each visitor to its site; every site keeps its own HTTPS certificates.

```bash
cd /opt/tech-radar
sudo selfhost/scripts/instances.sh create team-a --address a.example.com   # prints the /setup link and code
sudo selfhost/scripts/instances.sh create team-b --address b.example.com
sudo selfhost/scripts/instances.sh list                                     # address, status, version of each
sudo selfhost/scripts/instances.sh update team-a                            # backup first, automatic rollback
```

Full guide: [multiple-sites.md](docs/en/multiple-sites.md).

## 2. A Windows or Mac computer

Use the one-command installer above (Windows), or by hand: install
[Docker Desktop](https://docs.docker.com/desktop/), download this repository, then in its folder run
`.\setup.ps1 localhost` (Windows) or `./setup.sh localhost` (Mac), and open
`http://localhost/setup`. Details: [install.md](docs/en/install.md#a-windows-or-mac-computer).

## 3. Kubernetes with Helm

**Requirements:** Kubernetes 1.27+, Helm 3.14+, a default StorageClass, an Ingress controller (and
cert-manager for automatic HTTPS).

```bash
helm upgrade --install tech-radar oci://ghcr.io/e20e-tools/charts/tech-radar -n tech-radar --create-namespace \
  --set siteUrl=https://radar.example.com \
  --set ingress.enabled=true --set ingress.host=radar.example.com --set ingress.tls=true \
  --set-string ingress.annotations."cert-manager\.io/cluster-issuer"=letsencrypt
kubectl -n tech-radar rollout status deploy/tech-radar --timeout=10m
kubectl -n tech-radar exec deploy/tech-radar -c app -- node selfhost/scripts/setup-code.mjs
```

While the image and chart packages are private, sign in first (`helm registry login ghcr.io`, a
token with `read:packages`) and add a pull secret: see [helm.md](docs/en/helm.md). Then open
`https://radar.example.com/setup` and create the admin account with the setup code.
Secrets you do not set are generated on the first install and **kept** on every upgrade and
uninstall. A daily backup CronJob, a backup before every upgrade, and `deploy/kubernetes/restore.sh`
are included. Without Helm: `deploy/kubernetes/tech-radar.yaml`. Full guide (values, external
database, backups, OpenShift): [helm.md](docs/en/helm.md).

## 4. Rancher

Run the one-command installer with `--target kubernetes` in Rancher's **kubectl shell** (or any
terminal whose kubectl points at the cluster). It detects Rancher, and the release shows under
**Apps → Installed Apps**. To update, run the installer again. Or add the chart under **Apps →
Repositories** and install it from **Apps → Charts** with Rancher's form:
[helm.md](docs/en/helm.md#rancher).

## 5. Without containers

Your own PostgreSQL 17 and Node.js: `node selfhost/scripts/start.mjs`. See
[install.md](docs/en/install.md#without-containers).

---

## After installing

- **Backups, restore, off-server copies (encrypted):** [backups.md](docs/en/backups.md)
- **Updating, rotating passwords, a new PostgreSQL version:** [updating.md](docs/en/updating.md)
- **Monitoring (Prometheus, alerts, Grafana):** [helm.md](docs/en/helm.md#monitoring); on Docker set
  `METRICS_TOKEN` in `.env` and scrape `/metrics` with it
- **Troubleshooting:** [troubleshooting.md](docs/en/troubleshooting.md)
- **How Supabase and Vercel were replaced:** [architecture.md](docs/en/architecture.md)
- **Health check:** `https://<your-address>/_selfhost/v1/health`. Server administration shows the
  full status.

### Quick commands (Docker Compose)

| Command                                                    | What it does                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------- |
| `docker compose ps`                                        | Status of the services                                          |
| `docker compose logs -f app`                               | The app's live log                                              |
| `sudo ./update.sh`                                         | Update to the newest release (backup first, automatic rollback) |
| `docker compose exec backup sh /opt/backup.sh once backup` | Back up now                                                     |
| `docker compose down`                                      | Stop the site (the data stays)                                  |

## Updating

An update replaces the app's code (the image) only. The database, uploaded files, settings and
backups stay. Server administration shows when a new version is out.

| Platform                   | Command                                                                                                                      |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Any (the installer)        | Run the one-command installer again                                                                                          |
| Docker Compose             | `sudo ./update.sh` (`--check`, `--version X.Y.Z`, `--auto weekly`)                                                           |
| Helm (Kubernetes, Rancher) | `helm upgrade tech-radar oci://ghcr.io/e20e-tools/charts/tech-radar --version X.Y.Z -n tech-radar --reset-then-reuse-values` |

Details and rolling back: [updating.md](docs/en/updating.md).

---

## What is different from the original?

| Original (Vercel + Supabase)        | Here                                                      |
| ----------------------------------- | --------------------------------------------------------- |
| Supabase Auth                       | Accounts and sessions in PostgreSQL itself                |
| Supabase Database + PostgREST + RLS | Plain PostgreSQL 17; the same row-level security policies |
| Supabase Storage                    | Files on a persistent volume, with temporary signed links |
| Vercel Cron                         | The `cron` service in Compose, or CronJobs on Kubernetes  |
| Hosted mail provider                | SMTP with any provider                                    |

The replacement lives in [`src/selfhost`](src/selfhost) and [`selfhost/`](selfhost); the app's own
code comes unchanged from upstream.

## Documentation

- [Install](docs/en/install.md) · [Backups and restore](docs/en/backups.md) ·
  [Updating](docs/en/updating.md) · [Several sites](docs/en/multiple-sites.md) ·
  [Kubernetes (Helm)](docs/en/helm.md) · [Platforms](docs/en/platforms.md)
- [How it works](docs/en/architecture.md) · [Upstream sync](docs/en/upstream-sync.md) ·
  [Troubleshooting](docs/en/troubleshooting.md) · [Known limits](docs/en/known-limits.md)
- The app itself (features, settings, security model): the upstream documentation in [docs/](docs/)
  applies, except where it describes Supabase, Vercel or the hosted service.

## License

MIT; see [LICENSE](LICENSE).
