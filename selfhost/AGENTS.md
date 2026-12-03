# Self-host layer: agent rules

- Never edit the upstream app's files for self-host needs; put code in `src/selfhost/`,
  `selfhost/`, `deploy/` or the root installation files. The upstream touch points are listed in
  docs/en/upstream-sync.md; keep them minimal.
- Repository language: English only (docs, script messages, comments).
- Every privileged server read runs as `service_role` inside a transaction (`asService`); the app's
  login role holds no table rights. Never bypass row-level security for a user request.
- The web app never gets Docker access or write access to backups: it queues `selfhost.tasks`, and
  the backup service carries them out.
- Test by running: `selfhost/tests/smoke.mjs` against a running installation, the backup script with
  `dash`, Caddy with `caddy validate`. Record what was run and what was only checked in CHANGELOG.md.
- Never commit `.env`, backups or production data (`data.sql`).
