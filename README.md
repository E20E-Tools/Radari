# Tech Radar — self-hosted

Run [Tech Radar](https://github.com/E20E-Tools/tech-radar-v2) on your own computer or server, with
its own PostgreSQL database, sign-in and file storage. No Supabase, Neon or Vercel account is needed,
and nothing is sent to an outside service unless you turn on a feature that needs one (mail, AI).

The app is the same Tech Radar. This repository adds a small backend inside the app server
(`src/selfhost/`) that replaces the hosted services, plus the installation, HTTPS, backup and update
tools around it. The app's code comes unchanged from upstream through a repeatable sync
([docs/en/upstream-sync.md](docs/en/upstream-sync.md)).

> **Status: pre-release (0.1.x).** [CHANGELOG.md](CHANGELOG.md) lists what was tested by running it
> and what was only checked. No container image is published yet: the setup wizard builds the image
> from this folder (a few minutes on the first run).

## Choose how to run it

| You have                                        | Use                                  | Guide                                                                 |
| ----------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------- |
| A Linux server (cloud VM or on-premises)        | Docker Compose + setup wizard, HTTPS | [Install on a server](docs/en/install.md#a-linux-server)              |
| A Windows or Mac computer (trial, small team)   | Docker Desktop + setup wizard        | [Install on a computer](docs/en/install.md#a-windows-or-mac-computer) |
| One server, several separate radars             | `instances.sh` + edge router         | [Several sites on one server](docs/en/multiple-sites.md)              |
| Your own PostgreSQL and Node.js, no containers  | `node selfhost/scripts/start.mjs`    | [Without containers](docs/en/install.md#without-containers)           |
| Kubernetes or Rancher                           | Helm chart                           | [Kubernetes (Helm)](docs/en/helm.md)                                  |
| OpenShift, cloud container services             | Not packaged yet                     | [Platforms](docs/en/platforms.md)                                     |

### A Linux server, in three commands

```sh
git clone https://github.com/E20E-Tools/tech-radar-selfhost.git /opt/tech-radar && cd /opt/tech-radar
sudo ./prepare-server.sh        # Docker and the firewall, once per server
./setup.sh radar.example.com    # or the server's IP address: https://<ip-with-dashes>.sslip.io
```

The wizard prints a one-time **setup code**. Open `https://radar.example.com/setup`, enter the code
and create the first administrator. Everything else (mail, AI keys, off-server backup copies, the
site address) is set later in **Server administration** (`/server-admin`).

## What you get

- **HTTPS from the first minute.** Caddy requests certificates only for the addresses an
  administrator chose; a server without a domain name gets one through sslip.io.
- **Backups.** Every night, kept 14 days, a weekly restore test into a scratch database, plus
  download, upload, restore and off-server copies (S3, SFTP, SMB, WebDAV, a mounted folder) from the
  admin panel. See [docs/en/backups.md](docs/en/backups.md).
- **Updates** with a backup first and automatic rollback: `./update.sh`
  ([docs/en/updating.md](docs/en/updating.md)).
- **Scheduled jobs** (health checks, reminders, digests and more) run by the `cron` service.
- **Several sites on one server**, each with its own database, files, backups and certificates.

## Documentation

- [Install](docs/en/install.md) · [Backups and restore](docs/en/backups.md) ·
  [Updating](docs/en/updating.md) · [Several sites](docs/en/multiple-sites.md) ·
  [Platforms](docs/en/platforms.md)
- [How it works](docs/en/architecture.md) · [Upstream sync](docs/en/upstream-sync.md) ·
  [Troubleshooting](docs/en/troubleshooting.md) · [Known limits](docs/en/known-limits.md)
- The app itself (features, settings, security model): the upstream documentation in [docs/](docs/)
  applies, except where it describes Supabase, Vercel or the hosted service.
