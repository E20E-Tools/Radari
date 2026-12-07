# Upstream sync

The app's code comes from [Tech Radar](https://github.com/E20E-Tools/tech-radar-v2) (`upstream`).
This repository never edits the app's files; everything self-host lives in its own places:

| Path                                                                                                          | What                                       |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `src/selfhost/`                                                                                               | Backend and the Supabase-compatible client |
| `selfhost/`                                                                                                   | Database setup, scripts, backup, tests     |
| `deploy/`                                                                                                     | Caddy, Compose overrides, edge router      |
| `Dockerfile`, `docker-compose.yml`, `*.sh`, `setup.ps1`, `selfhost.env.example`                               | Installation                               |
| `docs/en/`, `README.md`, `CHANGELOG.md`, `.github/workflows/selfhost.yml`, `publish.yml`, `upstream-sync.yml` | Docs and CI                                |

Five upstream files carry small self-host changes; a sync that changes them needs a look:

- `vite.config.ts`: the alias of `@supabase/supabase-js` to `src/selfhost/client`, except in the
  upstream test runs (below).
- `.github/workflows/ci.yml`: `SELFHOST_UPSTREAM_BACKEND=1` on the isolated tests job.
- `src/server.ts`: hands `/_selfhost/*` requests to the self-host backend.
- `package.json` / `bun.lock`: `postgres` moves to dependencies, `nodemailer` (+ types) is added.
  On a conflict take upstream's files, then run `bun add postgres nodemailer@^10` and
  `bun add -d @types/nodemailer`.

## Running a sync

```sh
selfhost/scripts/upstream-sync.sh            # or: upstream-sync.sh <upstream ref>
```

It creates `upstream-sync/<date>` from `main`, merges upstream (keeping this repository's
`README.md` and `.gitattributes`), points `selfhost/db/baseline.json` at the last migration the
upstream schema snapshot contains, removes upstream workflows that reach the hosted service, and runs
typecheck, unit tests, the migration check and the build. Then push the branch, open a pull request,
and run the smoke test on a test installation:

```sh
SMOKE_URL=https://test-radar.example.com SMOKE_ADMIN_FILE=admin.txt node selfhost/tests/smoke.mjs
```

The `Upstream sync` workflow does the same every Monday and opens the pull request. While the
upstream repository is private, the workflow needs a repository secret `SYNC_TOKEN`: a fine-grained
token with read access to `E20E-Tools/tech-radar-v2` and write access to contents, pull requests
and workflows of this repository. `token-check.yml` checks it daily and opens an issue 14 days
before its expiry date, or at once if GitHub refuses it; the issue closes once the token works
again. For a rehearsal without the checks: `SYNC_CHECKS=0 upstream-sync.sh`. A failed sync (a merge
conflict, failing checks, a refused token) opens the issue `Upstream sync failed` with the end of
the log; the next successful sync closes it.

From there nothing waits for a person (owner's choice, 6 December 2026):

1. The sync pull request merges by itself once the required checks pass (`auto-merge.yml`).
2. When every CI job on it has passed, isolated suites included, `auto-release.yml` opens
   `release/X.Y.(Z+1)` with the version bump and a changelog entry listing the upstream changes.
   That pull request merges by itself too.
3. Its merge is tagged with the new version, and `publish.yml` publishes the signed release.

Every Thursday (or on demand from the Actions tab) `auto-release.yml` also releases whatever main
has gained since the last release tag, such as merged Dependabot updates, once main's CI and
Self-host runs have passed. Nothing is released when nothing changed, when only CI and
documentation changed (`.github/`, `docs/`, `selfhost/ci/`: nothing for users; a manual run with
`force` releases anyway), or when a `release/*` pull request is already open.

A failed CI or Self-host run on a sync, release or Dependabot pull request is re-run once, failed
jobs only (`ci-retry.yml`); if it fails again, an issue names the pull request and the failed jobs,
and the chain stops there before anything is released. A later passing run on the same branch
closes that issue. To skip a release, close the
`release/*` pull request before it merges. A `release/*` pull request opened by hand is tagged the
same way once it merges.

After each publish, `release-check.yml` checks the release as a user would: the GitHub Release has
its files, the Helm repository on GitHub Pages lists the chart, the chart signature verifies with
the published key (fingerprint pinned in the workflow) and the image attestation verifies. A failed
publish or check opens an issue (`Publish failed: X.Y.Z` or `Release check failed: X.Y.Z`), closed
by a later passing check; run it by hand from the Actions tab with the version (empty: the latest).
It also re-checks the latest release every Tuesday, and opens `Chart signing key needs renewing` 60
days before the published key expires (currently 5 December 2028), with the steps to extend it
without changing the fingerprint. Merged branches are deleted automatically (repository setting),
and every job has a `timeout-minutes` so a hung job cannot hold the chain for GitHub's six-hour
default; a run stopped by a timeout is re-run and reported by `ci-retry.yml` like a failed one.

An upstream edit to a workflow this repository removed (`staging-smoke.yml`) is resolved by keeping
it removed. `architecture-diagrams.yml` stays (upstream tests read it), but its job runs only in the
upstream repository: keep that condition when a sync touches the file.

Run locally on Windows, two unit tests (`scripts/tooling-quality.test.ts`, `src/lib/limits.test.ts`)
and Prettier fail on files Git checked out with CRLF line endings; they pass in a fresh clone with
`core.autocrlf=false`, which is what the checks before a release use.

## Upstream tests

The CI workflow runs upstream's checks and isolated suites. Those suites start the app against a
local stand-in for the hosted backend, so in their runs the app keeps `supabase-js`: in a
throwaway-database run (`RADAR_DISPOSABLE_DB`, set by `scripts/db-test*.ts`) and in the CI job
(`SELFHOST_UPSTREAM_BACKEND=1`). They test the shared app code exactly as upstream does. `vite build`
refuses to run with that switch, so no installed site can get it; the in-app backend is tested by
the Self-host workflow (native, Compose, Helm, upgrade and CloudNativePG runs).

## Database changes from upstream

Upstream migrations are applied as they are, in order, on start. A migration that uses something
only Supabase has (a schema, role or extension the self-host bootstrap does not create) fails the
start with its name: add what it needs to `selfhost/db/00-bootstrap.sql` (or a file in
`selfhost/db/migrations/`) in the sync pull request.

A change upstream has staged but not yet released as a migration (in `supabase/pending/`) can be
adopted early: copy it to `selfhost/db/migrations/<date>-<name>.sql`, written so it can run twice
(`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF EXISTS`), and map the upstream file name to
it in `selfhost/db/adopted.json`. When upstream later adds the migration (with any number), an
installation that already has the self-host copy records it as `adopted` instead of running it. The
architecture snapshots table (upstream 0167) came in this way in 0.1.8, and the architecture drift
notice (0168) in 0.1.9.
