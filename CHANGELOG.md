# Changelog — Tech Radar self-hosted

## 0.1.1 — 2026-12-03 (pre-release)

Mail, off-server copies and certificate renewal, tested by running them (still without Docker).

**Fixed**

- Mail settings saved in Server administration now take effect at once; before, the server kept
  using the previous SMTP settings until it restarted (a corrected password still failed).
- Server alerts are no longer marked as sent when mail is not set up or sending fails; they are
  tried again on the next check (every ten minutes), and still sent at most once a day.
- Off-server copies: the stored error is rclone's error itself (no configuration-file notices),
  an old error no longer stays next to a later successful copy, and the SFTP known-hosts file and
  rclone's home folder use the system's temporary folder (Windows without containers).
- Docs: how to fill in the SFTP host key (it is optional, and checked only when given).

**How it was tested** (Windows 11, PostgreSQL 16, the built app server):

- SMTP: a local SMTP server with authentication. Wrong password refused, corrected password works
  without a restart, panel test message, password-recovery link, the app's own mail (with an
  attachment) through the Resend bridge, alerts for "no recent backup" and "off-server copy failed",
  retry after a failed send, once a day.
- Off-server copies through the admin API: rclone 1.76 SFTP, WebDAV and S3 servers. The copies are
  byte-identical (sha256), a known-hosts list is enforced (a wrong key is refused), a wrong password
  fails with a readable error, and no secret appears in the status.
- Certificate renewal: the Caddy start script removes the certificate listed by the panel, and Caddy
  (2.11, internal issuer) issues a new one (new serial number) after it is stopped through its admin
  API. The app's request over the admin socket (a Unix socket in the container) could not run on
  Windows.
- Still not run: anything under Docker, SMB copies, a real public (ACME) certificate.

## 0.1.0 — 2026-12-03 (pre-release)

First self-hosted edition, based on Tech Radar `6d09117` (upstream main, migrations through 0166).

**Added**

- In-app backend replacing Supabase: queries and functions under the app's row-level security,
  e-mail/password sign-in with two-step codes and recovery links, file storage, live updates,
  scheduled jobs, SMTP mail.
- Database setup from the upstream schema snapshot plus newer migrations; default settings and
  feature switches for new installations.
- Docker Compose installation: setup wizard (`setup.sh`, `setup.ps1`), server preparation,
  HTTPS with on-demand certificates (sslip.io for IP addresses, `TLS_ISSUER=internal` for closed
  networks), Server administration (address, HTTPS, mail, backups, off-server copies).
- Backups: daily with retention, weekly restore test, restore, upload, download, off-server copies,
  `mount-offsite.sh`; alerts to administrators.
- `update.sh` with backup and automatic rollback, `--auto weekly|daily|off`.
- Several sites on one server: `instances.sh` and the SNI/Host edge router.
- Upstream sync script and workflow, version script, self-host CI and publish workflows, unit and
  smoke tests.

**How it was tested** (Windows 11, PostgreSQL 16 locally; GitHub Actions was unavailable, so the
workflows were not run):

- Run for real: fresh installs (database setup, `/setup`, sign-in, the radar, Settings, feature
  switches, every page), file upload and signed links, two-step codes, live updates, recovery links,
  all 17 scheduled jobs through the job runner; backup, restore test, upload, delete and restore
  driven from the admin panel against the backup service script (run with `dash`); Caddy (2.11)
  in front of the app with internal certificates (HTTP by IP, redirect to HTTPS, certificates only
  for approved names); the edge router with two sites behind two Caddy instances (routing by SNI
  and Host, PROXY protocol, refusal of unknown and doubly-claimed names); the app started from
  exactly the files the image contains; `selfhost/tests/smoke.mjs` against a fresh install; upstream
  typecheck, lint, unit tests, migration check and build.
- Checked without running: `docker-compose.yml` (validated by Docker Compose 5.8), the Caddyfiles
  (validated by Caddy), shell scripts (syntax), `setup.ps1` (parsed). Not run: the Docker image
  build, Compose itself, `setup.sh`/`update.sh`/`instances.sh` end to end (no Docker engine on the
  test machine), `prepare-server.sh` on a Linux server, certificate renewal from the panel, a real
  public certificate (ACME through sslip.io or a domain), off-server copies to S3/SFTP/SMB/WebDAV,
  SMTP delivery and alert mails (the mail code was checked only with nodemailer's JSON transport).
- Fixed during testing: browser requests behind HTTPS were refused as cross-site (the app compared
  the `https://` origin with its internal `http://` address); verified afterwards through Caddy
  over HTTPS, where a cross-site request is still refused. An address saved in the panel no longer
  hides a later `setup.sh --address` change.
- The upstream sync was rehearsed against a synthetic upstream change (README edit, edit to a
  workflow this repository removed, new migration, regenerated snapshot).
- `bun audit --audit-level=moderate` reports four findings in cross-spawn and minimatch,
  which build tools pull in and the built server does not contain; upstream Tech Radar reports the
  same four. The mail library was updated to nodemailer 10.
