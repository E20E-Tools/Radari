# How it works

Tech Radar is a TanStack Start (React) app written against Supabase: the browser and the server call
`@supabase/supabase-js` for queries, functions (RPC), sign-in, file storage and live updates. The
self-hosted edition keeps all of that code unchanged and replaces what is behind it.

```
browser ──HTTPS──> Caddy ──> app (Node.js, port 3000) ──> PostgreSQL 17
                              ├─ the Tech Radar app (server-side rendering, server functions)
                              └─ src/selfhost/server: /_selfhost/v1/*  (query, auth, storage,
                                 realtime, server administration)
cron service ──> app /api/public/jobs/<job>          backup service ──> PostgreSQL, volumes
```

- **Client**: the build aliases `@supabase/supabase-js` to `src/selfhost/client`, which offers the
  same API and sends each call as a small JSON request to `/_selfhost/v1/*`. On the server the same
  client calls the backend in-process.
- **Queries**: each request (a table read or write, or a function call) is compiled into one SQL
  statement and run in a transaction that sets the caller's role and JWT claims
  (`anon`, `authenticated`, `service_role`), so the app's own row-level security policies decide
  what each user can see and change, exactly as on Supabase. The app's database login role holds no
  table rights of its own.
- **Auth**: e-mail + password, sessions with refresh tokens, two-step codes (TOTP), recovery and
  invitation links, sign-in rate limits. Users live in the `auth` schema with the columns the app
  expects.
- **Storage**: files in `/data/storage`, metadata and access policies in `storage.objects` (the
  app's own storage policies apply), signed links for downloads.
- **Realtime**: row changes on the tables the app listens to send a notification; the server checks
  the row against the listener's permissions and pushes it over server-sent events.
- **Database setup** (`selfhost/scripts/migrate.mjs`): a new database is created from the upstream
  schema snapshot (`supabase/tests/schema-current.sql`) and reference data, then the newer upstream
  migrations are applied in order; an existing one gets only the migrations it has not had. Applied
  migrations are recorded in `selfhost.migrations`.
- **Operations**: the admin panel (`/server-admin`) writes requests to `selfhost.tasks`; the backup
  service carries them out. Certificate renewal goes through Caddy's admin socket in a volume shared
  only by Caddy and the app.
- **Keys**: everything is derived from `APP_SECRET` (HKDF): the session signing key, the
  encryption key for stored passwords, the cron secret and the one-time setup code.

## Diagrams

![Services, TLS and volumes](../../selfhost/diagrams/selfhost-services.svg)

![Scheduler, backups and updates](../../selfhost/diagrams/selfhost-operations.svg)

The sources are `selfhost/diagrams/*.mmd`. `python selfhost/scripts/diagrams.py` draws them with
upstream's renderer (`scripts/diagrams/generate.py`): Mermaid from `node_modules` in a local
headless Chromium with every network request blocked, so no diagram source leaves the machine.

The app's own diagrams (system, request flow, database schema, complexity) are in Settings > System
health > Architecture & diagrams, as upstream draws them; they arrive with each upstream sync.

- **Snapshots**: the `architecture-snapshot` job (monthly, `13 3 1 * *`, from the `cron` service)
  records the live table and foreign-key counts, keeping the newest 24, and tells active admins in
  the app when the database diagram no longer matches the live database (once per difference). The table and its
  service-role-only catalog function come from `selfhost/db/migrations/`.
- **Deployment**: shown as `selfhost-<release>-<commit>` (the commit the image was built from:
  `setup.sh`, `update.sh` and publishing pass it to the build) and `self-hosted (<platform>)`. Set
  `RADAR_DEPLOYMENT_ID`, `RADAR_ENV` or `RADAR_REGION` in `.env` to show your own values.
- **Rebuild** stays off: it needs a GitHub token and repository (`GITHUB_DIAGRAMS_TOKEN`), and the
  tab says so. Nothing in a self-hosted installation depends on it.
- **Code graph**: the interactive graph is a download (an HTML file saved by the browser), never a
  page served from the site, so the site's Content-Security-Policy stays as it is.
