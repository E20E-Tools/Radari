# Editor permission acceptance coverage — 2026-10-31

## Scope and safety

Local source review and tests against disposable Postgres only. Browser service requests are intercepted; websockets are blocked. No hosted sessions, production queries, migrations, production writes or deployment.

“Publication” here means committed editor changes appearing in the live public projection and a fresh signed-out radar view, not deploying the application or enabling retired editions.

## Covered

- Create/update/delete: editor/admin success; viewer/no-role/anonymous/missing identity denial; demotion and quadrant revocation; audit attribution and complete state preservation after denial.
- Quadrant-scoped create/update/delete, both directions of forbidden quadrant moves, and unrestricted editor/admin behavior.
- Import add/update/merge, malformed payloads, mid-batch failure, complete rollback and corrected retry.
- Browser: save/read-back, role revoked while form is open, retained draft and retry, hidden viewer controls, blocked no-role entry, cancel/delete and import failure/retry.
- Added publication acceptance: create and edited details visible to an independent anonymous reader, deleted items absent, failed/denied changes absent, corrected imports visible; add/update/merge projection contents and sensitive-field exclusion asserted separately.
- Added actual admin UI assignment, replacement and clearing, persisted toggle read-back; loaded editor create/update scope denial preserves drafts and all data, clearing restores access. Staff listing is a read-only local fixture; scope reads and saves use real role-scoped SQL.
- Added own/other editor scope isolation, admin visibility, anonymous read denial and direct INSERT/UPDATE/DELETE denial for both editor and admin; another-editor assignment RPC denial.
- Added two independent browser editor sessions: the winning edit persists, stale save retains the losing draft, stale delete leaves complete state unchanged. Separate database tests compare winning revision, projection and audit after stale update/delete.

## Important remaining gaps

1. **Medium — assignment input and audit boundaries.** Unknown quadrant/null target rejection, deduplication and exact grant/audit attribution still need dedicated assertions. Browser replacement/clearing and enforcement are now covered.
2. **Medium — further conflict recovery.** Retained drafts and stale delete are covered; explicit overwrite-action recovery and truly simultaneous SQL lock contention remain untested. Browser sessions deliberately submit the winning save before the stale save.
3. **Medium — suspension/session expiry/MFA/service gates.** Other suites cover portions of these controls; the editor acceptance flow does not explicitly combine them with an already-open form or import preview and assert denial without public/audit changes.
4. **Medium — actual editing from the pop-up and full detail page.** SQL tests verify `modal`/`detail` source cannot bypass permissions, but browser mutation acceptance currently uses Settings. This is not equivalent to exercising those entry points end-to-end.

These are coverage gaps, not confirmed authorization defects. Generic direct radar-write and public privacy tests exist elsewhere; they should not be described as wholly untested. Realtime push delivery is not tested: websockets are intentionally blocked, and publication checks use a fresh visitor read.
