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
