# R23 approved local remediation — 2026-11-01

## Changes on the unpublished test copy

- Default `test` and `test:unit` now select unit files explicitly and preload a fetch-denying guard. API/database/ingestion tests are not discovered by these commands.
- Analytics pure helpers remain in `analytics.test.ts`; live ingestion moved to `analytics.ingestion.test.ts` with no eager connection probe. Direct invocation without opt-in fails before requests. The integration launch contract requires matching disposable app/DB markers, a separate loopback port (8080 excluded), and no hosted-session status.
- This is a fail-closed launch contract, not independently certified backend provenance: a trusted isolated-app launcher is still required before running successful ingestion. Do not manually spoof the markers or run ingestion against the preview. Default fetch blocking does not constitute an OS-level network sandbox for arbitrary Node networking.
- CI retains the guarded disposable DB runner, and adds separate retention and installed R10/R11/team-boundary stages. GitHub-hosted execution and required-check configuration remain unverified; no workflow was pushed or dispatched through provider tools.
- Sync no longer runs on push; manual sending requires the disabled-by-default enable variable, main branch, explicit boolean input and protected environment. Required environment reviewers must be configured and verified separately before activation. No environment/key settings changed here.
- `sync-preflight.ts` validates a confined existing JSON/YAML radar file, size, schema and no removeMissing; approved sending checks exact HTTPS URL and scoped-key shape, blocks redirects, sets a deadline, and avoids raw response logging. Client-side key-shape validation is not provider-side scope/expiry verification; the server remains authoritative.
- Sender acceptance used an injected in-memory transport, not an actual HTTP receiver; no production endpoint was contacted. Missing permission/key, wrong destination, missing/escaping/symlinked/oversized file and deletion request rejection were exercised.

## Dependency evidence — no package upgrades applied

Both lockfiles were audited without installing or executing their dependencies:

- Approved old repository snapshot: 10 advisory entries (2 high, 7 moderate, 1 low), including zod 3.25.76 collection-memory exhaustion and two seroval 1.6.9 injection advisories.
- Current preview lockfile: 7 entries (1 high, 5 moderate, 1 low). The old zod and seroval findings are absent; current versions are zod 4.6.6 and seroval 1.7.3. Retain the compatible current code/lock baseline rather than copy an old manifest.
- Remaining current findings: esbuild (moderate, legacy 0.18.20 dependency path), minimatch (moderate), and Vite 8.1.5 (five entries including one Windows-development high).
- No `audit fix`, install, Vite update, rolldown change or dependency override was performed. Vite/rolldown changes are expressly decision-gated in the approved plan; major minimatch overrides or legacy drizzle-kit/esbuild replacement also need compatibility investigation, not a blanket override.
- Audit evidence is temporary in `/tmp/r23-current-audit.txt` and `/tmp/r23-old-audit.txt`; source baseline archive is `/tmp/r23-baseline/source-before.tgz` (no .env, dependencies or repository metadata).

## Validation

- Safe default unit suite: 576 pass, 0 fail, 1,978 assertions across 82 files, including nine new isolated-ingestion/sender tests and six R09 header tests.
- Existing disposable permission suite: 280 pass, 0 fail/skip.
- Separate retention rehearsal: 4 pass, 0 fail/skip.
- Separate R10/R11/team-read boundaries: 17 pass, 0 fail/skip.
- Intentional direct-ingestion refusal: nonzero exit with `ingestion_opt_in_required`, before fetch. This is an expected negative safety probe, not a passing integration run.
- Edited-file ESLint has no errors; automatic preview build OK.
- Real viewer session: ten local preview pages, search/details and R09 browser nonce/injection probes passed with zero application errors; tracking fulfilled locally and writes blocked. Existing administrator/editor verification remains from the preceding R09 task; those sessions were not rerun here.

## Remaining release blockers and prohibited actions

1. Dependency advisories remain open, including the Vite high entry; no clean-security release claim.
2. Successful isolated ingestion requires a trusted isolated app/backend launcher; marker checks alone do not verify a server's actual backing database. Do not run this against shared production.
3. GitHub sync connection/selected branch status, protected-environment reviewers and hosted CI must be verified by approved operational setup. Only the remote main commit metadata was read (Oct 19 commit 95132c4, root tree ade5e120).
4. Actual local HTTP sender end-to-end and full authenticated write flows were not run; in-memory transport checks and read-only preview coverage are narrower.
5. Merge, source sync, publish, actual radar sending, key issuance/revocation and database changes remain stopped. This local work does not approve any of them.

## Follow-up: isolated ingestion, actual HTTPS and GitHub settings — 2026-11-01 09:02 UTC request

### Repeatable local acceptance

- Run `bun --no-env-file scripts/r23-local-acceptance.ts`. The launcher creates an explicit PATH/HOME/TMPDIR/LANG-only child environment; no credentials are inherited. Bun `.env` autoloading is disabled at launcher, DB-runner child and test-runner child boundaries.
- The existing disposable DB runner creates a new socket-only PostgreSQL cluster and loads the committed schema plus its normal fixture migrations. Acceptance independently reads `data_directory` and `inet_server_addr()` and requires the launcher-owned directory and a null TCP address; initial event count must be zero.
- The HTTP listener is bound to 127.0.0.1 on an OS-selected port other than preview 8080. It executes the unchanged `/api/public/track` POST handler. Router registration and generated service client are replaced **only inside this test process**; a narrow adapter executes the real `api_rate_hit` and `ingest_radar_event` functions in the verified socket database. No hosted client is constructed.
- Actual HTTP acceptance covers accepted/de-duplicated visits with SQL read-back (one event, hashed identifiers), forged-payload rejection without added events, real database limit 10 followed by refusal, and handler 429. The three existing ingestion integration cases also execute through this listener, including the 40-request burst.
- The actual sender uses the existing, unchanged `sendApprovedRadar` and real fetch against a temporary HTTPS receiver at 127.0.0.1:443. A generated local certificate is trusted only by that transport; TLS verification is not disabled. Only synthetic data and a nonfunctional fake key are used. Receiver checks exact POST path, key header, media type, Git ref and body. Missing approval sends zero requests; success reaches the receiver once; 403 fails; 302 is refused without following its external Location.
- Fetch is restricted to the verified HTTP origin and loopback HTTPS; an external-origin probe fails before transport. All application HTTP requests in these acceptance tests are local. PostgreSQL listens only on the disposable socket. Listeners, connection and temporary certificate/data are cleaned up; the DB runner stops/removes its temporary cluster.
- **Scope limit:** this is real handler/SQL/HTTP and real sender/TLS acceptance, not a full independently hosted TanStack deployment or provider authentication/authorization certification. Router dispatch and service transport are test adapters. The fetch allowlist is not an OS sandbox for arbitrary malicious native networking. Port 443 must be free and locally bindable; failure must not fall back to a hosted receiver.

### Results

- 8 local acceptance tests pass, 0 fail/skip, 71 assertions, including all 3 pre-existing ingestion cases.
- 576 default unit tests pass, 0 fail, 1,978 assertions; local ingestion remains excluded from default discovery.
- 17 R10/R11/team-boundary disposable DB regression tests pass, 0 fail/skip, 43 assertions after child `.env` loading was disabled.
- Edited-file ESLint clean; latest automatic build OK. Initial synthetic rate-client fixture was rejected because it was not a 64-character hash; fixture corrected, rerun passed. No production defect/change resulted.

### GitHub read-only verification

Used the existing unlinked **Khaled's GitHub API** connection, only GET calls on `e20etools/technology-radar`. No repository edits, connections, settings changes, dispatches, secret reads or provider writes.

- Private repository, default branch main; main still points to Oct 19 commit `95132c4ea1f14ac8bb737b7f1a33f9c59d2e1c49`. This remains older than the unpublished local safety changes; source reconciliation still needs explicit operational approval.
- Main branch reports `protected: false`, protection disabled, no required status checks.
- Additional effective branch-rules read returned 403: GitHub requires Pro (or a public repository) for this private-repository feature. Do not change visibility; upgrading/configuring protection requires the owner's separate decision. No effective-rules certification beyond the branch metadata is claimed.
- Environments list is empty; `radar-sync-approved` GET returns 404. Required reviewers are therefore not configured in this repository.
- Repository Actions variables and secret-name inventories are empty (0 each): no repository-level enable variable, approved URL or scoped key is configured. Environment inventory is empty; organization-level inherited settings were not inspected (outside approved repository-only scope), so these results do not certify their absence.
- Actions enabled, all actions allowed, SHA pinning not required. Default workflow permission is read; workflows cannot approve pull-request reviews. Existing connector scopes `read:user, repo, workflow` are broader than a repository read-only inspection needs; they were not changed.
- Latest CI run on main (Oct 19, run 14) failed: quality stopped at Style check, permissions stopped at Permission tests; staging-smoke skipped. No rerun/dispatch performed and no fresh hosted green-CI claim.
- the project's Git sync connection/status and selected synced branch are not exposed to the agent by these provider reads. The older main commit is evidence of snapshot drift, not proof that the Git sync is disconnected. Verify in Project settings → Git before approving source reconciliation.

### Updated remaining blockers

The previous local-ingestion-launcher and actual-local-sender blockers are closed within the test-adapter scope above. Remaining: dependency advisories, approved snapshot reconciliation, main protection/required checks, protected environment reviewers, separately approved scoped-key/destination setup, and fresh hosted CI verification. Full hosted ingestion/router/client configuration and R09 hosting-injected scripts remain unverified. Production changes, source sending, activation and publishing remain stopped.

## Approved GitHub repair candidate — local implementation only

Following review-plan approval, prepared local changes without provider writes, GitHub dispatch, settings changes, source sync, publication or production DB changes.

### Files and behavior

- `.github/workflows/ci.yml`: Ubuntu 24.04 and Bun 1.4.4 pinned; checkout/setup actions pinned to verified full tag commit IDs. Retains blocking lint/type/migration/unit/high-audit/build checks. Four independent DB matrix checks: permissions (with intercepted U12), retention, repair boundaries, ingestion-TLS. Installs the distribution's PostgreSQL meta-package and verifies discovered tool paths instead of assuming PostgreSQL 17 exists. Runs DB/tests as ordinary runner user; cleanup stops the temporary browser app.
- `.github/workflows/tech-radar-sync.yml`: separate PR/push validation job with no key/destination; manual sending remains default-off, configured/main-only and protected by the operator-reviewed environment. Only send step receives destination/approval/key. Pushes never send radar data. Workflow YAML does not create reviewer protection; do not enable until verified.
- `.github/workflows/staging-smoke.yml`: optional, manual, main-only approved staging GET check behind a separately configured environment/enable flag. Removed automatic staging smoke from merge CI. No workflow was dispatched.
- `scripts/test-environment.ts` + unit test and `scripts/db-test.ts`: tooling/browser-path allowlist instead of inherited hosted credentials/preloads; retains rehearsal switches. Bun child `.env` loading remains disabled.
- `scripts/smoke-check.ts`, test and `scripts/smoke.ts`: exact approved HTTPS origin and explicit permission; GET-only pages, 10-second deadline, strict 200 HTML/radar title and exact same-origin editions→history redirect; never calls track. Tests use injected responses only; no hosted smoke ran.
- `scripts/sync-validation.ts` + test: unconfigured/no-file is explicitly reported, configured missing/invalid files fail, enabled-but-unconfigured fails. Existing default radar files are validated even without configuration, so invalid committed content cannot be silently ignored. No radar dataset was invented.
- `scripts/r23-local.ingestion.test.ts`: actual TLS receiver now binds dynamic unprivileged high port. Test-only transport maps only exact logical loopback destination to that receiver; production HTTPS/no-port policy remains unchanged, with verified local CA and redirect denial.
- `src/lib/ai-protection.db.test.ts`: full suite exposed 7 tests previously depending on hosted credential presence. Replaced hosted Auth/REST create/delete calls with rollback-only SQL fixtures on the verified disposable DB; identical seven protection rules now run without skips. No production accounts were created/deleted. This is database acceptance, not hosted Auth endpoint acceptance.
- `package.json` and `bun.lock`: targeted Vite **8.1.5→8.1.6**, leaving rolldown **1.2.1** override unchanged; within config package's Vite >=5,<9 peer range. No blanket audit override. Patched-version evidence: https://github.com/vitejs/vite/security/advisories/GHSA-9jrq-w75r-8gcw .

### Verification

- 581 unit tests pass, 0 fail, 1,999 assertions.
- 280 full disposable DB tests (including U12) pass, 0 fail/skip, 542 assertions; 7 previously hosted-dependent tests now actually execute locally.
- 4 retention tests pass, 0 fail/skip, 14 assertions; 17 repair-boundary tests pass, 0 fail/skip, 43 assertions.
- 8 actual ingestion/TLS acceptance cases pass, 0 fail/skip, 72 assertions; high-port receiver works without privileged-port requirement.
- Full lint passes; migration-file check passes (49), no new migration. Three workflow files parse with js-yaml and every action uses a full verified 40-character commit identifier. Hosted workflow/actionlint execution remains unverified.
- High/critical dependency audit passes (659 packages checked). Full audit still reports **2 moderate** advisories: esbuild <=0.24.2 on legacy tool paths and minimatch <11.0.1. Do not describe the full dependency audit as clean; compatible parent-package updates remain separate work.
- Automatic preview build OK. Browser /technologies and /history return 200 with app-specific titles and no page errors after correcting the test's intercepted config response shape; screenshots inspected. All non-GET/HEAD requests intercepted. This public/read-only check is not fresh authenticated provider-flow certification.

### Operational changes still awaiting separate approval

1. Verify the Git connection/selected branch in Project settings → Git; reconcile old `main` snapshot with reviewed local changes rather than overwrite it.
2. Verify account-plan eligibility, protect main, require independent review and the real new check names after the first hosted run.
3. Configure protected send/staging environments and reviewers if supported; leave enable flags false. No approved radar file or staging origin has been supplied here.
4. Scoped expiring radar key, approved HTTPS destination, first no-send hosted CI run, sync activation and publication remain separate decisions. No secrets issued or revoked.

The high Vite blocker is resolved on this local candidate; source reconciliation, hosted CI/protection and the two moderate advisories remain open. Report does not claim GitHub's old failed run is repaired until reviewed source reaches GitHub and a fresh run passes.

## Remaining moderate advisories — local review, 2026-11-01 09:28 UTC request

### Scope and unchanged application

Experiments were installed only under `/tmp/r23-moderate/`, with credential-allowlisted child environments, `.env` autoload disabled and install scripts disabled. No GitHub calls/writes, migration application, application saves, tracking, notification, source synchronization or publication occurred. The project's dependency manifest and lockfile were **not changed**. Temporary fixture SQL was generated offline, outside the project; it was never executed against any database. No app server or hosted endpoint was used by the dependency experiments.

Original project SHA256 after review:

- `package.json`: `96fec17c678a0d0346dfbf2b5d24c9c88a08823abba03aa49284b6e450b6b605`
- `bun.lock`: `6b50f82fb3b9ed1341300a0f2b989ece87ffffd444eade8c61a6c8f8e6ac2c45`

### Confirmed vulnerable paths

1. **esbuild / GHSA-67mh-4wv8-2f99**: `drizzle-kit@0.31.11 → @esbuild-kit/esm-loader@2.6.5 → @esbuild-kit/core-utils@3.3.2 → esbuild@0.18.20`. The vulnerable range is `<=0.24.2`: **0.18.20 IS vulnerable**, not greater than 0.24.2. Other copies, 0.25.12 and 0.28.2, are outside this advisory range. Risk concerns esbuild's development HTTP server; ordinary offline transforms alone do not prove that server is reachable. No proof of production exploitation or runtime inclusion is claimed.
2. **minimatch / GHSA-g3hv-75wg-m249**: ESLint 9/config-array/eslintrc resolve 3.1.5; TypeScript ESLint's typescript-estree resolves 10.2.6. Both are below patched 11.0.1. This is glob-parts amplification/denial of service in developer tooling. Neither `^3.1.5` nor `^10.2.2` permits 11.x: even upgrading to latest parent versions reviewed here does not by itself remove all vulnerable copies.

Evidence: https://github.com/advisories/GHSA-67mh-4wv8-2f99 and https://github.com/advisories/GHSA-g3hv-75wg-m249; live npm registry metadata plus `bun audit --json` and `bun pm why`. Latest registry drizzle-kit remained 0.31.11 and still depended on the deprecated esm-loader. ESLint 9.39.5 was marked unsupported by the registry; esm-loader emits Node loader deprecation warnings. These are additional maintenance considerations, not new severity findings.

### Experiments and observed results

All lint comparisons use the same copied source/scripts (463 files), original ESLint configuration and original Prettier settings/version **3.9.10**. Early experiments using Prettier 3.7.3 produced formatting noise; those results were superseded, not treated as application errors.

| Temporary candidate                                     | Full audit                     | Actual lint                                                                 | Offline Drizzle generation                           | Assessment                                                                 |
| ------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Existing parent versions, no overrides                  | 2 moderate                     | 463 files, 0 errors                                                         | Pass                                                 | Baseline reproduced                                                        |
| Global esbuild 0.25.12 + minimatch 11.0.3 overrides     | No findings in tooling fixture | 463 files, 0 errors; TSX CLI glob 174 files passes                          | Pass                                                 | Audit-only success is insufficient: cross-major contracts changed          |
| ESLint 10.14.0 / @eslint/js 10.0.1 with those overrides | No findings in tooling fixture | 6 new `no-useless-assignment` errors; TSX glob discovers 174 files, 1 error | Pass                                                 | Not ready; preserve rules and repair/validate separately, not disable them |
| esbuild-only global override                            | minimatch remains              | 463 files, 0 errors                                                         | Pass; actual Node loader prints fixture value 42     | Useful diagnostic, too broad for final recommendation                      |
| **Parent-scoped esbuild override below**                | **Only minimatch remains**     | **463 files, 0 errors**                                                     | **Pass; actual Node loader prints fixture value 42** | Preferred tested esbuild proposal; not applied                             |

A legacy-callable minimatch compatibility probe passed at 3.1.5 and failed at 11.0.3 (`function` becomes `object`). **Correction to the preliminary progress note:** this proves an exported API change, not that this app's ESLint run breaks; actual ESLint directory and glob runs passed with the forced v11 copy. Current ESLint consumers inspected use `Minimatch`. Broad v11 replacement is therefore an unapproved compatibility risk, not a demonstrated failure of the current app's lint command. Tests do not certify every matching semantic or all plugins/configurations.

### Safe proposals for review — none applied

**esbuild:** preserve existing rolldown pin and all other versions; add only this parent-scoped override after reviewing the candidate:

```json
{
  "overrides": {
    "rolldown": "1.2.1",
    "@esbuild-kit/core-utils": { "esbuild": "0.25.12" }
  }
}
```

Bun 1.4.4 accepted the nested override. `bun pm why` confirmed the old loader now resolves 0.25.12 while tsx retains 0.28.2. This intentionally exceeds the deprecated parent's `~0.18.20` requirement; passed loader/generation/lint tests support a **candidate**, not unconditional compatibility. Before promoting: regenerate the real project lockfile in a separately approved local branch/copy, inspect only intended dependency differences, run frozen install and full CI/DB acceptance, and retain original manifest/lock for rollback. Until then, avoid serving files with the old esbuild HTTP server. Do not remove drizzle-kit blindly: it is referenced by `drizzle.config.ts`.

**minimatch:** do not add a global 11.x override merely to obtain a green audit. Prefer a supported parent-toolchain upgrade that declares compatible patched matching versions. Registry versions reviewed here still require vulnerable 3.x/10.x paths (ESLint 10 removes legacy eslintrc but itself requires minimatch ^10.2.6). A future targeted override would require testing matching/ignores, parser project discovery and all lint plugins under supported Node/Bun, and addressing ESLint 10's six real new diagnostics without weakening checks. Keep this advisory explicitly open pending that work/upstream compatibility; do not silently ignore it or lower severity thresholds. Restrict CI execution on untrusted patterns/configuration and do not expose tooling to arbitrary runtime input; these are interim safeguards, not a fix.

### Current project verification and remaining R23 decisions

- Original project full lint passes; default guarded unit suite **581 pass / 0 fail, 1,999 assertions**, 85 files. Existing project full audit still reports **both moderate advisories**, because no candidate was adopted. Automatic preview build log reports `build OK` at 09:28:41 UTC. No manual project build/typecheck or DB regression run was needed for documentation-only changes; previous DB results remain historical.
- Dependency tests above are tooling fixtures, not a full updated-app build, production vulnerability certification or hosted CI run. CDN-provided SheetJS and full runtime/infrastructure/source-history coverage remain outside this npm audit's guarantee.
- Remote findings from the earlier GET review remain historical, **not freshly reverified**: old main snapshot, failed October CI, no main protection/review environments and unknown the Git connection status. Reconcile source under review before requiring actual new CI check names; configure independent branch/environment approvals only after plan/eligibility confirmation. Keep radar sending default-off and secret-scoped, with no push sending or hosted dispatch in this phase.
- No additional repositories are approved. Full-infrastructure automation, source reconciliation, external protection/settings/key/destination changes, first hosted CI run, sync activation and publishing remain outside this local approval. R23 is not a clean-release sign-off.
