# Testing — agent rules

## root-39

- E2E security: `e2e/security` via disposable DB + local backend stand-in; real CSP kept, outbound blocked (docs/E2E-SECURITY.md). API paths never fall through to HTML (`refuseApiFallthrough`).

## root-40

- Tests: units deny fetch (real-module files: `OWN_PROCESS`); DB via socket-only `test:db`; U12 blocks hosted traffic; R23 checks DB identity/TLS; smoke GET-only.

## root-59

- Lint fails on unused imports/variables (`_` prefix ok); unused params allowed.

## Tooling separation

- Run cached ESLint and standalone Prettier sequentially; never embed Prettier in ESLint. Why: formatting workers previously stalled the full lint run.
- Quality commands: `bun run typecheck`, `bun run lint:eslint`, `bun run format:check`, `bun run lint`, `bun run test:unit`; `bun run check` runs types, lint and units.
- OWN_PROCESS files run individually; runner-budget mocks must not replace rate limiting or SSRF checks in other suites. Why: sharing those mocks produced false passes and failures in security assertions.
- Current-schema DB suite: `bun run test:db:current` builds each file's throwaway DB from `supabase/tests/schema-current.sql` + `reference-data.sql` (every migration; structure and built-in rows only). Add a test to `CURRENT_TESTS` once it targets today's model; refresh both files with `bun run test:db:current:snapshot -h <local> ...` after applying new migrations to a local throwaway DB. The older `test:db` keeps its own snapshot (dumped by PostgreSQL 17, loaded on 16 through `scripts/portable-snapshot.ts`) and replays, and skips every file listed in `scripts/db-current-tests.ts`. Why: the old snapshot predates many migrations and cannot test new rules.
- Browser flow `adopt-flow-browser` (move → cyber clearance → approve → Adopt) reuses the E2E security fixtures on its own ports (app 8093, backend 54997).
- The desktop quarterly PDF download test reads downloaded PDFs with `pypdf` (`python3 -m pip install pypdf==7.3.1` for local runs). Run the focused browser checks with `bun run test:db:current src/lib/settings-shell-audit-browser.db.test.ts` and `bun run test:db:current src/lib/quarterly-pdf-browser.db.test.ts` separately.
- Windows: DB runners need PostgreSQL 16 tools on PATH (`C:\Program Files\PostgreSQL\16\bin`; the pre-push hook adds it, and sets `PYTHONPATH`/`PLAYWRIGHT_BROWSERS_PATH` when unset); tests must accept CRLF line ends in `psql` output and feed long SQL on stdin instead of `psql -c`. Why: psql on Windows ends lines with CRLF and long command-line arguments break. Both runners load the PostgreSQL 17 snapshot through `scripts/portable-snapshot.ts` on 16.
- Local gate: `bun run hooks:install` once per clone; `.githooks/pre-push` runs typecheck, lint, format, unit tests, migrations, build, bundle budget and (when PostgreSQL is installed) `test:db:current`. Why: CI can be unavailable.
- UI quality gate (`src/lib/ui-quality-browser.db.test.ts` → `e2e/flows/ui_quality.py`) runs on every push: 24 key pages in desktop light, desktop dark (first 8) and phone must have no axe WCAG 2.1 A/AA violation, no sideways scroll, exactly one h1, no page error, no control without a name, and no button/field under 24px (radar SVG and sliders exempt). App port 8094, backend 54997; files run one after another. Why: the measured audit results stay true after later changes instead of drifting back.
- Browser runs start with `e2e/warm_app.py` (via `warmApp`) on the fresh dev server: `runIsolatedBrowser` warms sign-in only, because the warm-up counts against each test's time limit; the UI gate and e2e-security also warm the radar and Manage; CI runs the UI gate as its own `ui-quality` job. Why: on a cold server the first timed page missed its limit or was reloaded mid-import when Vite bundled a late dependency, and with the gate inside `current` that job ran past 40 minutes (11 Dec 2026).
- Windows browser runs: the runner passes only allowlisted variables, so point Python at user-installed Playwright with `PYTHONPATH` (e.g. `%APPDATA%\Python\Python315\site-packages`) and `PLAYWRIGHT_BROWSERS_PATH` (`%LOCALAPPDATA%\ms-playwright`). The Python fixtures accept the same disposable-database locations as `scripts/disposable-db.ts` (a `radar-db-*` folder in the system temp folder). On a loaded machine the dev server can need minutes per first page view, so a local run can fail for time alone. Why: the gate ran on Linux CI only and could not start on Windows.
