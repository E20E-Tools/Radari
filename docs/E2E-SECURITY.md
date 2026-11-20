# End-to-end security suite

`src/lib/e2e-security.db.test.ts` runs `e2e/security/run.py` against a throwaway, socket-only
PostgreSQL started by `scripts/db-test.ts`. It runs in CI as its own **Isolated tests (e2e-security)** job (own throwaway database) on every pull request, push to `main`, release tag (`v*`) and manual run.

Run locally: `bun --no-env-file scripts/db-test.ts src/lib/e2e-security.db.test.ts`

## Isolation

- Database: refuses to start unless `isDisposableDatabase` confirms the throwaway socket DB.
- Users: four synthetic accounts (admin, editor, viewer, other) created in the throwaway DB only.
- Backend: `e2e/security/fixtures.py` is a local auth/data stand-in that runs every query as the
  signed-in user's role and claims, so real RLS and database functions decide access.
- Browser: keeps the app's real CSP. It talks to `https://e2e-isolated-local.supabase.co`, which
  Playwright answers from the local stand-in; that host is never contacted. Any other outside host is
  aborted and fails the run (static font hosts are aborted but not counted).
- App server: outbound traffic is forced through a dead proxy (`HTTP(S)_PROXY=127.0.0.1:9`), so no
  email, webhook, AI provider or hosted backend can be reached.
- Nothing is published, deployed or written to the hosted project.

## Coverage

Auth (login, failed login, session persistence, sign-out, expired token, unsafe redirects);
authorization (visitor/viewer/editor/admin pages, admin sections, privilege-escalation regressions,
cross-user IDOR on saved views, reviewed anon-callable function list in `anon-functions.json`);
API (unsupported methods refused, exact-origin/CSRF checks with stored-effect verification, malformed
and oversized bodies, response bounds); import (oversized/malformed/empty files refused in the UI,
formula cells never stored live, no writes before confirmation, all-or-nothing rollback, viewer has
no import control). Positive controls (admin sees admin sections, a valid error report is stored)
make sure checks can fail. Verified by mutation: disabling the API fall-through guard fails 7 checks.

## Reports

`/tmp/browser/e2e-security/` holds `report.md`, `report.json`, screenshots and traces of failing
browser groups; CI uploads it as an artifact on failure (7 days, synthetic data only).
