# Dependency vulnerability monitoring

Status: **implemented in a draft, not active.** Scheduled scans, update PRs and in-app notices have not
run on GitHub yet. Don't call them active until a real run is verified.

## Components

| Part                                                                                                                                                                                                                                                                             | Where                                                    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Inventory + report                                                                                                                                                                                                                                                               | `scripts/dependency-scan.ts`, `scripts/deps/scan-lib.ts` | Reads `package.json` + Bun lockfile v3. Lists every direct and transitive package at its exact version, with the shortest production and development parent paths. A package reachable from both counts as **production**. Writes `inventory.json`, `report.json`, `report.md`, `ingest-summary.json`, `audit-raw.txt`.                                                                                                              |
| Advisory source                                                                                                                                                                                                                                                                  | `bun audit --json` (full output kept in `audit-raw.txt`) | If output is empty, unreadable or times out, the scan is **incomplete**, never clean. CVE ids are often missing from the source and are shown as unknown. Patched versions are derived only from simple `<x` ranges; otherwise unknown.                                                                                                                                                                                              |
| Cross-check                                                                                                                                                                                                                                                                      | OSV-Scanner 2.3.3 (pinned binary, SHA-256 verified)      | Parser support checked on 2026-11-04 against this exact `bun.lock` (v3): it found 764 packages, the same count as the inventory, and the same minimatch advisory. It can't range-check URL tarball versions: `xlsx` (SheetJS CDN) shows 5 GHSA ids that are marked **unverifiable** (manual review, neither clean nor confirmed). If OSV output is missing or unreadable, the scan is incomplete.                                    |
| Registry metadata                                                                                                                                                                                                                                                                | `--metadata` (direct deps only)                          | Deprecation messages and latest versions are reported separately from advisories. Unavailable data is reported as unknown. Age alone is never treated as abandonment. Non-registry sources are marked not applicable.                                                                                                                                                                                                                |
| Gates                                                                                                                                                                                                                                                                            | `DEP_GATE_ALL`, `DEP_GATE_PRODUCTION`                    | Any gate fails on an incomplete scan or on unknown severity. The blocking `bun audit --audit-level=moderate` step in `ci.yml` is in force (raised from `high` once                                                                                                                                                                                                                                                                   |
| `bun audit` reported zero moderate advisories). `dependency-scan.yml` also applies an all-dependency high gate. On releases it applies a production gate (repository variable `DEP_GATE_PRODUCTION`, default `high`; set `DEP_GATE_PRODUCTION_ALWAYS` to apply it on every run). |
| Workflow                                                                                                                                                                                                                                                                         | `.github/workflows/dependency-scan.yml`                  | Runs weekly, on dependency-file changes to `main` and in PRs, on published releases, and manually. Permissions: `contents: read` only. Actions are SHA-pinned (same pins as `ci.yml`). Uses Bun 1.4.4 with `--frozen-lockfile --ignore-scripts` and never runs `audit fix`. 15-minute job limit with per-step timeouts. Reports are uploaded on every run, including policy failures (kept 30 days).                                 |
| Update PRs                                                                                                                                                                                                                                                                       | `renovate.json`                                          | Checked by `renovate-config-validator` (exit 0). Automerge off everywhere, no lockfile maintenance, at most 5 PRs. Patch and minor updates are grouped separately. Majors and framework/toolchain packages always get their own PRs. Override and URL packages (`rolldown`, `esbuild`, `minimatch`, `xlsx`) and the Bun pin are excluded. Actions keep their digest pins. PRs include changelog links when the source provides them. |
| Notices                                                                                                                                                                                                                                                                          | `/api/public/dependency-scan` → `dependency_scan_ingest` | See below.                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Notice ingestion

- **Caller authentication:** HMAC-SHA256 over `timestamp.nonce.body`, using the server-only secret
  `DEPENDENCY_SCAN_INGEST_SECRET` (at least 32 characters). Requests must arrive within ±5 minutes.
  The body is capped at 128 KB and is read with a cap. The schema is strict: at most 500 findings, and
  fields such as recipients or links are rejected.
- **Repository and workflow identity:** the repository must match `DEPENDENCY_SCAN_REPOSITORY`
  (default `e20etools/technology-radar-live`), and the workflow must be `Dependency scan`.
  Pull-request events are never accepted.
- **In the database (service role only):** nonce replay and `(repository, run_id, run_attempt)`
  replay are rejected. Each advisory has a stable fingerprint of package|version|advisory, so an
  unchanged advisory never notifies twice.
- **Who gets notices:** recipients are always active admins chosen by the database. Notices use the
  existing `ops_alert` kind with no email and no external sink. Notice text is built by the server,
  and the response contains status codes only.
- **Who can read:** `dependency_monitor_summary()` is open to active admins and security viewers
  only. The feature is `dependency_monitoring`, registered in `features.ts` and the database registry
  and **off by default**.
- **Delivery is off by default.** It needs the feature enabled **and**
  `dependency_monitor_settings.notices_enabled = true`. No interface toggles that setting.
  **Standing hold:** don't enable it, and don't send or queue live notices, until Khaled supplies the
  test account address and lifts the hold.

## Activation prerequisites (not done in this change)

1. Accept the draft. This applies the forward-only migration `0074_dependency_monitoring`. Then
   publish.
2. GitHub: confirm Actions is allowed for the repository so the new workflow runs, then check the
   first manual run's artifact.
3. Renovate: an organisation owner installs the **Renovate GitHub App** for
   `e20etools/technology-radar-live` only. The app needs read access to metadata and write access to
   contents, pull requests, issues and checks. Protect `main` so PRs need review. No automerge is
   configured. Verify the first onboarding PR before calling it active.
4. Notices, only after the hold is lifted:
   - set the app secret `DEPENDENCY_SCAN_INGEST_SECRET` and the GitHub secret with the same name;
   - set the repository variables `DEPENDENCY_SCAN_INGEST_URL` (must be
     `https://<app host>/api/public/dependency-scan`) and `DEPENDENCY_NOTICES_ENABLED=true`;
   - enable the feature and `notices_enabled` through a reviewed change.

## Residual exposure / caveats

- `xlsx` comes from the SheetJS CDN, so neither the npm advisories nor OSV can reliably assess it.
  Track SheetJS advisories manually. The installed version, 0.20.2, is past the published npm-range
  fixes.
- Private or git packages: none today. If any are added, they are flagged as not covered.
- In this sandbox, `bun audit` can't reach an advisory endpoint, so local runs are correctly reported
  **incomplete**. The checked result (2 moderate minimatch findings, development only, 0 production)
  used the npm bulk advisory API directly.
- The open minimatch advisory is unchanged (see `docs/DEPENDENCY-AUDIT.md`).
