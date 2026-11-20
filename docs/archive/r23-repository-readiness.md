# R23 repository readiness — 2026-11-01

## Read-only inventory

The existing workspace connection, Khaled's GitHub API, returned HTTP 200 for `GET /user/repos` (first page, 100 entries requested; three entries returned). It was not linked to this project. No repository files were fetched and no repository changes were made.

| Candidate repository        | Visibility | Default branch | Approval to scan contents |
| --------------------------- | ---------- | -------------- | ------------------------- |
| e20etools/apm-landscapev1.0 | Private    | main           | Awaiting scope selection  |
| e20etools/Palm-farm         | Private    | main           | Awaiting scope selection  |
| e20etools/technology-radar  | Private    | main           | Awaiting scope selection  |

This is the list visible to that connection, not all repositories in the organisation or an approved scan scope. Additional GitLab, organisation or deployment repositories must be supplied explicitly if they are in scope.

Live read-only queries found no GitHub/GitLab integration configuration rows and no GitHub/GitLab external-reference rows in the app. The connection nevertheless exists at workspace level; absent app rows do not imply absent provider access.

## Required scope and access

- Confirm selected repository URLs, branch/ref (default main unless otherwise specified), and permitted subdirectories; exclude secrets, user data, generated output and vendored dependencies from content review.
- For a one-off report the existing connection can perform selected GET reads without linking it to the application. It has broad `repo`/`workflow` scopes and repository write/admin capability, so it is not a least-privilege credential even though this review used GET only. Do not change that connection or its permissions without separate approval.
- For ongoing application scans, use repository-selected read-only access (GitHub Metadata/Contents read) and approve linking separately. No push, workflow write, settings change, PR creation, webhook or sync permission is needed for R23 reads. Private GitLab access needs a separately verified read-only connection; none appeared in the available workspace connections.
- Do not paste access tokens in chat. Existing approved connection or secure connector setup should supply access.

## Implementation coverage and gaps

- Existing dependency inspector parses supplied npm, pip requirements, Maven and Gradle manifest text and matches package names to radar entries, including Hold. It does not enumerate repositories, resolve transitive versions, perform a vulnerability audit, or comprehensively inspect Docker/Terraform/CI/lockfiles.
- Existing ADR reader fetches individual approved-format HTTPS text documents; it is not R23 repository scanning. GitHub token forwarding requires a matching nonempty repository allowlist. An empty ADR allowlist currently permits public supported-host files without token forwarding; repository rules do not distinguish GitHub from GitLab and path prefixes are simple string matches. Treat this as a separate allowlist-hardening concern before an automated restricted-scope scan; no code change was made here.
- No automatic R23 repository enumeration/job/results implementation was found. Completion requires selected content reads and an evidence-based report, or a separately approved application implementation. Hold detection needs relevant usage evidence (manifests plus deployment/CI/config files where necessary); unknown/uninspected files cannot be reported clean.
- 16 existing local tests passed with 33 assertions across dependency inspector, ADR and integration helpers. These do not certify the content of any candidate repository.

## Safeguards and status

No app test-connection button was invoked: it writes connection status to the shared backend. No repository writes, production database/config changes, new secrets, connection links, publication, notifications or synchronisation were performed. Only roadmap and this report were updated locally.

R23 content scanning remains blocked on the user's selected repositories/branch/path scope. Hosted runtime scanner work is not implicitly approved by this inventory.

## Approved content review — technology-radar main

Khaled selected only `e20etools/technology-radar` on `main`. The review was pinned to GitHub tree/commit `95132c4ea1f14ac8bb737b7f1a33f9c59d2e1c49` to avoid mixing changing branch content. Recursive tree enumeration returned 488 entries with `truncated=false`.

### Coverage and Hold results

- Read `package.json`, `bun.lock`, `.github/workflows/ci.yml`, `.github/workflows/tech-radar-sync.yml` and repository `AGENTS.md` through GitHub GET calls. The manifest declares 63 direct dependencies and 23 development dependencies.
- Enumerated paths contained no Jenkinsfile, Dockerfile, Terraform file, Docker Compose file or additional npm/pip/Maven/Gradle manifest. Enumeration does not establish infrastructure outside this repository.
- No Jenkins, MongoDB, VMware/vSphere, explicit SHA-1 or TLS 1.0 usage indicators were found in the inspected manifest/lockfile or workflow text. These are the four current Hold radar categories (MongoDB 4.x, SHA-1 & TLS 1.0/1.1, VMware vSphere and Jenkins). This is a bounded static dependency/workflow review, not proof that deployed infrastructure or all application source is free of them.
- `.env` exists in the repository tree; its content was deliberately not fetched. Its presence alone is not evidence of a private-secret leak. Historical commits, secrets, user data, binary assets, arbitrary application-source contents and external deployment hosts were not scanned.

### Issues requiring attention before calling the repository current

1. Repository dependency versions differ from the current preview: reviewed `package.json`/lockfile use zod 3.25.76 and the lockfile resolves seroval 1.6.9; the preview previously reported zod 4.6.6 and seroval 1.7.3. This proves a snapshot mismatch, not its cause or a new vulnerability result. Review approved Git sync/branch status before assuming the repository contains recent fixes; no sync was initiated.
2. The reviewed CI permissions job still directly starts a local backend and invokes `scripts/test-no-skip.ts`, rather than the project's current guarded `test:db` workflow. The quality job invokes the broad `test:unit` script. Given the documented analytics-test incident, do not execute that broad command against shared production without an explicit isolated/opt-in safety guard. Workflow execution/history was not inspected.
3. The sync template uses `RADAR_SYNC_SECRET` and targets `https://radar.e20e.tools/api/admin/radar/sync`; it also permits manual dispatch. The enumerated tree has no `radar/` input file. It therefore appears to be an unconfigured/legacy template, not verified successful sync. Its configured secrets, custom-domain availability and runtime status were not inspected and no dispatch occurred.

### Completion boundary

The approved one-off static R23 dependency/workflow review is complete for this snapshot; no detected Hold usage in that inspected scope. Automated full-repository scanning and production infrastructure acceptance are not implemented or certified. No further repository is required for the selected scope; additional deployment/application repositories require explicit selection if broader organisational Hold coverage is wanted. Existing workspace read access sufficed and nothing was linked or reconfigured.
