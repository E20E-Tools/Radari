# Changelog

## 2026-12-11 — Component map runs on our own servers

- The daily `component-map.yml` workflow now runs on the self-hosted runners like every other workflow; GitHub-hosted minutes are no longer paid for.

## 2026-12-11 — Browser test runs no longer fail for time

- Browser runs first load sign-in once on the fresh dev server (`e2e/warm_app.py`; the UI gate and e2e-security also load the radar and Manage), so the first timed page no longer misses its limit while the server compiles. The adoption and sign-in-designs suites get two more minutes for the warm-up.
- The dev server now bundles TanStack Router core, h3 and seroval at start-up; finding them mid-test reloaded open pages and failed the Settings and design-save browser runs.
- `@tanstack/history` is bundled when the dev server starts, so the quarterly PDF run is not reloaded mid-import.
- CI runs the UI quality gate as its own `ui-quality` job; the `current` job had grown past its 40-minute limit.

## 2026-12-11 — Product name Radari

- The visible product name is now Radari: page titles, the installed-app name, the sign-in fallback, the new-version notice, chat and webhook messages, Teams cards and ticket titles (`[Radari] …`).
- The saved site name in Settings is not changed by this release; an admin renames it in Settings › Site name.
- Unchanged on purpose: domains, ticket labels (`tech-radar`), storage keys, database identifiers and the archived reports.

## 2026-12-11 — Repository renamed Radari-Main

- The GitHub repository `tech-radar-v2` is now `E20E-Tools/Radari-Main` (the old URL redirects); the self-host repository becomes `Radari`.
- The component-map guard, the Settings diagram links and the diagram-rebuild default repository use the new name, so those jobs keep running.
- Unchanged on purpose: the product name, domains, database identifiers and the archived reports.

## 2026-12-10 — Settings review and quarterly report preview

- Review saved and draft Settings values side by side and undo individual fields before saving.
- Preview quarterly totals, ring distribution, and source rows before downloading the same data as PDF.
- Run desktop Settings and quarterly PDF acceptance as individually rerunnable CI jobs.

## 2026-12-10 — Desktop settings and quarterly PDF checks

- Desktop browser tests verify that Settings search and legacy links open the right controls, and that a saved site name survives reload and restoration.
- Settings search keeps the destination bookmarkable and moves keyboard focus to it after the section finishes loading.
- Browser tests download Q3 and Q4 reports from Settings and check their totals, quarter-end rings, original addition rings, and committee decisions against synthetic history.

## 2026-12-10 — Settings navigation and readability

- Replaced the Settings landing dashboard with a grouped directory and placed the operational overview behind disclosure. Consolidated users, teams and permissions, plus request rules, committee and compliance. Old links and saved shortcuts resolve to the merged sections.
- Settings search lists each matching destination once and opens Git sync under Integrations. The search focus outline is visible, and the Emerald settings style uses opaque card surfaces for consistent contrast.
- Lightened the four ring colours and used dark numbers in Tobe night mode for clearer radar markers.

## 2026-12-10 — Quarterly report history

- Quarterly radar snapshots use dated technology history through the report's cutoff. The additions table uses the ring recorded at creation or in the first dated history entry.

## 2026-12-09 — Quarterly reporting and update recovery

- Closed-quarter reports reconstruct technology records from the change log. Reports stop when required data cannot be read. Historical risk scores omit ownership and dependency factors because the corresponding records only describe current stewardship.

- Compose updates retain the running image and stop writers before taking a recovery copy. Failed restores leave the app and scheduled jobs stopped.

## 2026-12-08 — Pre-push hook runs the database tests on Windows

- The pre-push hook skipped the database tests whenever PostgreSQL was not on PATH, which is how its installers leave it, so the Windows-only failures fixed on 2026-12-07 went unnoticed. The hook now looks in the usual install folders (preferring 16) before skipping, and points the browser runner at a user-installed Playwright when `PYTHONPATH` and `PLAYWRIGHT_BROWSERS_PATH` are unset. Running the suite through the hook also showed that three files (identity account flow, R24 retention, security audit) started real database sessions that took close to the 5-second test limit; under load they timed out and left sessions open, which then broke the committee vote-lock test. Those files now allow 30 seconds per test.

## 2026-12-08 — Line endings are LF everywhere

- A `.gitattributes` file keeps checkouts in LF. On Windows, `format:check` failed on 1397 files only because Git wrote CRLF line ends, so the pre-push checks always failed. Brand SVGs keep their bytes. Existing clones change on the next fresh checkout of each file (a new clone is the simplest way).

## 2026-12-08 — Committee vote lock test no longer flaky

- `src/lib/gov-vote-lock.db.test.ts` failed now and then on CI with the vote accepted. The voter waited at most 5 s for the decider's lock and then voted anyway; when the decider's psql started slowly the vote landed before the decision. Both sessions now wait up to 60 s for each other's signal and fail with a clear message if it never comes, instead of racing on. With the decider started 8 s late the old test fails and the new one passes; five normal runs pass.

## 2026-12-07 — Database tests pass on Windows

- Seven database tests failed only on Windows because of how they called psql, not because of a database fault. Three discarded a result with \g /dev/null and now use \gset. Four read psql output without allowing for Windows line endings and now normalise them. The dependency-monitoring test sent an oversized statement on the command line and now sends it on standard input. The full current-schema suite (48 files) passes on Windows.

## 2026-12-06 — Test snapshot refreshed to migration 0168

- `supabase/tests/schema-current.sql` and `reference-data.sql` now include migrations 0156–0168 (they stopped at 0155). Built offline in a PostgreSQL 17 container: the previous snapshot plus each migration in order, then `scripts/db-snapshot-current.sh`; no hosted database was read.
- Four rehearsal tests re-applied a migration that cannot run twice, so they now check the installed state: architecture snapshots (0167) and drift notice (0168) run their checks without re-applying; the read-policy merge (0166) checks each person's reads against the pre-merge results; the committee vote lock (0158) drops the case that showed the old race. The other rehearsals still re-apply their idempotent migration.

## 2026-12-06 — Component map: faster view switching

- Views and checks on the Component map now build closed tables, tree branches and check lists only when they are opened, and work out each layout once per page visit. Before, every view drew all of its hidden rows (up to 1,600 cells or 833 tree files) on each switch, which took 0.4–1.3 s; the check calculation itself was already about 15 ms.

## 2026-12-06 — Component map views and checks (codeflow's view menu)

- Settings → System health → Component map gains a **Views** card with eight ways to draw the same map, after codeflow's view menu: Graph (folders as a force layout), Treemap (every file sized by lines), Matrix (folder × folder import counts), Tree (the folder tree with every file), Flow (Sankey from importing to imported folders), Cluster (folder boxes with one dot per file), Bundle (folders on a circle with curved import links) and Layers (pages → components → hooks → server functions → server-only → integrations → modules, with imports that go against that order dashed). Colour by top folder or kind of file; pick a folder to highlight its links, or a file to open it in the file explorer.
- A **Checks** card, after codeflow's issue list, from file-level facts only: wide change impact (a quarter of all files or more), large files (600+ lines), many imports (15+), import cycles, and files no other file imports (worded as "no importer found", since some files are loaded by name).
- Not carried over: codeflow's Code view and function-level checks (they need source or function data, which the map deliberately does not hold), churn colouring (git history), 3D (a new dependency) and share links. Layouts are hand-written and deterministic in `src/lib/code-map-views.ts`; no new dependency. The views load as their own 9 KB chunk. Every picture has a table or list with the same facts.

## 2026-12-06 — Component map folder names

- The src root folder reads "src/" everywhere on the Component map (lists, diagram and file facts showed "src/." in some places), and the folder diagram boxes show the same "src/..." names as the lists.

## 2026-12-06 — Component map in Settings

- Settings → System health → Component map (admins only): every file under `src/` (tests excluded) and its imports, a folder-level diagram, a file diagram (what it uses, what uses it), and "what a change here can affect" (every file that imports it directly or through others, with the pages it reaches). Also lists the most depended-on files and any import cycles. Idea from codeflow (MIT); the analysis is our own, on the repository's TypeScript compiler (`scripts/code-map.ts`).
- The map is made from the code during every build (`virtual:code-map`, server bundle only), so it always matches the running version without a scheduled job, Actions minutes or a commit. The browser gets it only from the admin server function `getCodeMap` (registered under `settings_access`); the build refuses to put it in the browser bundle. It holds paths, names and counts only, never source text.
- Daily workflow `component-map.yml` (05:11 UTC, read-only): rebuilds the map from `main`, runs its tests, keeps it as a 30-day artifact and writes what changed since the previous run (files added or removed, counts, new import cycles, most depended-on files) to the run summary. It never commits, opens pull requests or deploys.

## 2026-12-06 — Last two isolated CI failures (found in self-host)

- Touch screens: the security page's "Most targeted endpoints" buttons are 44 px tall; the UI gate's phone view flagged them at 30 px once it ran to the end.
- Architecture snapshot test: the first-run row is dated after the 30 rows before it. All share `now()`, and the keep-24 trim broke the tie by random id, so about one run in 25 trimmed the first run at once and the duplicate went in.

## 2026-12-05 — Remaining isolated CI failures (permissions-4)

- A browser leaving a page mid-render is no longer recorded as a critical SSR error. h3 answers an aborted request with the same 500 as a crash, so every dropped connection queued an admin ops alert ("HTTPError: The operation was aborted"). Real SSR failures are still recorded.
- English-only test waits for the first visible circle; with menu icons hidden below 1536 px, a bare `svg circle` matched a hidden icon and timed out.
- Insights test unroutes each browser context before closing it, so a request still in flight no longer breaks the next context.
- Isolated browser runs keep the local app's output and print its last 120 lines when a script fails, so the server error behind an intermittent ops alert shows in CI.
- Removed the stray root file `1` (a UI-gate page list) added by accident in #94.

## 2026-12-04 — CI on main green again after billing fix

- Home cards with a custom background keep their high-contrast active filter chip; the Tayfi workspace rule no longer overrides it (contrast was 1.45 on a black card).
- Header: at 1280 px and wider the site title no longer shrinks to an ellipsis. Long titles stop at 12rem (20rem from 1536 px) and the search field gives way first. Phones gain a few pixels from tighter gaps, so short titles fit in two lines. The Tayfi logo and tagline are unchanged.
- The header test's measuring copy now keeps the title's letter spacing. The insights test reports which notification was queued if one appears; that CI failure did not reproduce locally.
- Header menu icons now appear from 1536 px; at 1280 px an editor's full menu plus the brand overflowed the page by 66 px.
- Touch screens: the security log's timestamp buttons and the feature-switch filters are 44 px tall.
- CI: the `current` job may run 40 minutes; the UI gate had outgrown 12, which hid the failures below. The trends late-notice rehearsal now creates the `ai_trends` switch it needs, and the new-version test starts listening only after going offline (a check already under way had counted as an offline request).

## 2026-12-04 — Database types regenerated

- `src/integrations/supabase/types.ts` regenerated from a throwaway local database with every migration (through 0168), never the hosted one (review L-5). 99 tables and functions were added; none were removed. The newer generator also lists computed fields and marks NOT NULL JSON columns as non-null.
- 23 `as never` casts on table names, function names and their arguments are gone, so these calls are type-checked again. `member_activity_stats` keeps its cast because no migration creates it. Saving categories or settings now refuses an empty value instead of sending null to a NOT NULL column.

## 2026-12-04 — Images only from the site and its storage

- CSP `img-src` is now `'self' data: blob:` plus the backend storage origin, instead of any https site (review S-4).
- The Home Builder saves an image only if it is a branding image or a file from the site's storage, and shows the reason next to the field. Layouts saved earlier still load; an older outside image shows its alt text instead of a blocked image.

## 2026-12-04 — Top bar fits at 1024 px

- At 1024–1279 px the top-bar links and the separator use slightly less padding, so the account button no longer pushes the page sideways (the UI quality gate caught it at 1024 px). Wider screens are unchanged.

## 2026-12-04 — Readable radar axis labels on small radars

- Ring and quadrant labels on every radar style now grow on small radars (embeds, phones) so they show at least 11px on screen, up to 1.8× their design size. Label fitting and wrapping widen with them. Large radars are unchanged: at full size the markup is identical (review D-12).

## 2026-12-04 — Lighter ADR viewer

- ADR code blocks are highlighted with 18 languages (bash, shell, C#, CSS, diff, Dockerfile, Go, INI/TOML, Java, JavaScript, JSON, Markdown, Python, SQL, TypeScript, XML/HTML, YAML, plain text) instead of `rehype-highlight`'s 37. Other languages show as plain code. The ADR chunk drops from 63 to 37 KB and all JavaScript from 1472 to 1446 KB (limit unchanged at 1480 KB).

## 2026-12-04 — Review leftovers

- Softer depth: menu and `shadow-lg` shadows drop to 7% alpha in light mode (borders carry the separation), and the decorative glow on the ring dots of the Technologies columns is gone.
- One z-index scale (1, 10, 20–30, 40, 50, 60, 100) is documented in the interface rules and enforced by a test.
- Seven more reads that asked for 2,000–10,000 rows in one request now read in pages of 1,000 (AI architecture tools, assistant facts, request decisions, member activity, monthly review); a test stops new single requests over 1,000 rows.
- Shared code: one print helper for HTML reports, and the sitemap and emergency sign-in use the existing public Supabase client instead of their own copies.
- Not changed: radar label sizes (they are in radar drawing units and feed label fitting and the home visual tests).

## 2026-12-04 — Tayfi for every colour theme

- The Tayfi workspace (calm canvas, card header, pill navigation, menus, 16px section cards) now applies with every colour theme, not only Hub. Colours come from the chosen theme.
- The Hub palette is the Tayfi palette and is defined once, so the embed and theme previews match the workspace. It is now covered by the contrast tests: form-field edges were darkened to 3.3:1 and the dark chart blue lightened.
- Help, API docs and other reading pages keep a readable column width instead of stretching across wide screens.
- Smaller fixes: loading skeletons stop pulsing with reduced motion, the entry page title is a heading, update-strip buttons are 40px on phones, and Archy's greeting no longer opens over the filters on phones.

## 2026-12-04 — Review clean-up

- The public radar export (`/api/public/radar`, JSON and CSV) reads in pages of 1000 instead of one `.limit(5000)` request, so the server's row cap cannot cut it short. New `readAll` helper with tests.
- Ring names use one typed helper, `ringKey()`, instead of 70 `as never` casts in 43 files.

## 2026-12-04 — Dependency advisories

- Cleared the critical and high `bun audit` advisories in development tools: `cross-spawn` 7.1.0 (eslint) and `minimatch` 11.0.10 (typescript-eslint). One low KaTeX advisory remains, accepted until the next mermaid upgrade (docs/DEPENDENCY-AUDIT.md).

## 2026-12-04 — One "today" on every screen

- Sixteen screens (dashboard, My week, reviews, table, timeline, lifecycle, exit plans, committee helpers, health scores and others) worked out "today" from the UTC day while the server and database use Riyadh. Between 21:00 and midnight UTC they disagreed about what was due or overdue. They now use `riyadhToday()`; a unit test stops new UTC "today" checks in screens. Download file names keep the UTC date.

## 2026-12-04 — Security hardening

- Admin-only actions that checked the role directly (weekly digest preview/test, AI owner suggestion, AI consistency check, executive briefing, request triage, Git sync status) now use the shared admin guard, so a revoked session is refused at once and denials are audited. A unit test lists the remaining direct role checks.
- Admin-sent password-reset links use the configured site address instead of request headers. The help booklet download fetches from the site address, not the request's Host.
- The emergency sign-in MFA step is rate-limited per account. Six job routes lost their unused GET handlers; every job route is POST-only (tested).
- CSP `img-src` keeps `https:` because Home builder image blocks accept any https URL; noted in the code.

## 2026-12-04 — Formatting gate restored

- Formatted the seven files from the Tayfi changes that failed `bun run format:check`, so `bun run check` passes on main again. No behaviour change.

## 2026-12-03 — Committee workspace

- Updated the committee rail, meeting highlights and boardroom scorecard to use shared day and night colors.

## 2026-12-03 — Tayfi navigation and color consistency

- Unified workspace, dropdown and mobile drawer colors in light and dark mode. Adjusted header branding and the tracking board surfaces.

## 2026-12-03 — Full-width Tayfi workspace

- Applied the Hub canvas, warm panels and charcoal navigation across Radar routes. The embed retains its independent layout.

## 2026-12-03 — System map and database domains

- Settings → System health → Architecture & diagrams gains two diagrams drawn with diagram-design in the site's own colours, so they follow dark mode and colour themes: a **system map** (9 parts; PostgreSQL row-level security highlighted as where permissions are enforced) and a **database domain map** (145 tables in eight domains; the radar catalogue is the hub the other domains' keys point at). Domain counts and arrows are read from the generated schema files (`src/lib/schema-domains.ts`); an undrawn link is shown in the card and fails a unit test. The four existing diagrams, viewer and downloads are unchanged.
- The same diagrams are committed as `diagrams/system-map.*` and `diagrams/domain-map.*`, shown in `diagrams/ARCHITECTURE.md` and in a new "How it is built" section of the README. Refresh with `bun scripts/diagrams/editorial-preview.tsx`; a test fails when the SVGs no longer match the data.

## 2026-12-03 — Archy portrait

- The chat, floating launcher and contextual help menu now share Archy's cyan-eyed portrait. The launcher responds to page activity and respects reduced motion.

## 2026-12-03 — 0168 applied

- `0168_architecture_drift_notice` applied to production with owner approval and verified: `architecture_drift_notice(text, integer)` is a definer function with `search_path=public, pg_temp`, runnable by `service_role` only (not `anon` or `authenticated`); no notice was sent; the security advisor still shows the same 271 accepted findings and none for it. Moved byte-for-byte to `drizzle/migrations/`, journal entry 168.

## 2026-12-03 — Architecture follow-ups: accurate drift check, history, drift notice (staged 0168)

- Drift check compares only the app's own tables (schema public). Before, the first snapshot would have listed about 30 auth and storage keys as differences.
- Database diagram now also reads the migrations after the test snapshot (it stopped at 0155), so it matches production: 63 foreign keys, none missing. The snapshot refresh itself waits for PostgreSQL 17 ([open items](OPEN-ITEMS.md)).
- The tab's "checked against the code on" date comes from `diagrams/diagrams-meta.json`, which moves only when a generated source changes.
- New in the tab: a list of the tables with no foreign key (grouped by name), a history of the kept snapshots (rows chart and table), and a notice with a link to the jobs list when `CRON_SECRET` is missing.
- Monthly drift notice to active admins (in-app only, once per distinct set of differences) via staged `supabase/pending/0168_architecture_drift_notice.sql`; the bell links it to the tab. Rehearsed on a disposable database.
- Supabase security advisor: 271 findings in five groups reviewed and recorded as by design in [SECURITY-AUDIT](SECURITY-AUDIT.md).

## 2026-12-03 — 0167 applied; snapshot job POST-only

- `0167_architecture_snapshots` applied to production with owner approval and verified: RLS on; `anon` has no access and `authenticated` can only read (admins through the policy); `architecture_catalog()` runs for `service_role` only and lists 182 tables and 93 foreign keys; no advisor finding names the new objects. Moved byte-for-byte to `drizzle/migrations/`, journal entry 167; the rehearsal test reads it from there.
- The snapshot job accepts POST only, like every other job (#77).

## 2026-12-03 — Architecture & diagrams in Settings, with monthly and manual updates

- New tab: Settings → System health → Architecture & diagrams (admins). It shows the system architecture, one request end to end, the database relations (63 tables linked by 59 foreign keys) and the complexity hotspots. Each diagram opens in a full-screen viewer with zoom, pan, fit and SVG/PNG downloads. A code graph card holds graphify's report (818 files, 6,133 nodes, 189 groups, no import cycles) and a downloadable interactive graph.
- Diagrams live in `diagrams/` (Mermaid sources, SVG, PNG, `ARCHITECTURE.md`) and are drawn by `scripts/diagrams/generate.py` with graphify, trailmark and Mermaid in a local headless browser. No diagram source is sent to an outside service, and the app ships images only (no diagram engine in the bundle).
- Live snapshot (needs the staged `supabase/pending/0167_architecture_snapshots.sql`): tables with row estimates, foreign keys, Postgres version, deployment and which services are set up (true/false only). It is taken on the first visit after each deployment, monthly by the new `architecture-snapshot` job, and with an admin-only Update now button (6 an hour). The tab also says whether the live foreign keys still match the diagram.
- Automatic rebuild: `.github/workflows/architecture-diagrams.yml` regenerates the diagrams after each change to `main` and on the 1st of each month, and opens a pull request when they changed (it never pushes to `main`). Admins can start it from the tab once `GITHUB_DIAGRAMS_TOKEN` is set (3 an hour, audited). Details: [archive record](archive/architecture-diagrams.md).

## 2026-12-03 — Touch-sized controls app-wide, Back between Settings tabs, safer test guards

- Touch screens: tabs, segmented choices (period, view and ring pickers), toggle buttons, Settings card titles and the Following report button are at least 44 px tall. Switches, info (i) buttons and the section feature label keep their look but get a 44 px tap area. Mouse layouts are unchanged.
- Settings: switching tabs adds a history entry, so Back returns to the previous tab instead of leaving Settings. Unsaved-change protection still applies.
- UI gate: the phone view emulates a touch screen and fails on buttons or tabs with a tap area under 44 px. A new check confirms Back between Settings tabs.
- Test safety: the disposable-database guard (TypeScript and both Python copies) refuses paths with `..` or nested folders under `/tmp/radar-db-*`. The account-menu Notifications rule is a tested function (`showsNotificationsEntry`). The editor acceptance test gives a visitor's first page load up to 180 s on slow machines.

## 2026-12-03 — Review fixes: touch-sized Settings tabs, Notifications menu, safer test cleanup

- On touch screens, Settings tabs are 44 px tall and the section header's feature label has a 44 px tap area (it looks the same). Mouse layouts are unchanged.
- The account menu shows Notifications whenever there is something to set: the Notifications page, the weekly digest or request emails. It used to need the weekly digest.
- The Windows test cleanup stops only test dev servers (they start with `--strictPort`), so a developer's own `bun run dev` from the same checkout keeps running.

## 2026-12-02 — Browser DB tests leave no dev server behind on Windows

- After each `test:db` and `test:db:current` run, Windows stops any vite dev server of this checkout that a timed-out test left running (`scripts/stray-dev-servers.ts`). Without it, one timeout kept the port busy and every later browser test failed to start.
- `english-only-browser` checks the rebuilt Settings (Name, logo & About tab; Site look group) instead of headings removed on 1 Dec 2026. `home-layout-browser` waits up to 30 s for the reset dialog to close, since the first save compiles its server function. `home-layout-visual-font` proves the display font on Technologies with a probe heading, since that page's title has been hidden on wide screens since 30 Nov 2026; Settings still uses its real headings.

## 2026-12-02 — Old Settings links settle on phones; DB tests run on Windows

- Old Settings links (e.g. `/manage?section=appearance`) redirect once. The redirect re-ran on every render, and on a slow phone each new navigation cancelled the last, so the page never settled. Live since #69; found by the UI gate.
- `test:db` on Windows: current-schema files no longer run on the older snapshot (path separators), so 94 of 106 Windows failures go away. psql helpers that send Arabic, em dashes or long SQL use stdin. Python browser scripts accept the Windows temp folder (`scripts/disposable_db.py`). `RADAR_DB_ONLY` re-runs chosen runs.
- Browser DB tests stop vite's whole process tree on Windows (`stopServer`), so no dev server is left holding a port. The UI gate reports a page that never answers within 120 s, records progress with `UI_GATE_PROGRESS`, and names only elements that really widen the page.
- Checked locally: all 33 Settings pages and layouts pass on the phone view. The remaining Windows-only failures are one PostgreSQL 17 test (needs 17; this machine has 16) and slow-machine browser timeouts.

## 2026-12-02 — Settings fits phones; faster, filterable UI gate

- Settings home no longer scrolls sideways on phones (group cards shrink to the screen). Settings search results name their tab ("Site look › Top menu") and skip tabs the person cannot open.
- The UI gate checks its four views side by side, can check a subset (`UI_GATE_ONLY`, `=` for one exact address; `UI_GATE_VARIANTS`), names the elements behind sideways scrolling, rechecks a late page heading, refuses to start when an old dev server holds its port, and stops vite's whole process tree on Windows.
- Checked locally: Settings pages pass in phone, dark and laptop views. A full `test:db` run on Windows did not finish in two hours and showed unrelated Windows database-test failures; see the PR.

## 2026-12-02 — Settings rebuilt: five groups, fourteen sections

- Settings went from 25 sections in 6 groups to 14 in 5: Site (Site look), Radar content (Technologies, Radar structure, Import & backup), People & access (Users & teams, Permissions, Sign-in & security), Workflow (Requests, Committee & compliance), and AI, integrations & system (AI, Integrations, Notifications & email, System health, Activity & reports).
- Merged sections show their former sections as tabs; only the open tab loads, and every tab keeps its role, MFA and feature gates. Old links and moved tabs open the new place.
- Personal email choices (weekly digest, request updates) also show on the Notifications page; Settings keeps My notifications only while that page is off.
- Section headers show the feature switch behind them (On/Off, linking to the switch). The landing page puts "Needs attention" first and lists each merged section's parts.
- UI gate pages use the new addresses and add the landing page, new tabs and one old link.

## 2026-12-01 — Remove legacy font stylesheets

- The unversioned `public/fonts/<slug>.css` copies (kept for tabs opened before 1 Dec 2026) are removed early, with owner approval, with their copy step in `scripts/build-fonts.ts`. Pages load only `public/fonts/v/<slug>.<hash>.css`; regenerating gives the same versioned files. `theme-fonts.test.ts` checks the old copies stay gone.

## 2026-12-01 — Faster local test backend, live check output, more gate pages

- Local test backend (`e2e/security/fixtures.py`) keeps a small pool of database connections through psycopg when it is installed, instead of starting psql per call: same results, 4 ms instead of 112 ms per call on this machine. Without psycopg (or with `E2E_SQL_PSQL=1`) it uses psql as before.
- Browser acceptance runs show their output as it arrives (`runStreaming` in `scripts/isolated-browser-run.ts`, used by the UI gate and every isolated browser test), and no longer print it twice.
- Red and amber labels on their own tints were measured in every theme (lowest 4.74:1); `theme-contrast.test.ts` now checks them. The one blue tinted label already uses its own darker text.
- The UI gate covers 20 more pages: committee overview, pipeline, decisions and reports; assistants, usage, dependency monitoring, cyber review; manage report, requests and integrations; seven more Settings sections; What's new and Editions. Overall limit two hours.

## 2026-12-01 — Loading headings, readable tinted labels, unused-index recheck

- Loading screens name the page for screen readers: the committee and general page placeholders and the Requests fallback have a hidden h1 and a status message.
- New colour `primary-ink` (primary with a quarter of the foreground mixed in) for primary text on a primary tint. Plain primary measured 4.0–4.45:1 there in light mode; `primary-ink` is at least 5.97:1 in every colour theme, light and dark. Used on 16 labels: status badges, pills, the account initials and the committee initials.
- Committee calendar entries are at least 24 px tall.
- Unused-index recheck: 37 indexes (2 new from 0165, hours old), 424 KB in total, all on small tables. Drop none; recheck in March 2027 (open items).

## 2026-12-01 — 0166 applied; UI gate and home visual check fixes

- `0166_merge_permissive_read_policies` applied to production with owner approval and verified: `radar_change_events` and `technology_requests` each have one permissive SELECT policy (the restrictive `feature_service_read` is unchanged); the multiple-permissive-policies advisor findings are gone. Moved byte-for-byte to `drizzle/migrations/`, journal entry 166; the rehearsal test reads it from there.
- UI quality gate passed locally (94 page visits, four viewports) after fixes: Settings section placeholder has `role="status"`, committee initials use the foreground colour, committee choice buttons are at least 24 px tall.
- Home visual/font check runs on Windows (shared disposable-database guard, slower startup, temp folder, longer local waits). Locally everything but the font part passes; the font part stops when Publish hits the app's own server deadline on a heavily loaded machine.

## 2026-12-01 — Staged: one read policy per table (0166); current DB tests run on PostgreSQL 16

- Staged `supabase/pending/0166_merge_permissive_read_policies.sql` (advisor 0006, multiple permissive policies): `radar_change_events` and `technology_requests` each get one SELECT policy whose condition ORs the two originals word for word. Rehearsal `merge-read-policies.db.test.ts` (requester, other viewer, editor, admin, no role, visitors): identical rows before and after. Not applied.
- UI quality gate runs on Windows: the Python fixtures accept the Windows temp folder like `disposable-db.ts`, the gate waits up to 5 minutes for the dev server and 45 s per page, and prints each issue under its page. A local run on 1 Dec 2026 reached the pages but timed out on a heavily loaded machine; no verdict on the pages from it.
- `test:db:current` loads the PostgreSQL 17 snapshot through `portable-snapshot.ts` when the local server is 16 (the Windows setup), like `test:db`.
- `request-comments.db.test.ts` (0163/0164 rehearsal) now runs and passes: it treated a harmless NOTICE as an error and read two columns of one row as two lines. The applied functions were right.
- zod stays in the start-up bundle: 19 start-up modules use it, including client-side checks (home layout, requests, governance, feedback), not only server-function validators. Moving it means restructuring those modules for ~25 KB gzip.

## 2026-12-01 — Radar styles load on demand

- RadarChart takes its renderer from `radar/styles/load.ts`: Pulse (the default) stays in the start-up bundle and the other 15 styles load as small files when chosen. The saved style is known only after the settings load, so the server and the first client render already drew Pulse; the chart keeps the style on screen until the chosen one arrives (no empty frame). The Appearance picker, theme cards and the registry test keep the synchronous registry.
- Start-up app chunk: 155 → 142 KB gzip (513 → 449 KB raw); `check:bundle` passes. Checked a production build locally with the public Supabase settings: guest home draws the Mission radar like production, the `mission` file loads once, no start-up error.
- Not changed: zod (89 KB raw) and the Supabase client (~200 KB raw) stay in the start-up vendor chunk; moving them needs a separate look at which start-up modules use them.

## 2026-12-01 — Advisor fixes applied (0165), table roles on phone cards

- Applied `0165_advisor_indexes_and_admin_read_initplan` (owner approved, without CI): indexes on `request_comments.parent_id` and `usage_aliases.item_id`, and `active_admin_read` on `admin_account_action_requests` now calls `auth.uid()` once per query (same rule). Verified on production: the policy reads `is_active_admin((SELECT auth.uid()))`, both indexes exist, and the performance advisor no longer reports unindexed foreign keys or the RLS initplan. File moved byte-for-byte from `supabase/pending/` to `drizzle/migrations/`, journal updated.
- Phone cards: `TableStackLabels` also sets explicit table roles (table, rowgroup, row, columnheader/rowheader, cell). Some browsers (Safari with VoiceOver) stop exposing a table once it is `display: block`. The visual column label has empty alt text, so it is not read twice. Not tested with VoiceOver here.
- Open items: remove the unversioned font stylesheets from 2026-12-15.

## 2026-12-01 — Phone sorting, versioned font stylesheets, fewer preloads

- Phones: the technologies table and the health score list hid their sort buttons with the header row. A "Sort by" picker with an ascending/descending button (`PhoneSort`) now shows above the cards below `sm`.
- Font stylesheets are also written as `public/fonts/v/<slug>.<hash>.css` and served with a one-year immutable cache (`vercel.json`), so a return visit makes no font requests. The unversioned copies stay for tabs open from an older build. Paths come from the generated `src/lib/font-files.ts`; the home font acceptance script expects the new path (thresholds unchanged).
- The head script no longer preloads number fonts (JetBrains Mono, IBM Plex Mono); they load with their stylesheet when a page uses them.

## 2026-12-01 — Deferred fonts wait for the saved theme

- Checked on production after #58: the head script loaded only the saved theme's fonts, but `DeferredFonts` then added DM Sans and Space Grotesk, because it ran while the default settings were still on the page. `RadarColorTheme` now sets `data-theme-ready` once the saved settings are loaded, and `DeferredFonts` (loading and caching) waits for it.

## 2026-12-01 — Phone cards for row tables, saved-theme fonts only

- Phones (< 640 px): 29 more row tables show as cards (technologies, workbench, requests, decision log, members, activity, audit, monitoring, security, dependencies, usage discovery, reports, governance, health, inspector, AI limits). Column names come from the header row (`TableStackLabels`, `lib/table-stack.ts`), so cells need no extra markup; a `data-label` in the markup still wins. Cross-tables (compare, permission matrix, committee calendar, radar comparison) keep scrolling inside their box.
- The card CSS now sits in the components layer, so utilities on a cell (`hidden sm:table-cell`, padding) still apply.
- UI quality gate (phone pass): every `.table-stack` table must show as cards that fit the screen, with column names on cells.
- Fonts: no default-theme font links in the page head any more. A return visit loads only last visit's theme fonts and preloads their main file (`src/lib/font-files.ts`, generated by `build-fonts.ts`); a first visit loads the default theme's fonts.
- Unused indexes (read-only): 35 never-scanned indexes, 408 KB in total, 22 cover foreign keys; none dropped. Details in [archive](archive/2026-12-01-unused-indexes.md).

## 2026-12-01 — Font caching, phone table cards, advisor review

- Head scripts: the router re-inserts inline head scripts on later head renders, so they can run more than once per page load. All three are safe to repeat (polyfill checks first, pre-paint and font boot guard); noted in `__root.tsx`.
- Font files are named with a content hash (`scripts/build-fonts.ts`, files regenerated, contents unchanged) and `vercel.json` serves `/fonts/files/*` with a one-year immutable cache. The font stylesheets keep revalidating.
- Fonts in use: only families the page renders are downloaded (checked on production). DM Sans is fetched once before a saved non-default theme applies; with the long cache that is once per browser. No code change.
- Phones (< 640 px): `.table-stack` shows each row as a card with "column: value" lines instead of a sideways-scrolling table. Used on AI view tables (dashboard), the review list and Settings › completeness by section.
- Supabase advisors (read-only): fixes staged in `supabase/pending/0165_advisor_indexes_and_admin_read_initplan.sql` (two foreign-key indexes, one RLS policy calling `auth.uid()` once per query); see open items. Other findings already known or deliberate.

## 2026-11-30 — Phone/tablet/dark check, 1024 px gate, font stylesheet copies

- Checked on production: Dashboard, Technologies, Requests, Settings, Reviews and Notifications at 375 px and 768 px show the small page label and do not scroll sideways (wide tables scroll inside their own box). Dark-mode contrast of the new label, the Settings title and its info tip: 9.4, 17 and 9.4 (light 7.2, 14, 7.2).
- UI quality gate: new `laptop` pass at 1024×768 over the first 8 pages, where the full top-bar menu first appears.
- The head font script ran up to three times per page load and added a copy of each theme font stylesheet every time; it now skips a family already on the page (test runs it twice).
- Load timing on production: HTML ready at ~0.5 s; files come from the edge cache in ~90 ms each. The ~4 s to first paint measured in the app's built-in browser came from slow local delivery of small files, not the server. Font cache headers left unchanged (unversioned file names).

## 2026-11-30 — Top bar fits at 1024 px

- Between `lg` and `xl` (1024–1279 px) the top bar was ~120 px wider than the screen, so every page scrolled sideways. In that range the menu links drop their icons, the brand block may shrink (title ellipsis, full title on hover), and the collapsed search box becomes the quick-finder button. Measured on production: 1022 px at 1024, unchanged layout from 1280 up.

## 2026-11-30 — Quiet page titles

- One shared `PageHeading quiet` replaces the hand-written `sr-only` titles on 12 pages and the bare `AnalyzePage` header. From `lg` up the title stays hidden, since the main menu highlights the current page there. Below `lg` the menu is folded away, so the title shows as a small muted label. Screen readers always get the h1. Covered by `PageHeading.test.tsx`.
- Checked on production: on desktop the current page's menu link is clearly highlighted (filled pill, `aria-current="page"`).
- Settings landing page: same slim row as the section header ("Settings" plus an info tip for the intro).

## 2026-11-30 — Settings: slim section header (option A)

- Each Settings section opens with one slim row: the trail (Settings › group ›) ends in the section's h1, the section description moved behind an info tip, and "Pin section" is a quiet button on the right ("Unsaved changes" stays beside it). Search, sidebar and the landing page are unchanged.

## 2026-11-30 — Clean tops on the remaining pages

- Visible title hidden (screen-reader h1 kept) on Notifications, Committee decisions, Architecture assistants, Technology workbench, Radar comparison and Questions & answers. Intro paragraphs removed on Decisions, Radar comparison and Q&A. Kept on purpose: the AI-use notice on Architecture assistants (suggestions only, counts toward the daily AI limit) and the live "Showing n of m" line on the workbench.
- Monitoring and Security audit: retention is findable again through a small "Data retention" info tip.
- UI quality gate covers 24 pages (added Trends, Timeline, Inspector, Dependencies, AI Suggest, Decisions, Notifications, Help); the desktop-dark set (first 8) is unchanged.

## 2026-11-30 — Clean page tops everywhere

- Analyze pages (History, Compare, Inspector, Timeline, Dependencies, Trends, AI Suggest) now default to `AnalyzePage bare`: no breadcrumb, icon, visible title or description. The title stays as a screen-reader h1; status lines (`meta`, such as last run or "Approximate snapshot") sit on the left and page actions on the right.
- Dashboard, Reviews, Monitoring, Security audit and Dependency monitoring: visible title and intro paragraph removed; the title stays as a screen-reader h1. The retention sentences on Monitoring and Security audit went with their intros (retention itself is unchanged).
- Technologies: the count line is now a summary chip ("12 / 40 technologies · Following 3") aligned with the ring tiles.
- Follow-up after the production review: on Analyze pages the page navigation pills now come first, then the status line and actions (they had moved above the navigation).
- Requests top spacing measured on production: the tabs start at the standard 24 px page padding, so no change was needed.

## 2026-11-30 — Cleaner page tops

- Requests: no visible breadcrumb, title, description or top "New request" button (owner request); the tab bar stays and already offers "New request". `AnalyzePage` gains `bare`, which keeps the title as a screen-reader h1.
- Technologies: the "Technology tracking" title is hidden visually and kept for screen readers (one h1 per page).

## 2026-11-29 — Requests polish and reply notice

- Applied `0164_request_comment_reply_notice` (owner approved without CI): a reply on a request comment sends the thread starter an in-app notice, unless they wrote it, were @mentioned in it, or can no longer read the request. Verified on production: the function carries the change, `anon` cannot run it, `authenticated` can. Its rehearsal case has not run yet (CI refused for billing).
- Overview tiles: "Approved" shows its share of decisions, "Rejected" shows its own share instead of the approval rate.
- Board queue view: picking one status (for example Rejected) shows only that status's column at full width, instead of empty stage columns with the result scrolled off-screen.
- `/requests` starts its first reads (workspace access and the requester's list) while the session is verified (`staticData.warm`; the server functions authorise each call as before), and the list is not fetched a second time on mount.
- UI quality gate checks the requests regressions: unknown `?tab=`, tabs on screen at phone width, and a closed request's outcome wording.
- Dark mode reviewed on the overview and queue: no text below WCAG AA contrast.

## 2026-11-29 — Start-up preload for pages without SSR

- The reported ~4 s pause on every full load did not reproduce. Measured on the live site: cold Playwright loads at 1× and 4× CPU, plus signed-in loads in the built-in browser. Server TTFB was 0.3–0.5 s, no long task exceeded 140 ms, and no gap followed the first wave. The longer stalls seen came before the document request (cold DNS/TLS in a fresh browser) or from a hidden browser pane.
- Real hop fixed: TanStack Start preloads the client entry plus only its direct imports, so pages without SSR (everything under `/_authenticated`, such as `/requests`) requested `start-vendor` (~145 KB) only after `start-app` had finished downloading. A small client-build plugin in `vite.config.ts` now lists every chunk the entry reaches by static import, and the root preloads `start-vendor` with the first wave. Emitted code and file names are unchanged. A/B on local production builds (150 ms RTT, 50 Mbps, 4× CPU, `/requests`): `start-vendor` ready at about 1.05–1.08 s instead of 1.15–1.79 s.
- `/requests` load chain shortened:
  - Plain `/requests` no longer redirects to `/requests?item=`. `item` is optional, and links stop passing `item: ""`.
  - The feature guard reads the flags and the audience check together instead of one after the other.
  - The router starts downloading the matched routes' code when navigation begins, instead of after every `beforeLoad` guard. Guards still decide what renders; signed-out visitors still land on `/auth`.
  - A/B on local production builds, signed in, against a stub backend adding 300 ms per call (2 runs each): the page code loaded at 0.75–0.9 s instead of 4.7 s, and the requests data calls started at 3.0 s instead of 4.8–5.0 s.
- Session check and feature check run in parallel:
  - When a session is stored, `/_authenticated` starts each child page's feature-guard reads alongside its own `getUser()` check. Each guarded page carries `staticData.feature`, kept equal to its guard key by `feature-route-guard.test.ts`.
  - The child guard consumes that result once, within 5 s. Anything left over is cleared when the next `/_authenticated` navigation starts or a session check fails, so a result read under one session is never reused under another. The guard still makes every decision.
  - A/B signed in against the same stub (5 runs each): the guard calls started about 6 ms after the session check instead of about 340 ms after, and the requests data started at a median of 2.45 s instead of 2.80 s.
  - Signed-out and revoked sessions still land on `/auth`. A revoked session now sends the two read-only guard calls before the redirect.
- Server-side audience check faster:
  - `checkFeatureAccess` reads the feature flags and the caller's role together.
  - `requestFeatureRole` (also used by the feature request middleware) used to run Auth's `getUser`, then `user_roles`, then `is_active_admin`, one after another. It now reads the role row and the admin-activity check for the token's `sub` while Auth verifies the token, using the caller's own token so RLS still applies. Those reads count only when Auth confirms that same user; otherwise the caller is a guest, as before.
  - Tokens without a readable `sub` keep the old order. Errors still surface as before. An early admin-check failure is ignored for non-admins, who never read it before.
  - The logic lives in `feature-role-resolve.ts` with decision tests.
  - A/B signed in against the stub (+300 ms per call, 5 runs each): the audience call took 0.6–0.8 s instead of 1.3–1.4 s, and requests data started a median of about 0.97 s after the session check instead of 1.45 s. Signed-out and revoked sessions still land on `/auth`.
  - Cost: non-admins now also trigger one `is_active_admin` read per check.

## 2026-11-29 — Requests follow-ups

- `/requests?tab=<unknown>` (for example an old `tab=queue` link) opened a blank panel with no tab selected, because the router keeps search keys it did not recognise; it now opens the default tab.
- The Requests tab bar wraps instead of scrolling sideways, so "New request" and "Review queue" are no longer hidden off-screen on phones and narrow windows.
- `closed-wording.test.tsx` also covers applied and withdrawn requests, and approved-but-not-applied requests (still in progress, still waiting).
- Staged, not applied: replies on request comments also notify the thread starter (`supabase/pending/request_comment_reply_notice.sql`; rehearsal case in `request-comments.db.test.ts`).
- Checked, no change: Settings opens in about 1 s on a phone-size window and sections switch in 0.25–0.4 s; the earlier ~20 s came from a hidden browser pane. Every full page load (home included) has a ~4 s pause before its second wave of requests; see "Start-up preload for pages without SSR" above.

## 2026-11-29 — Requests: closed-request wording

- Queue inbox and board no longer show "Waiting N days" on applied, rejected or withdrawn requests; the request tracker states how a closed request ended ("Closed: rejected", "Complete: applied to the radar") instead of a percentage. Found on the live page after the redesign; covered by `closed-wording.test.tsx`.

## 2026-11-29 — Requests redesign (UI only)

- Every requests screen redesigned: overview pipeline (counts per stage, each opens the matching queue filter), toned KPI tiles, My requests summary, cards with a journey rail ("Step 2 of 4 · In review"), stepper wizard with type tiles, request page hero, two-column layout (container queries, so the review sheet stays one column), tracker with stage nodes and target cards, toned timeline, decision tiles and comments.
- Distinct status hues are request-scoped tokens in `styles/requests.css` (`--rq-*`, `data-rq`), independent of the site palette; every status also has a label and its own icon. Motion (`rq-rise`, `rq-lift`, breathing current step, flowing rail) runs only under `prefers-reduced-motion: no-preference`.
- No data, permission, server-call or decision-rule changes; layout settings keys unchanged. Checked locally by server-rendering the screens with fixtures: axe WCAG 2.1 AA clean in light and dark, no sideways scroll or sub-24px controls at 390px. Bundle: CSS 46/50 KB.

## 2026-11-28 — Threaded request comments (0163) and trends-late notice (0162), applied

- Applied 2026-11-28 without the CI rehearsal (owner instruction; GitHub Actions billing blocked), after a rolled-back dry run with behaviour checks on production: `0162_trends_late_notice_once` (late notice once per late period) and `0163_request_comments`. 0163 adds `request_comments`, read-only to the requester, admins and editors through RLS, with writes only through `request_comment_add` (thread or one-level reply, mentions limited to people who can read the request, in-app notice linking to the request), `request_comment_resolve` (author or admin) and `request_comment_people`. Behind the new `request_comments` switch, which is checked in the database too. Rehearsal: `src/lib/request-comments.db.test.ts` (rolled back).
- Request page: a Comments section (start a thread, reply, mention, resolve or reopen). It renders and queries nothing until the switch is installed and on. Thread rules live in `lib/request-comments.ts` (tested).

## 2026-11-28 — Reports jump links; staged trends-late notice change

- Settings › Reports: "On this page" links jump to Reports and charts or the Quarterly report (the report views sat below the long quarterly cards).
- Staged (owner approved; not applied): `supabase/pending/trends_late_notice_once.sql` sends the "weekly AI trends report is late" admin notice once per late period instead of every week. Rehearsal `src/lib/trends-late-notice.db.test.ts` runs in the current suite; apply to the hosted database only after it passes on CI.
- Phone-width check of the new layout options on production (requests inbox and board, GovCom cards, timeline, rings and track, reports waffle, Appearance): no sideways scroll, small controls or clipped elements.

## 2026-11-28 — Review fixes (today's layout work)

- Review queue: the Open filter now also shows requests approved but not yet applied (`readyToApply`), so the tab count matches the list, "Approved — ready to apply" shows by default and the board's Ready to apply column fills. Tested.
- Reports: the Visitor figures and Daily activity previews are hidden when visitor analytics is off, and a preview link no longer opens an empty tab.
- Appearance › Reset site style says it also resets page layouts.
- Wording: Overview "entered · 90 days" and the quarter comparison say "entered a ring" (additions count, by the quadrant a technology is in now) instead of "moved in".

## 2026-11-28 — Analysis tiles, What's new, layouts in use

- Analysis pages: `Kpi` (AnalyzePage) takes an optional change badge and trend line, and its empty state now uses the shared Settings empty state. Trends' Moves tile shows the change against the 12 months before and a monthly trend (`lib/move-trend.ts`, tested).
- Help › What's new: a dialog of recent changes in plain language, marked New until opened in this browser; admin-only notes are shown to admins only (`lib/whats-new.ts`, tested; the seen marker is a per-browser convenience).
- Settings › Overview: "Page layouts in use" lists every layout choice in force, marks the ones changed from the defaults, and links to Appearance (`lib/layout-summary.ts`, tested).

## 2026-11-28 — Export, import and reset page layout choices

- Settings › Appearance › Page layouts: Export choices downloads every layout choice (technology page, GovCom layout, requests page, GovCom parts, reports views) as one JSON file, and Import choices loads one into the draft; nothing is saved until Save. Each area also has a Reset to default button.
- Imports are capped at 20 KB, must be this app's file kind and version, and every value goes through the same parsers as saved settings (unknown values fall back to defaults; areas missing from the file keep the current draft). `lib/page-layout-bundle.ts`, tested.

## 2026-11-28 — Formatted committee minutes (GovCom option)

- New GovCom parts choice, Meeting minutes: Plain text (today) or Formatted. Formatted adds a toolbar (heading, bold, italic, bulleted and numbered lists, quote, link) and a Write/Preview switch, and shows the minutes formatted.
- Minutes stay text in the same field (a small markdown subset), so plain minutes, AI drafts, vote-result inserts, approval and exports are unchanged; there is no DB change and no stored HTML. Rendering is lazy (`gov/MinutesMarkdown.tsx`) with a fixed element list, single line breaks kept, and https/mailto links only (`lib/minutes-format.ts`, tested). This replaces the rich-text editor idea, which needed a new dependency and HTML sanitising.

## 2026-11-28 — Layout option render tests, test flakes, Settings search

- `layout-views-render.test.tsx` server-renders every new Appearance option (requests inbox/board/filter menu, GovCom track/faces/timeline/rings/quarters, reports heatmap/waffle/paired bars/sparkline) and checks names, roles and text alternatives. The CI browser suites cover the default views.
- Flakes: U12 editor pages use the cold-load allowance for every step (10 s failed at a different step each run). The Adopt flow gives the clearance confirmation 45 s. The search timing guard is 8 s for 20,000 items (2.4–3.7 s measured on slow machines; a quadratic slowdown is still caught).
- Settings search finds the requests page, GovCom parts and reports views (for example "heatmap", "review queue", "member cards").

## 2026-11-28 — Reports view options (Settings › Appearance)

- Admins choose how report figures and charts are drawn in Settings › Appearance › Page layouts › Reports. Preview links (`/manage?section=reports&rview=part:value`, not saved) open the matching tab. The default is today's reports. Stored as `settings.reportsViews` (`lib/reports-views.ts`, safe defaults); only signed-in admins open reports, so there is no projection change.
- Visitor figures: number cards or cards with a trend line. Daily activity: bars or a calendar heatmap with a legend. Technologies per quadrant: stacked bars or a waffle (one square per technology). Optional paired bars of ring moves this quarter against last quarter.
- Presentation only: the same data, filters, permissions and exports. Patterns come from MIT 21st.dev components (Stat Card, Activity/Heat Calendar, Waffle Unit Chart, Paired Bars), rebuilt on app tokens with text alternatives and no motion. Left out: a date-range calendar (Visitors already has 7/30/90/custom), components without a stated licence, and a PDF viewer (heavy dependency; exports download directly).

## 2026-11-28 — GovCom part views (Settings › Appearance)

- Admins choose how each committee screen shows its records in Settings › Appearance › Page layouts › GovCom parts. Every choice has a Preview link (`/manage/committee?tab=…&view=part:value`, not saved). The default is today's GovCom. Stored as `settings.govcomParts` (`lib/govcom-parts.ts`, safe defaults); signed-in committee users read full settings, so there is no projection change.
- Meeting steps: step boxes or a progress track. Attendance: list, or list plus a row of member initials ringed by status. Team: table or member cards. Execution: list, or a timeline above it (bars to due dates, progress, today line). Targets: bars or rings. Optional decisions-by-quarter columns above the decision record.
- Presentation only: votes, attendance, actions and decisions still use the same controls and committee checks. Patterns come from MIT 21st.dev components (Milestone Chart, Avatar group, Team Section, Gantt Chart, Radial Progress, Quarterly Roadmap Columns), rebuilt on app tokens without motion. Left out: a second calendar (GovCom has one), the countdown (Mission Control already has one), and a rich-text minutes editor (new dependency plus HTML sanitising; its own change).

## 2026-11-28 — Requests page layout options (Settings › Appearance)

- Admins choose each part of the requests page in Settings › Appearance › Page layouts › Requests page; every option has a Preview link (`/requests?queue=…&filters=…&activity=…&wizardSteps=…`, not saved). The default is today's layout. Stored as `settings.requestsLayout` (`lib/requests-layout.ts`, parsed with safe defaults). Signed-in users read full settings, so there is no projection change.
- Review queue: List (today), Inbox (grouped by technology, wait time, Review button) or Board (columns by stage, view only). Filters: status pills (today) or a Filters menu with removable chips.
- Request page: one timeline (today) or Activity tabs (All / Messages / Status changes), and an optional admin Decision log table. New request: compact or described steps.
- Presentation only: every option opens the same review panel, so decisions keep their required reason, gates and server checks. Patterns come from MIT 21st.dev components (Approval/Access Request Inbox, Kanban, Filter Menu, Activity Tabs, Audit Log, Stepper) and are rebuilt on app tokens. Left out: nested comment threads with mentions and resolve (would need new request data), Linear-style filter tokens (duplicate the Filters menu), and upload state cards (the licences were not stated).

## 2026-11-28 — Admin display components (21st.dev patterns, rebuilt on app tokens)

- New `src/components/ui/admin-display.tsx`: metrics bar, change badge, status badge, partition bar, filter chip, empty state and timeline. Patterns come from MIT-licensed 21st.dev components and are rebuilt on the app's own tokens, with no code copied. Meaning never rests on colour alone, and the partition bar has a text alternative.
- Settings › Overview: ring counts are a metrics bar with "moved in · 90 days" badges (`lib/overview-stats.ts`), there are partition bars by quadrant, and recent updates are a timeline.
- Settings › Technologies: active filters are removable chips, "no results" is an empty state with Clear filters / Add technology, and row indicators are toned status badges.
- Notification bell: notices are grouped by day (Today / Yesterday / date) with filters for the kinds present (Radar, Requests, Committee, Other) (`notificationGroup`, `groupByDay`).

## 2026-11-28 — Reduce repeated CI runs

- New pull request updates cancel superseded checks. Isolated suites run after quality passes and skip README-only or documentation Markdown updates. Manual runs and version tags retain full coverage.

## 2026-11-28 — Markdown loads only with home text blocks; CI test clean-up

- The markdown stack (react-markdown, micromark, unified) was in every page's start-up code because the home text block imported it. It is now `src/components/home/HomeRichText.tsx`, loaded lazily inside a Suspense boundary: the server waits for it, so the first HTML still holds the formatted text (`home-rich-text.test.tsx`). `start-vendor` 177 → 142 KB gzip; budget passing.
- `permissions-3` (failing on every branch run, passing on `main`): `batch-f-browser.py` now drops in-flight routes before closing each context (same "Request context disposed" pattern fixed in the builder check), and U12 reports why the technology dialog stays open after Save (alert text, Save button state) with the cold-load allowance instead of failing on a bare 10 s timeout. Not yet run on CI (Actions billing blocked again on 28 Nov).
- Old DB rehearsals left as they are: the open-items rule moves or retires each when its feature is next touched, and several guard staged R01/R03/R04 changes.

## 2026-11-28 — AI builder keeps Archy hand-offs; CI flakes (#29)

- The AI dashboard/report builder dropped a hand-off from Archy if its effect restarted (account id refresh, remount) before the re-run answered; the pending hand-off is now put back for the next run. Its Linux browser acceptance now passes on CI (first green run since #20).
- Vote-lock race test waits on a `pg_locks` signal instead of query text; home visual/font acceptance allowed 35 minutes (pixel and glyph thresholds unchanged); builder browser check drops in-flight routes before closing contexts and prints diagnostics on failure.

## 2026-11-28 — Fewer JavaScript files on first load

- The browser bundle had 355 JS files (164 under 2 KB, one per icon) and the home page preloaded 108 of them. `vite.config.ts` now groups start-up code (`$initial`) by library into `start-react`, `start-tanstack`, `start-vendor` and `start-app`, and lazily loaded `lucide-react` icons into one `icons` chunk. Result: 148 JS files, 8 modulepreloads on `/` and `/auth`.
- The groups split by library, never by `maxSize`: a `maxSize` split produced chunks that imported each other in a cycle and the app failed at start-up ("t is not a function"). TanStack Start's own client packages and entry import the app's router, so they stay out of the library groups (otherwise one group captures the whole start-up graph). Start-up chunks now import one way only (app → vendor/tanstack → react).
- Bundle budget unchanged and passing (largest chunk `start-vendor` 173 KB of 175 KB; all JS 1370 KB). Start-up JS is about the same in bytes (~443 KB gzip vs ~418 KB for the 109 production preloads); the gain is ~100 fewer requests. Not the cause of the slow dashboard in one Chrome profile (requests queued in the browser, site loads in under a second elsewhere).

## 2026-11-27 — Extra table privileges for browser roles revoked (owner approved, 0161)

- Found while verifying 0160: the migration role's default privileges still give `anon` and `authenticated` TRUNCATE, REFERENCES and TRIGGER on new tables (0148 removed only MAINTAIN). Hosted: `authenticated` holds them on 6 tables (the four `admin_*` tables from 0146 and both AI panel tables), `anon` on the four `admin_*` tables, where it also holds SELECT/INSERT/UPDATE/DELETE that RLS already blocks.
- `supabase/pending/revoke_extra_table_privileges.sql` revokes the three privileges on every public table, all `anon` grants on the four `admin_*` tables, and the default for new tables. `authenticated` keeps its SELECT/INSERT/UPDATE/DELETE grants and every policy is unchanged. Rehearsal: `revoke-extra-table-privileges.db.test.ts` (12 extra grants recreated, 0 left, other grants and policies identical). Not reachable through PostgREST; defence in depth.
- Owner approved; applied to the hosted database as `0161_revoke_extra_table_privileges` and moved byte-for-byte into Drizzle history. Hosted check: extra grants 30 → 0, `anon` grants on the `admin_*` tables 16 → 0, all other browser-role grants and every policy identical (md5 before and after), `service_role` unchanged on all 143 tables, and the `postgres` default for new tables now `arwd` for browser roles.

## 2026-11-27 — Review L3 and L5 (owner approved; pins table applied as 0160)

- L3: admin-only server functions confirm the caller's session with Supabase Auth (`getUser`) after the active-admin check (`admin-session.ts`, called from `assertActiveAdmin`), so an admin signed out everywhere or whose password was reset loses admin access at once instead of when the token expires. Fails closed (no token, Auth error or another user); the denial is audited with its reason. Other server functions keep the local token check; suspension stays enforced in SQL.
- L5: a shared AI panel's pin is now per person. Private panels keep the pin on the panel row; for shared panels the row pin is the default and each person's choice is stored in the new `ai_dashboard_panel_pins` (own rows only, shared panels you can see, feature-gated, removed with the panel). Anyone who sees a shared panel can pin or unpin it for themself; an admin unpinning it no longer hides it for everyone. Owner approved; applied to the hosted database as `0160_ai_dashboard_panel_pins` and moved byte-for-byte into Drizzle history. Hosted check: RLS on, four own-row policies, feature-gate and touch triggers, no rows, `anon` has no access. (The app still falls back to the panel row if the table is missing.)

## 2026-11-27 — Review database fixes applied (owner approved)

- Owner approved both by name; applied to the hosted database as `0158_gov_vote_item_lock` (M2: a committee vote waits for a decision in progress and is then refused, instead of landing after the count) and `0159_lifecycle_licence_notice_queue` (M3: licence-change notices found during the committee hold are queued and sent after release). Moved byte-for-byte from `supabase/pending/` into Drizzle history (root-57).
- Before applying, the hosted bodies of `gov_vote_write`, `lifecycle_record` and `lifecycle_finish` were checked to match 0124/0152 exactly. Hosted check after: all four function bodies match the files, every one is security definer with `pg_temp` last and executable by `service_role` only; `lifecycle_licence_notice_queue` has RLS on, no browser grants and no rows.
- Nothing is sent by this change: the committee hold (`gov_settings.notices_released`) is unchanged.

## 2026-11-27 — Low fixes from the 2026-11-27 review (L1, L2, L4, L6–L9)

- L1: password-reset emails link to `SITE_URL` (`passwordResetRedirect`), never to the request's Host.
- L2: Supabase Auth calls made by the server-function middleware (claims, JWKS) get a 10 s deadline (`auth-fetch.ts`); database calls keep none, so a long import or replace is never cut off mid-write.
- L4: deleting an AI panel you cannot see (someone else's private panel, or already gone) now reports "could not be deleted" instead of success.
- L6: business "today" (AI views, Archy facts and change proposals, owner suggestions, committee action status, assessment warnings) uses the Riyadh calendar day (`riyadhToday`), as the database does; hash salts and rate-limit days stay on UTC.
- L7: the public SSO-domain lookup is rate limited per visitor (fails open).
- L8: ADR markdown shows images as links and never loads them.
- L9: DEPLOYMENT.md names Vercel as production and documents `CLIENT_IP_SOURCE`; OUTBOUND-HTTP.md notes that DNS pinning is possible on Vercel's Node.js runtime; OPEN-ITEMS no longer asks to merge the deployed AI view builder.
- Left out on purpose (owner decision or risk): L3 session revocation, L5 per-person pins for shared panels, and the stale header comment in the applied migration `0156` (applied files stay byte-for-byte). L10 was fixed in #22; L11's tests came with #22 and #23.

## 2026-11-27 — Medium fixes from the 2026-11-27 review (M2, M3, M4; SQL staged, not applied)

- AI views (M4): `loadVisibleRows` (`src/lib/ai-view-rows.ts`) flags a view `incomplete` when a page read, the settings read or the row cap fails, and falls back to the public mirror only when `radar_items` really returned no rows, never after an error. Reports, dashboard previews, saved panels and Archy's build reply say the view may be incomplete.
- Committee votes (M2, staged): `supabase/pending/gov_vote_item_lock.sql` makes `gov_vote_write` take `FOR SHARE` on the item before checking that voting is open, so a vote cast while `gov_decide` records the decision waits and is then refused instead of landing after the count. The two-session rehearsal (`gov-vote-lock.db.test.ts`) reproduces the race on today's function and shows the staged one closes it.
- Licence notices (M3, staged): `supabase/pending/lifecycle_licence_notice_queue.sql` queues a licence-change notice found while the committee hold is on (service-only `lifecycle_licence_notice_queue`) instead of dropping it; `lifecycle_finish` sends queued notices on the first run after the hold is lifted (same recipients and dedupe key) and closes ones a later change or a source reset superseded. Rehearsal: `lifecycle-licence-queue.db.test.ts`.
- Neither SQL file is applied to the hosted database; both wait for owner approval (open items).

## 2026-11-27 — Fixes from the 2026-11-27 review (H1, M1, L10)

- Client IP (H1): production runs on Vercel, where `cf-connecting-ip` is whatever the client sends, so any visitor could choose its own anonymous rate-limit key. `trustedClientIp` now reads the header the hosting edge overwrites: `x-vercel-forwarded-for` (then `x-real-ip`) on Vercel, `cf-connecting-ip` only on Cloudflare Workers, and none elsewhere unless `CLIENT_IP_SOURCE` names the edge. Rate limits, recovery sign-in and security events all use it. Tests cover each platform and a missing header.
- AI view builder (M1): history dates are read through `historyDay` (month-only dates become the first of the month); entries with a null, missing or unparseable date are skipped instead of breaking every report and dashboard. Saved panels are computed one by one, so one broken panel no longer fails the whole list.
- Format check (L10): `docs/CHANGELOG.md` back to LF line ends; one test file formatted. Report: [archive](archive/REVIEW-2026-11-27.md) (PR #21).

## 2026-11-27 — AI view builder: tolerant spec check

- Live test: a free-text report request failed with "The view description was not valid", because the model only sees the JSON Schema as text and one slip (a null, an out-of-range `limit`/`days`, over-long text or an invented column) rejected the whole spec.
- `parseViewSpec` now tidies the reply before the strict check: text is cut to its limit, numbers are clamped, nulls take defaults, and unknown columns are left out and reported. Each block is checked on its own, so a malformed block is dropped with where it failed instead of sinking the view. Unknown sources, operators, displays and extra keys are still refused; errors now name the failing path.
- Follow-up after re-testing on production: a `limit` of 0 (the model's "not set") now takes the default of 100 rows instead of being clamped to 1.

## 2026-11-27 — AI report and dashboard builder (staged, off)

- Reports gets an "Ask AI" tab and the Dashboard an "Your AI panels" section: describe a report or dashboard view in plain language and the AI returns a declarative view spec (allow-listed sources, fields, filters, groupings and chart types; `src/lib/ai-view-spec.ts`). The server validates it and runs it in TypeScript over the radar rows the caller's own session can read. The AI never sees radar rows and never writes SQL or code.
- Reports export with the existing exporters (Excel, CSV, JSON, Word, HTML, Markdown, text). Dashboard previews can be pinned once they render, then unpinned or deleted; panels store only the spec in `ai_dashboard_panels` (owner-only, admins may share with role holders, 24 per person, audited when shared).
- Archy gets a fourth mode, "Build a report or dashboard": one AI call, then a link that hands the validated spec to the Reports or Dashboard screen (per-account session storage, re-validated and re-run there, no second AI call).
- Two switches, `ai_report_builder` (admins) and `ai_dashboard_builder` (signed in), depending on `ai`; they use the existing budget, daily limit and assistant lifecycle. Owner approved 2026-11-27: applied on the hosted database as `0156_ai_view_builder` and switched on by `0157_enable_ai_view_builder`; the screens appear once this branch is merged and deployed. Details: [archive](archive/ai-view-builder.md).

## 2026-11-26 — Job schedules wired (owner approved "do all")

- Vercel Cron now lists six jobs when `CRON_SECRET` exists at build time: ai-trends (Mon 05:17 UTC), ticketing (daily 04:23), lifecycle-refresh (daily 03:41), usage-discovery (Sun 02:11), exit-plan-reminders (Mon 05:29), quarterly-report (1 Jan/Apr/Jul/Oct 06:07). Without the secret the list stays empty, as before.
- Fix: these six job routes accept GET as well as POST. Vercel Cron calls with GET, so the weekly AI trends cron would have been refused once the secret was added. Both methods still need the cron secret.
- Delivery holds are unchanged: tickets and end-of-support notices wait for `delivery_released`, the quarterly email for its schedule switch and email setup.

## 2026-11-26 — Current-schema snapshot refreshed to 0155

- `supabase/tests/schema-current.sql` and `reference-data.sql` regenerated (PostgreSQL 17.12) from the previous snapshot plus migrations 0147–0155, so `test:db:current` now runs on the schema the hosted database has.
- The 0149–0152 rehearsals detect the installed tables and re-run only their migration's INSERTs (switches and settings rows) to reach the installed-off starting state; on an older snapshot they still apply the whole migration.
- `feature-controls.db.test.ts`: `SNAPSHOT_MIGRATION` raised to 155.

## 2026-11-26 — Test maintenance

- The three tests that read every source file (`no-direct-radar-writes`, `archy-viewer-bundle`, the route-owner check in `features.test.ts`) get a 60 s timeout instead of the 5 s default, so a busy machine no longer fails them.
- `feature-controls.db.test.ts` no longer fails when `supabase/pending/` is missing (git drops the empty folder); the folder keeps a README.
- The current-schema snapshot stays at the pre-0147 schema on purpose: the 0147–0154 rehearsals apply their migration on top of it and assert the installed-off starting state. Refreshing it means turning those rehearsals into checks of the installed schema (open item).

## 2026-11-26 — New features applied and switched on (owner approved)

- Six staged files applied to the hosted database and moved into Drizzle history: `0149_ticketing_chat_integrations`, `0150_exit_plan_tracking`, `0151_usage_discovery`, `0152_lifecycle_data`, `0153_quarterly_report_schedule`, `0154_ai_architecture_assistants`. Rehearsed together on a disposable PostgreSQL 17 database first.
- `0155_enable_new_features` switches on the 14 new services (audiences as staged). Hosted check: all 14 report enabled, and MAINTAIN grants to browser roles stay at 0.
- Outbound delivery keeps its holds: tickets, end-of-support notices and the quarterly email send nothing until their secrets, schedules and `delivery_released` flags are set (see open items).
- `feature-controls.db.test.ts` also reads migrations newer than the current snapshot (`SNAPSHOT_MIGRATION = 148`).

## 2026-11-26 — Committee service grants and MAINTAIN revoke applied (owner approved)

- Owner approved both by name; applied to the hosted database as `0147_perm_committee_services` and `0148_revoke_maintain_grants`, moved byte-for-byte from `supabase/pending/` into Drizzle history (root-57).
- 0147: explicit "No access" on `committee.view` / `committee.manage` is now enforced in the database (six `gov_*` functions; admins never denied). Hosted check: 6 of 6 functions carry the check.
- 0148: MAINTAIN revoked from `anon` and `authenticated` on every public table, plus postgres default privileges. Hosted check: 96 grants before, 0 after; other table privileges unchanged.
- The six feature branches (#6–#10, #12) merged together; all their switches stay off and their SQL stays staged.

## 2026-11-26 — Ticketing connector and Slack/Teams radar lookup (staged, off)

- Tickets: committee decisions (approved, approved with conditions, rejected, changes requested) and moves to Hold can create a Jira Cloud or Azure DevOps ticket with the decision, technology and link back; key and status are stored. Triggers queue into `ticket_queue`; the `ticketing` job (cron) claims only after the owner sets `delivery_released`, the connector test passed and the `ticketing` service is on. 10 s deadline, no redirects, 64 KB cap, backoff, dead after 5, every attempt in `admin_activity`. Secrets `TICKETING_*` env only. [Setup](TICKETING.md)
- Chat: `/api/public/chat/slack` and `/api/public/chat/teams` answer `/radar <name>` from `radar_items_public` with the public key; Slack v0 and Teams HMAC signatures (5-minute window) checked before any database work; fail-closed 120/min per workspace and 10/min per user. `chat_bot` service off by default. [Setup](CHAT-BOT.md)
- Schema staged in `supabase/pending/ticketing_chat_integrations.sql`; rehearsal `bun run test:db:current src/lib/ticketing-chat.db.test.ts` (PostgreSQL 17, pass). Nothing applied or sent.

## 2026-11-26 — Governance health: health score, tracked exit plans, radar comparison (staged, all off)

- **Health score** (`health_score`): 0–100 per technology from review freshness (25), named owner (20), security status (20), teams using it (15), documentation link (10) and end of support (10, only when a date is known; otherwise not counted and the rest scaled to 100). One tested module `src/lib/health-score.ts`; derived on every view, never stored or editable. Breakdown card on technology pages; sortable list on the dashboard.
- **Tracked exit plans** (`exit_plan_tracking`, needs `reviews`): moving a technology to Hold opens a plan for its owner (stewardship/technology owner; replacement and target date start from stewardship). Steps with due dates, percent complete derived from steps, writes only through permission-checked `exit_plan_*` functions (technology editors or the plan owner; reassign/cancel need technology rights; revision-checked) with an append-only `exit_plan_events` log. Weekly in-app reminders via `notify_users`, held by the existing `delivery_released` hold; new job route `/api/public/jobs/exit-plan-reminders` (no schedule). Admin read-only preview on the dashboard.
- **Radar comparison** (`radar_comparison`, admins): `/radar-comparison` compares an uploaded export (JSON backup with checksum check, public feed or list) or a URL import from hosts in `RADAR_COMPARE_HOSTS` (https, no redirects, public addresses, 10 s, 5 MB) with this radar: same ring, different ring (with a ring matrix) and technologies only one side has. Read-only; nothing is merged.
- Schema staged in `supabase/pending/exit_plan_tracking.sql` (also registers the three switches, off); rehearsed with `bun run test:db:current src/lib/exit-plan-tracking.db.test.ts`. Nothing applied to the hosted database.

## 2026-11-26 — Technology usage discovery (switched off, schema staged)

- New `/usage` page for editors and admins: per technology, which repositories use it; a Drift tab with Hold technologies still used, used packages missing from the radar (Request opens the normal request form pre-filled; Map to technology; Hide) and Adopt technologies used nowhere (shown after the first complete scan). The radar is never edited automatically.
- Admins connect GitHub organizations; the token is a server env secret (`USAGE_GITHUB_TOKEN` or `USAGE_GITHUB_TOKEN_<SUFFIX>`), the database stores only its name. Editors maintain aliases (exact or `prefix*`, per ecosystem).
- Job `/api/public/jobs/usage-discovery` (cron auth, not scheduled) reads `package.json`, `pom.xml`, `build.gradle(.kts)`, `requirements*.txt`, `pyproject.toml`, `go.mod`, Dockerfile base images and `*.csproj`; forks, archived and unchanged repositories are skipped. Writes are fenced by a per-organization lease; partial runs continue next time and never delete repositories.
- Feature `usage_discovery` is off by default; SQL in `supabase/pending/usage_discovery.sql` with rehearsal `usage-discovery.db.test.ts`. `feature-controls.db.test.ts` now adds registry rows staged in `supabase/pending/` inside its transaction, so staged switches are checked too.

## 2026-11-26 — Technology lifecycle data (staged, switches off)

- New switches `lifecycle_data` and `ai_release_notes`, both off. Schema staged in `supabase/pending/lifecycle_data.sql` (not applied); rehearsal `lifecycle-data.db.test.ts` (in `test:db:current`).
- End of support: a cron-authenticated job (`/api/public/jobs/lifecycle-refresh`, lease in `lifecycle_state`, no hosted schedule) reads endoflife.date by name or by an editor-set product. The owner, section editors and admins set the product, the version in use, the package and the release notes link on the technology page (Governance → Lifecycle). Owner notices 6 and 3 months before the version's end of support go through `notify_users`, held by `lifecycle_state.delivery_released`.
- Advisories: count and links from OSV.dev for technologies with a package ecosystem and name. Wording never says a technology is safe.
- Licence watch: package licence from deps.dev. A change is stored and shown on the page; the committee notice follows the existing `gov_settings.notices_released` hold.
- AI release-notes summary (`aiReleaseNotes`, root-19b): on demand, one `runJsonAi` call, unstored draft, reads the saved link through `fetchDocsPage`.

## 2026-11-26 — AI architecture assistants (staged, off)

- Six on-demand assistants on the new `/assistants` page, each behind its own switch (`ai_adr_review`, `ai_impact_analysis`, `ai_duplicate_check`, `ai_request_writer`, `ai_committee_questions`, `ai_owner_suggestion`; all depend on `ai`, all off): ADR review against the radar and the public decision log; ring-move impact (teams, open requests, relations, links); duplicate detection for proposed technologies; a request writer that hands its draft to the normal request form; committee question prep (committee readers and admins); owner suggestion from past activity (admins).
- Same rules as the other AI tools: `ai-architecture.functions.ts` → `runTool` → `runJsonAi` (account check, scope guard on typed text, daily limit, one settled usage row), rate keys `ai:<name>`, caller-session reads only, unstored replies. Impact, duplicate and owner results return their recorded facts even when the provider fails; the duplicate and owner assistants make no AI call when nothing matches. Owner suggestion sends the model anonymous "Candidate N" counts, never account ids or emails.
- Staged in `supabase/pending/ai_architecture_assistants.sql` (registry and flag rows only, installed off); rehearsed on disposable PostgreSQL 17 by `ai-architecture-assistants.db.test.ts`. `feature-controls.db.test.ts` now expects staged keys only once their registry rows exist. Not applied to hosted.

## 2026-11-26 — CI isolated suites get their Python dependencies

- The `current` suite now installs Python, Playwright and Chromium (R03 and UI-quality browser scripts failed with `No module named 'playwright'`). Every browser suite installs `playwright xlsxwriter requests pillow numpy openpyxl`, covering the review follow-up and home visual/font scripts (`No module named 'PIL'`).
- `perm-committee-services.db.test.ts` moved to `CURRENT_TESTS`: it rehearses `supabase/pending/perm_committee_services.sql`, which needs today's governance functions (`gov_self_or_staff`) that the older `test:db` snapshot lacks. Nothing applied to the hosted database.
- The default `test:db` run exceeded the 12-minute step limit, so CI splits it into `permissions-1`…`permissions-5` with `RADAR_DB_SHARD=<i>/<n>`, placing runs longest first by rough CI minutes (unset runs everything, as before). Permission shards get a 26-minute step limit because `home-layout-visual-font` allows 25 minutes.
- Harness fixes uncovered once the browser scripts ran: `review-followup-browser` now gets its own database (its E2E fixtures seeded every `feature_flags` row into the shared baseline and broke `features.db.test.ts`), and the U12 stand-in answers `listCredentialRequests` / `listAdminActions` with an empty list instead of `{}` (the Users page crashed in `PendingCredentialsSection`, so the warm-up never settled).

## 2026-11-26 — Quarterly management report and embeddable views

- Quarterly management report (Settings › Reports and the team dashboard, under "Reports & activity"): pick a quarter and download a PDF with the radar picture, ring movements, new and retired technologies, committee decisions, overdue reviews and the top risks (shared `riskScore`). Admins and editors only, using their own session; facts come from the executive-briefing sources plus the change log and stewardship (`quarterly-report.ts`, `quarterly-report.server.ts`). Admins with AI insights can add the AI executive briefing (this or last quarter) as a separate section labelled AI-generated.
- The PDF is drawn by a small in-repo writer (`pdf-writer.ts`, built-in Helvetica, vector radar; no new dependency) that loads only when a report is made; the radar placement moved to the pure `radar-plot.ts` so the chart and the PDF match.
- Optional quarterly email to admin-chosen recipients: job `/api/public/jobs/quarterly-report` (not scheduled by the app) sends the PDF for the quarter just ended through the central sender and its recipient policy, at most once per quarter, never with an AI section. The schedule switch and recipient list are staged in `supabase/pending/quarterly_report_schedule.sql` (off by default, admin-only, audited without addresses); rehearsed with `bun run test:db:current src/lib/quarterly-report-schedule.db.test.ts` (pass). Until it is applied the schedule reads "awaiting database approval" and nothing is sent.
- Embeddable views on the existing `/embed` page (search parameters only, so the frame-ancestors exception is still exactly `/embed`): `view=quadrant&quadrant=ID`, `view=ring&ring=adopt` and `view=tech&item=ID` (a single technology card), public radar data only. The Integrations embed builder picks the view and copies an escaped iframe snippet (`embed-views.ts`).

## 2026-11-26 — Self-hosted web fonts

- All ten theme and home-builder fonts are served by the site from `public/fonts/` (latin and latin-ext subsets, variable weights where available, OFL licenses in `public/fonts/licenses/`); nothing is requested from Google Fonts. Generated from the `@fontsource` packages by `bun scripts/build-fonts.ts`.
- CSP narrowed to `style-src 'self' 'unsafe-inline'` and `font-src 'self'`. The font boot cache now stores family names (key `radar-theme-fonts-v2`) and accepts only known families.
- `home-layout-visual-font` counts the site's own `/fonts/files/*.woff2` responses, so its font phase no longer needs internet access.
- Removed `supabase/pending/review_date_sync.sql`: it is migration 0120, already applied to the hosted database (its trigger and functions exist there).

## 2026-11-26 — MAINTAIN revoke rehearsed on PostgreSQL 17 (nothing applied)

- `supabase/pending/revoke_maintain_grants.sql` rehearsed on a disposable PostgreSQL 17.12 cluster from `supabase/tests/schema.sql` (dumped from 17.11): 56 MAINTAIN grants to `anon`/`authenticated` before, 0 after; every other table privilege and every RLS policy unchanged (hash compared); a table created afterwards by `postgres` gets no MAINTAIN. New `revoke-maintain-grants.db.test.ts` (run: `bun run test:db src/lib/revoke-maintain-grants.db.test.ts` with PostgreSQL 17 on PATH).
- The file's comment counts 57 + 33 grants from a newer listing; the snapshot has 56. Defaults owned by `supabase_admin` still need the authorized operator (as in R01). Applying it to the hosted database still needs owner approval.

## 2026-11-26 — Readable small text in themes

- Text people read is at least 12px: the signature-theme panels and readouts (Mission status/target lock, Doppler legend and storm watch, Reactor gauge, Chronos time-rail, Strata discs, Warp velocity, Tobe title rows), the stage toggle, and the badges on signature theme cards (they were 8.5–11px).
- Left on purpose: decorative SVG number rings (Mission bezel, Doppler azimuth, Chronos numerals; aria-hidden) and the radar's quadrant/ring labels, which scale with the chart; on phones the same names are readable in the filter buttons and the Rings panel above and beside the radar.
- `small-text.test.ts` fails on any HTML text size or stylesheet font size below 12px outside those SVG cases.

## 2026-11-25 — Radar labels on phones; chart-1 in light design themes

- Checked live on a 375px phone: the radar is 330px wide, so names reached 10.4px, and two edge names spilled out of the chart (one off-screen). The text cap is now 2.6 (11px down to a ~300px radar), and the label layout keeps every name inside the chart: it flips to the other side or hides (number and tooltip remain).
- Light mode `--chart-1` was 1.6–2.7:1 in ten design themes (Quantum, Circuit, Holo, Orbit, City, Tobe, Chronos, Reactor, Fabric, Doppler); light-only overrides keep the hue at ≥3:1. Dark mode is unchanged.
- Tests: label bounds and 300/330px sizes in `label-layout.test.ts`; light chart-1 in `theme-contrast.test.ts`.
- Live recheck: names are 11.1px on the phone radar and none leave the screen, but "VMware vSphere" ran 4px past the chart edge (Alexandria is ~0.61em per glyph, the layout assumes ~0.51em). The edge check now allows 25% extra width, so such names flip or hide; overlap spacing on wider radars is unchanged.

## 2026-11-25 — Contrast round 2: red, warning, chart, fields; line endings

- Dark mode red is lighter in Neural, Tobe and Mosaic (red text was 3.5–4.3:1); the dark text on red buttons stays above 4.5:1.
- Light mode warning text keeps its hue with lightness capped at 0.47, so it reaches 4.5:1 in every theme (it was 4.0:1 in classic and 1.6–2:1 in the design themes).
- Dark `--chart-1` is lighter (≥3:1 on cards; it was ~2.5:1). Settings styles: field borders and the Royal light focus ring reach 3:1 (they were 1.5–1.9:1 and 2.3:1); Emerald fields are no longer translucent.
- The Hub font option no longer calls Alexandria "Arabic-friendly" (the UI is English-only). Sora stays always loaded on purpose: it is the brand font.
- Quadrant colours get no contrast warning: they are a 14% tint behind the radar and every label has a background halo.
- `theme-contrast.test.ts` checks all of the above after the cascade. `docs/CHANGELOG.md` is back to LF line endings (two earlier commits wrote CRLF).

## 2026-11-25 — Readable radar text on narrow screens

- Radar name labels and relation labels grow with the chart's on-screen scale so names stay ≥11px (e.g. a 375px phone); the label layout uses the same size, so names that no longer fit are hidden (number and tooltip remain). Wide radars are unchanged.
- Blip numbers grow only to what the blip circle holds (max 8.5 units). Owner decision: blips keep their current size, so numbers stay below 11px on phones (the list and tooltip carry the name).
- `radarTextScale` and the scaled layout are unit-tested in `label-layout.test.ts`.

## 2026-11-25 — Radar and status colour contrast

- Dark mode: blip numbers are dark on every ring colour (they were light on light rings, 1.5–2.5:1); now ≥4.5:1 in classic, the colour themes and the five design themes.
- Light mode: ring colours are darkened (lightness only, same hue) to ≥3:1 on the page in the design and signature themes (some were 1.3:1), and success fills to ≥4.5:1 under their text. Dark mode is unchanged.
- Documented exceptions in the test: Hub light rings reach ~2.9:1 so their numbers keep 4.5:1; Tobe dark keeps mid-tone rings under white numbers.
- `theme-contrast.test.ts` now resolves each theme through the cascade and checks rings, blip numbers and success fills.

## 2026-11-25 — Review hardening: CLI link, restrict-only grants, committee services (no DB change applied)

- `supabase/config.toml` is no longer tracked (it named the live project) and is now ignored; each machine keeps its own local Supabase CLI link.
- `drizzle-kit` pinned to the locked 0.31.11 instead of `0.x`; `noUnusedParameters` on (`Kpi` keeps an unused `search` prop as `_search`: its link always opens the review tab — a small existing bug, left unchanged).
- Unit runner and dependency scan resolve paths with `fileURLToPath`, so `bun run test:unit` works on Windows; `bun.lock` guard: only npm and the SheetJS tarball are allowed sources.
- Owner decision: service grants stay restrict-only (Help explains it); higher access comes from the role or the feature audience.
- An explicit "No access" on `committee.manage` now blocks manager, chair and secretary actions in `govMutate` and hides them in committee access (members keep voting, recusals and their own actions). New `requireService` server helper, shared with `featureGuard`.
- Staged, not applied: `supabase/pending/revoke_maintain_grants.sql` (MAINTAIN off browser roles) and `supabase/pending/perm_committee_services.sql` (committee services in RLS and direct RPCs, with `perm-committee-services.db.test.ts`; not run here: no local PostgreSQL).
- DB runners on Windows: the throwaway cluster starts without inherited pipes, without quoted `listen_addresses`, in UTF-8, and the disposable-database marker also accepts a `radar-db-*` socket folder in the system temp folder (`scripts/disposable-db.ts`, unit-tested). On Windows, `roles` and the committee rehearsal pass; many older DB tests still compare `psql` output without `
` or pass long SQL with `psql -c`, so the full `test:db:current` suite is Linux-only for now.
- Inventory: `manage.users`, `manage.settings`, `manage.appearance` and `requests.review` are admin-only, so a "No access" grant cannot apply. View-only services hide pages only (open item).

## 2026-11-25 — Types batch 1 (no behaviour change)

- Integrations server functions use the shared `assertActiveAdmin` guard instead of a local copy typed `any` (same audited denial).
- `sendMonthlySuggestEmail` takes a `SupabaseClient` instead of `any`; the remaining `any` matches are comments or the generated route tree.
- Five `as unknown as SupabaseClient` casts replaced by typed assignments (`team-webhooks.functions.ts`, `relation-data.ts`).
- Left on purpose: the remaining `as unknown as` casts turn database JSON into app types; removing them needs regenerated Supabase types or zod checks at each RPC boundary (behaviour change, separate decision).

## 2026-11-24 (later) — R03 installed, drift check, Hold reminders

- Migration 0146 (R03, owner-approved): admin account actions need a third admin's approval; external execution stays off. The R03 browser test now starts its own local server (the old shared preview on port 8080 is gone); all R03 suites run in `test:db:current`.
- Migration 0145 + Settings › System status: "Code and database match" compares this build's switch catalog and migration count with the live database.
- Trends: changes into and out of Hold are listed first. Dashboard: "On Hold, still in use" lists Hold technologies that teams still use (not already retiring).
- Lint: no warnings left. Component files now export only components (helpers moved to `gov/ui-helpers.ts`, `gov/decision-payload.ts`, `hooks/usePermGroups.ts`, `radar/styles/labels.tsx`, `tobe-geometry.ts`, `tobe-parts.tsx`).

## 2026-11-24 — Alerts, trend changes, feature switches

- Migration 0142: open requests that predate 0140 got the same frozen due dates as new stage changes (one request in V2). The stage start matches the client's `stageEnteredAt`; a test compares both.
- Migration 0143: admins get an in-app alert once a day when a scheduled job fails, and once a week when the weekly AI trends report is switched on but late (checked on every job run, the Monitoring jobs tab and the Trends page). The previous trends report is kept, and the Trends page lists suggested-ring changes since it (no AI cost).
- Migration 0144: five new switches in Settings › Features, all on: Reviewer cover while away, Scheduled job alerts, Trends: changes since the last report, Latest move on technology pages, Stale technology reminders. Switching one off stops only that service (database gates for cover and alerts); stored data is kept. The catalog now matches the database for Monthly report email and Scheduled weekly backup (both off by default). Blocked rows on the Features page no longer fade below the contrast minimum.
- Ring moves: "Start from the rationale" fills the reason with the rationale's first sentence, in the move dialog and the editor.
- Public API and export include `license` (already in the public projection). `nextReviewDate` stays internal: the public projection does not carry it.
- Dependency map: on phones it is drawn at phone width, so labels stay readable (they were 4.6 px); link counts use the label size.
- Tests: the History/Trends and move/monitoring browser checks follow today's pages; `test:db:current` now includes the feature-switch isolation suite and can run the staged R03/R04 acceptance files. Pre-push skips the browser UI gate when a push changes no UI files.

## 2026-11-23 — Movement history fixes and features

- Migration 0140 (frozen request due dates) applied to V2 with the owner's approval.
- Migration 0141 (applied to V2 with the owner's approval; 142 migration rows): a move keeps the newest 50 history entries instead of failing at the limit (`history_keep_latest`), client-sent history is no longer validated (the server never used it), and new entries are dated with the Riyadh day instead of the UTC day. The editor, ring-move dialog, bulk move and History page use the Riyadh day too.
- Month-only history dates (`YYYY-MM`, from the first import) now count as the first of the month in the technology journey, History years and snapshots (`lib/history-date.ts`); before, the journey and the year list skipped them.
- Public API contract: `lib/public-fields.ts` classifies every technology field as public or internal; a new field is a type error until classified, and a test keeps the API export list equal to the public set.
- Technology page: signed-in readers see the reason for the last move under "Why it is in …".
- Team dashboard: "Waiting for a decision" lists Trial/Assess technologies with no move for 12 months.
- History: "Movement history (CSV)" downloads every recorded move (date, technology, section, from, to, reason; formula-safe). Comparing two periods already existed (History › Compare).
- `bun run graph` rebuilds the local code graph (graphify, code only, no AI cost) into `graphify-out/`, which is git-ignored. The two low-cohesion groups were reviewed and left as they are: their low score comes from shared UI parts (Button, useI18n, SettingsCard), not tangled logic.

## 2026-11-23 — Ten follow-up improvements

- Frozen request due dates (migration 0140, applied to V2 on 2026-11-23): when a request enters Submitted, In review or Committee, the database stores that stage's working-day due date (`sla_stage`, `sla_entered_at`, `sla_due_at`, `sla_decision_due_at`, `add_working_days()`), so later target or holiday edits do not move it. The client uses the stored dates while the stage still matches and computes them otherwise.
- Public holidays: a warning on the card and on the team dashboard when the calendar runs out within 180 days; CSV download and import (date,name; header optional; invalid lines listed before importing; formula-safe export).
- Request page: the stage target says which holidays it includes ("Includes 3 holidays for Eid al-Fitr").
- Monitoring › Scheduled jobs (admins): every job with its schedule, last recorded run and result, and a warning while `CRON_SECRET` is missing. Authenticated job calls are recorded in the audit log as `job.run`.
- Trends: admins see the last run's tokens and an estimated list-price cost; fixed a doubled "Retry" label.
- Page layouts: Preview links open the technology page or GovCom with `?layout=` in a new tab, with a banner and "Close preview"; nothing is saved.
- Fonts: the last theme's font stylesheet is cached in the browser and requested from the page head on the next visit, before the app loads.
- Rehearsals reviewed: staged-change rehearsals kept; the unpriced-spend case of `ai-trends` retired with AI pricing. Dead-code scan: no unreferenced modules; the remaining Lovable mentions are regression tests that keep it out.

## 2026-11-23 — Public holidays, weekly AI trends, old DB suite on PostgreSQL 16

- Public holidays (migration 0139, applied to V2 on 2026-11-23 with the owner's approval; 140 migration rows): working days are Sunday–Thursday minus listed official holidays. Admins keep the calendar in Settings › Requests › Public holidays (add, rename, remove with confirmation; audited). Seeded with the Saudi official holidays for 2026 and 2027 (Founding Day, four days each Eid, National Day); Eid dates follow the official announcement and can be adjusted. Request response-time targets, the "Due soon" chip and the monthly first-working-day notices (evaluation reminder, feedback summary) skip them.
- Weekly AI trends switched on after the owner's cost review (about $0.10 or less per weekly run on gpt-6.2-sol). The Monday 05:17 UTC run is a Vercel Cron, added to a deployment only when `CRON_SECRET` exists in Vercel; the owner adds the secret.
- The older DB suite (`test:db`) now runs on PostgreSQL 16: the PostgreSQL 17 snapshot loads after dropping its two 17-only lines (`transaction_timeout`, MAINTAIN privilege). Files that target today's schema run only in `test:db:current`. Browser rehearsals updated for today's interface (collapsed Appearance cards, Screen switch buttons, assistant settings, Branding & About, theme cards).

## 2026-11-23 — Selectable page layouts (technology page, quick panel, GovCom)

- Settings › Appearance › Page layouts: technology page Classic, Mission Brief, Decision Dossier or Signal Board; GovCom Classic, Mission Control or Board Room. Technology details panel gains the matching Mission Brief, Decision Dossier and Signal Board quick panels.
- Every layout arranges the same pieces built once by the route (actions, facts with "Missing" shortcuts for editors, Adopt clearance, health, sections, discussion) and the same GovCom overview model, so content, actions and permissions are identical in every layout.
- New shared pieces: ring gauge, vital signs (security, licence, review countdown, risk), use/avoid/instead block, record readiness (owner, security approved, guidance, documentation — from the record only), owner line.
- Migration 0138 applied to V2 on 2026-11-23 with the owner's approval (139 migration rows): the public settings projection allows `techPageLayout`, `govcomLayout` and the three new details styles (fixed value lists only), so visitors see the chosen layouts too.
- The UI quality gate also checks all five alternative layouts in desktop and phone.

## 2026-11-23 — Twelve improvements round

- Permanent UI quality gate before every push (axe, sideways scroll, one h1, page errors, names, 24px targets) on 16 pages × light/dark/phone. `axe-core` added as a dev dependency.
- Team dashboard split: `/dashboard` is an overview (Your week, key figures, proposals, overdue reviews, technologies without an owner); the filters, saved views, bulk edit and table moved to `/dashboard/technologies` (Technology workbench), which accepts `?overdue=1` and `?unassigned=1` and downloads the filtered rows as CSV.
- Your week (in-app stand-in for the email digest): reviews you own due within 14 days, requests waiting for your review, your requests needing information, radar changes in the last 7 days. Every read uses the signed-in client, so RLS decides what each person sees.
- Quick finder (Ctrl K): Actions (request a technology, ask Archy with the typed text, compare) and Settings sections, filtered by the same visibility rules as the settings sidebar.
- Archy on phones shrinks and fades while the page scrolls, and returns 0.7 s after scrolling stops.
- Fonts: a chosen font theme now outranks the design theme's display font (Hub headings use Alexandria instead of an extra Space Grotesk download); other pages load only the active theme's families instead of eight; Appearance loads all of them for its previews.
- Charts: Mission light chart colours 1, 2, 3, 6 and 8 and default chart colours 4 and 5 darkened to reach 3:1 on cards; raw amber classes replaced by the warning token.
- Compare adds Licence and Next review rows (signed-in role holders only); History adds a Quarter view.
- Report pages load the Word/Excel export library (132 KB gz) only when an export is pressed.
- Production check: no runtime errors in 7 days apart from two on 20 November from older deployments.

## 2026-11-23 — Measured UX audit round (UX/UI Audit probes, VectorLab checklists)

- Probes run on 24 pages × 3 views (desktop light, dark, phone): contrast, target sizes, accessible names, focus ring, Hick/Fitts, type scale, Gestalt, English copy. Baseline: 0 contrast failures, focus ring 4.93:1 at 2px everywhere.
- Hand cursor on every enabled button, role=button, summary, select and checkbox label (Tailwind 4 had reset buttons to the arrow).
- Checkboxes and radios are 16px with a 24px label target; switches are 24×44 (were 20×36); the Ctrl K shortcut button is 24px tall.
- No interface text below 12px outside the radar canvas (22 files moved from 10–11px to 12px). Monitoring values use body size.
- Accessible names: technology-list links name the technology ("Open the Argo CD page") instead of 24 identical "Technology page"; System status links name their target; review-note fields and the core-service lock icon are labelled.
- Governance headings in sentence case ("Governance center", "Operational health", "Admin change review").

## 2026-11-23 — Colours, dashboard and settings round

- Colour contrast measured for every theme (WCAG and APCA). Field borders (`--input`) now reach 3:1 in every theme and mode; Adopt, Trial and Assess ring colours and the warning colour reach 3:1 on light cards; Hub focus ring darkened. Mission Control's selected/hover state is green instead of amber, so selection no longer looks like a warning. Mission no longer sets table cells in a monospace font (numbers and tabs keep it).
- Team dashboard: heading first, then a compact request pipeline (one count per stage, names only where there is work, "Waiting for my review" and "Overdue" only when not empty). The duplicate "Proposals" tab is gone, so only one workspace tab is highlighted. "Review overdue" filters the table, "Open governance requests" opens the requests center. Ring and security show as pills; overdue review dates carry an icon and "Overdue"; owner job titles sit on their own line.
- One date style app-wide (`formatDate`, `formatDateTime`: 2026-11-23 01:03) replaces the mixed locale formats.
- Security audit and admin change review show account emails to admins instead of raw user ids (the lookup is admin-only). Role changes read "Role changed / granted / removed"; entries that changed nothing are marked "No effective change".
- Monitoring: a service with no data shows one line instead of a block of dashes.
- Delete buttons in the technology and people lists are quiet icons that turn red on hover or focus (confirmation unchanged).
- Archy's button is 88px on desktop so it no longer covers the edge of tables; Appearance sections fold, with Themes open and the category chips opening the section they jump to.

## 2026-11-23 — Interface review and polish (all internal pages, both technology views)

- Reviewed 45 pages and the quick panel on desktop (light and dark) and phone; after the fixes: 0 axe violations, no horizontal scroll, no console errors, one h1 per page across 135 views.
- Request page uses the request name as its h1. AI Suggest and the home-page builder use `ChoiceTabs` (pressed buttons) instead of tabs without panels. Overdue note on Requests readable in dark mode. Change log table scrolls by keyboard.
- Security "Events over time" draws every day in the range (`fillDays`) with date and maximum labels instead of one stretched bar.
- Workspace pages share one width (max-w-7xl): requests, decisions, cybersecurity work list (two columns on wide screens), governance, monitoring, dependency monitoring.
- Technology page: Follow, Request change, Ask Archy, Manage and one Share menu (copy link, QR code, print); two-column action grid on phones. Journey shows field names in words ("Updated strategy objective"). "Teams using it" and "Technologies that rely on it" (linked) replace two "Used by" headings.
- Technologies board: clear empty state with Clear filters; ring columns say "None in this ring."; card names and sections wrap instead of being cut off. Badge chip matches the other chips.
- Trends: with one month of history, a labelled split bar and a note instead of scattered points. Dashboard search no longer mentions Arabic. Checkboxes and radios are 24px on touch screens; the Settings breadcrumb link is taller.

## 2026-11-22 (evening, owner-approved) — Main site cutover settings

- Migration 0137 applied to V2 (Adopt request notice to Cybersecurity approvers).
- `SITE_URL` / `VITE_SITE_URL` set to https://radar.e20e.tools; Supabase Auth site URL set to it and `https://radar.e20e.tools/**` added to redirect URLs (the vercel.app address stays allowed).
- radar.e20e.tools serves V2 from Vercel (DNS CNAME verified).

## 2026-11-22 (night) — Archy: choose Ask, Search or Change

- A clear three-way switch at the bottom of the Archy chat: Ask about the radar, Search official docs, Change a technology; Archy remembers the last choice.
- Search official docs: Archy reads the technology's official documentation page (its saved Documentation link) and answers from that page only, showing the passages it used and the source link. Safe fetch: https, public addresses only, same-site redirects, 10 s and 600 KB limits.

## 2026-11-22 (night) — Update technologies from the Archy chat

- Ask Archy to change a technology ("set Kafka's license to Opensource", "add tag streaming to Kafka", "next review for Jenkins on 2027-03-01"): it prepares the change and shows each field as current → new.
- More fields: champion, teams, license, security status, review date, documentation and decision-record links, tags (besides the guidance texts, moves, additions and removals).
- Follows each person's rights for that technology: section editors, the technology's owner (information fields only) and Cybersecurity (security status only). Fields the person cannot change are marked; the rest are applied, and what can be requested becomes a pre-filled request.
- Values are checked first with the database's own rules (license choice, review date limit, https links, lengths). Arabic verbs "حدّث/اضبط" also start a change.

## 2026-11-22 (late night) — AI help for everyday work

- Security brief for Cybersecurity approvers, in the Adopt clearance and the yearly re-check: data, integrations, access, what to ask and what to verify; "Use as starting note" fills the note box only.
- Reviews page dialog: "Prepare my review" for the technology's owner (or editors), and "Draft an exit plan" for Hold technologies that fills the plan fields before Save.
- Request page (admins, open requests): triage with priority, who should review, whether it needs the committee, overlaps and missing information.
- Committee meeting page: "Briefing pack" with one brief per agenda item and earlier decisions as precedents.
- Settings → AI tools: "Clean up weak texts" (placeholder or unclear descriptions and relationship notes, applied one by one; suggestions that do not match the stored text are dropped), and the executive briefing now covers this or last quarter, with Excel and print.
- All on demand, behind the existing AI switches and daily limits; nothing is saved without a person. Tests: every new entry point is registered, guarded, budgeted, and refuses people without the right role before any AI call.

## 2026-11-22 (night) — No Lovable dependency; test accounts recreated

- Packages now install from the public npm registry (the lockfile pointed at Lovable's package cache).
- Removed Lovable-only code: editor preview framing, the preview sign-in broker, Lovable error hooks, the Lovable AI gateway host, and the old `LOVABLE_*` environment names (`CRON_SECRET`, `DATABASE_URL` only).
- V2 accounts now mirror the live site: 17 test accounts (2 admin, 2 editor, 13 viewer) with their names and roles. Passwords could not be copied, so the 15 new accounts have none until an admin sets one in Users & roles.
- Copied: quadrant groups and editor grants for power@ and cs@, the Cybersecurity grant, notification preferences and follows. Technology owners already matched. CS stays in Cybersecurity approvers. Live logs, analytics and error alerts were not copied (they describe the old site).

## 2026-11-22 (evening) — Adopt request notice, restore drill, unused packages, cutover plan

- Migration 0137 (file added; apply to V2 awaits the owner's approval): a request for Adopt sends each Cybersecurity approver one in-app notice; not the requester; once per request.
- Restore drill as a permanent test (`backup-restore-drill`): backup, damage, restore → exact match including a technology back in Adopt; a failed restore changes nothing.
- V2 had no backups; one was taken on 22 Nov 2026 (24 technologies, sections, settings).
- Removed unused packages: jspdf, jspdf-autotable, drizzle-orm, @radix-ui/react-checkbox, @tanstack/router-plugin (xlsx still installs from its official address).
- Cutover plan from the live site to V2 written as a doc (decisions, CS acceptance test, cutover steps, rollback).

## 2026-11-22 (later) — Dark-mode, zoom, keyboard and print checks; lighter first load

- Checked on an isolated build with sample data: axe (WCAG 2.1 AA) finds no violations on 15 pages in dark (the site default) and light mode; all 24 radar controls (rings, sections, blips) are reachable by keyboard and named; no sideways scrolling at 200% zoom.
- Fixed: Settings home overflowed at 200% zoom (section completeness table); print of a technology page showed AI buttons, "Missing ✎ Edit" links, the assessment button and the discussion box (now "Not recorded" and hidden controls).
- Technology page: "Details" no longer shows as the current section while reading the top of the page.
- An unknown stored change status (for example from an import) displays as "No change" instead of a raw label key (`effectiveStatus`).
- Archy (launcher and chat) now loads after the page instead of in the download every page shares; an "Ask Archy" click made before it loads is kept and opens the chat.

## 2026-11-22 — Design and accessibility review fixes

- Review: 11 pages, light/dark/mobile screenshots, axe (WCAG 2.1 AA) and keyboard checks on an isolated build with sample data. After the fixes axe reports no violations on those pages.
- Ring colour tokens: `--ring-*-text` (readable ring-coloured text in light mode) and `.tone-chip` for colours from settings; ring chips, AI suggested-ring chip, risk "low" badge and journey markers now meet 4.5:1.
- Request page "Impact at a glance" uses a valid description list (screen readers).
- Archy is smaller (120 px, 60 px on phones) and pages keep room at the bottom so it never hides the last content; the chat panel moved with it.
- Technologies on phones: search takes its own line. Reports inside Settings: no duplicate heading; tabs stay on one scrollable row.
- Technology page: side column with the locator radar (labels hidden at that size, caption names ring and section) and the existing "At a glance" facts box moved up from below (one box, editable when a field is missing); health and cybersecurity cards sit under the actions; the sections below use the full width. (A first version briefly showed a second, duplicate facts box; removed the same day.)
- Radar section names wrap onto two lines instead of being cut ("Languages & Frameworks").
- Robustness: technologies missing `history` (as well as `tags`) get safe defaults, so lists and reports cannot crash on an old or imported row.

## 2026-11-21 (later) — Cyber work list, yearly re-check, test database, reports

- Yearly security re-check for Adopt (migration 0136): the technology page shows when it was last checked; Cybersecurity approvers record "Still approved" or "Raise a concern" (a concern notifies admins in-app). Due after a year, or when never checked.
- Cybersecurity work list (/cyber-review, Requests menu for editors and admins): requests to Adopt and whether they are cleared, clearances ending within 14 days, Adopt technologies due their re-check, Adopt/Trial with no security status.
- Fix: non-admin editors (including Cybersecurity approvers) could not open a request page ("Request not found"); they now see every request, as the database already allowed. The approve dialog says at once why it is blocked when clearance is missing.
- Reports: Decision time tab (median days submit → decision → published, by type and month, longest waiting); exit plans export to Excel or print/PDF; settings home shows completeness by section.
- Before/after table on the request page for admins ("What changes when published").
- Drafts: a request started from a technology page restores its own unsent draft; the AI move-reason dialog keeps its text in the tab until sent.
- Performance: the committee screen no longer loads on every page (−24 KB gzip per page).
- Tests: new current-schema DB suite (19 files, own snapshot with every migration), browser flow for move → clearance → Adopt (13 checks), local pre-push checks (`bun run hooks:install`). CI gains the `current` and `adopt-browser` suites.

## 2026-11-21 — Exit plans, escalation, cleanup, CI checks

- Report → Exit plans: every Hold technology shows its replacement, target date, the teams still using it, progress and a status (overdue, no plan, not started, on track, done). Built from stewardship and team usage; no new data.
- Overdue requests (migration 0135): a request past its stage deadline sends one in-app reminder per request and deadline to its assigned reviewers (or their backup while away), otherwise to admins. Runs when an admin opens Requests; a job route exists but is not scheduled.
- Settings → System status → Clean up old data: check first (deletes nothing), then remove records past their retention period after a warning. Technologies, requests, decisions and the newest 20 snapshots are never touched; each run is recorded. A job route exists but is not scheduled.
- CI: bundle-size budget after the build (all JS ≤ 1450 KB gzip, largest chunk ≤ 175 KB, CSS ≤ 50 KB); flow test for move request → cyber clearance → publish to Adopt (12 steps, real database functions); test for escalation and cleanup permissions.

## 2026-11-20 — Technology details redesign

- Quick panel and the Mission layout now follow the site theme (the forced dark panel is gone).
- Quick panel reads in order: what it is, the ring verdict panel, should I use it, at a glance, last change, actions.
- Full technology page: simpler hero (name, what it is, verdict panel, actions), "At a glance" sidebar for owner/licence/security/review/links/tags, "Why it is in <ring>" section, sentence-case labels.
- "Cybersecurity approvers" group (migration 0134): members count as Cybersecurity approvers (clear for Adopt, set Cybersecurity Approval); cannot be deleted; admins manage members in Permissions → Groups. Dropped two empty, unused tables: email_server_settings (deprecated) and team_webhooks (owner approved).
- Unused code removed (found with knip + TypeScript, each checked for any other reference): old Timeline and OverviewClamp components, the retired reviewTechnologyRequest and saveCriteria server functions (also dropped from the feature list), the retired advice-model file, an unused checkbox component and 9 unused constants/helpers. Unused libraries (jspdf, jspdf-autotable, drizzle-orm, @radix-ui/react-checkbox, @tanstack/router-plugin) are not imported anywhere but stay in package.json: rewriting the lockfile needs cdn.sheetjs.com, unreachable from this workspace.
- Security and logic review (migration 0133): all 192 database functions signed-in users can call check permissions; no committed secrets; 0 known vulnerabilities in 615 packages. Fixed: fixed search_path on 3 functions; trigger functions no longer callable through the API; 16 access rules evaluate the user once per query; 11 committee foreign-key indexes; move-request reasons also enforced in the database; replaced clearances shown as "replaced"; the monthly report gives the month back when sending fails; the clearance shows only the approver's name part. Owner action: turn on leaked-password protection in Supabase Auth.
- Follow whole sections or rings (Notifications page): any change to a public technology in them notifies you in-app; following single technologies works as before (migration 0132).
- Mentions: "@name" in a request conversation notifies the person if they can already open the request (admins, requester, assigned reviewers); in a technology discussion, any signed-in staff member. In-app only.
- Settings → Requests → "While you are away": a backup administrator receives requests assigned to you for chosen dates (max 120 days); open assignments move when the cover starts; logged in the change log.
- Monthly summary email to administrators: job /api/public/jobs/monthly-report and switch "Monthly report email", OFF and not scheduled; sends at most once per month and only when the email provider is set up.
- Risk score per technology (Hold, security, overdue review, no owner, dependents, licence — each reason listed) and "information complete" percentage with the missing fields; shown on the technology page (completeness and "Complete it" for editors) and in Settings home (highest risk, least complete, radar average).
- Installable on phones: web app manifest and icons (no service worker, no offline cache).
- Keyboard shortcuts: ? (list), / (search), n (new request), g then r/t/q/n/s to go to the radar, technologies, requests, notifications, settings; ignored while typing.
- Technology page → Journey tab: every stage from entering the radar to today (ring, dates, time spent) and what happened in each — move notes, requests and their outcomes, committee decisions, cybersecurity clearances and reviews — limited to what the viewer may see. Replaces the plain timeline in Governance.
- AI Suggest ring moves: each recommendation shows "Details for reviewers" — evidence, risks if accepted, what changes and AI confidence (written by the monthly review from prompt monthly-v3; review calls now plan 140 output tokens per item) — plus "Explain in detail" (on-demand AI: why now, evidence, risks, impact, confidence, what to check). Approving a move uses the same three required reason parts, pre-filled from those details.
- Move requests explain themselves in three required parts — why now, evidence, what changes (20+ characters each), checked on screen and on the server; "Help me write this" drafts them with AI from the technology's facts and the person's notes (placeholders in [brackets], never invented facts). Templates follow the same structure.
- Cybersecurity clearance before Adopt (owner decision; migration 0131): any change that puts a technology into Adopt — ring move, new technology in Adopt, approved request, committee decision, Archy proposal — needs a single-use clearance (90 days) from a person with the Cybersecurity approver grant, who is not the person making the change. Admins cannot give it. Enforced by a database trigger; existing Adopt technologies, exact restores and import re-inserts are unaffected. Panel on the technology page and on Adopt requests; approve is blocked until cleared; clear message wherever the rule stops a change.
- Settings → System → System status: running version, email provider, committee notices and request emails (held/released), every scheduled job and whether its switch is on, errors in the last 24 hours, latest backup snapshot, and features switched off.
- Automated accessibility guard in the unit tests (runs in CI): text/background contrast for every theme token pair (156 pairs, WCAG AA), light-mode red text, and the skip link.
- Archy reacts: hops when a request is approved, waves when one is sent, studies on report and analysis pages, exercises on the team dashboard (never under reduced motion).
- "Ask Archy" menu on technology and request pages with questions about that page; opens the chat prefilled, nothing is sent until you press Send.
- Archy answers questions about radar sections ("What's in Infrastructure?" was refused as off-topic): section names and common technical area words now count as radar topics; unrelated requests are still refused.
- Change log: plain-language action names, committee/table ids replaced by what they are, and "before → after" for every changed field of technologies and settings (migration 0130).
- Request detail: "Impact at a glance" (linked technologies, teams using it, link to the technology).
- Settings home: "Ownership and reviews" (review overdue, no owner) opening the review calendar on that filter.
- Committee minutes: "Insert vote results" adds each agenda item's tally and result.
- Scheduled weekly radar backup (keeps the newest 8): job /api/public/jobs/radar-backup and switch "Scheduled weekly backup", OFF and not scheduled until the owner approves.
- A page left open across a deploy that asks for code files from the old version now shows the new-version notice (never reloads by itself, per the operations rule).
- Accessibility pass (WCAG 2.2 AA): skip-to-content link; home page heading; red text and red badges darkened in light mode (were ~3.3:1); chart legend labels use body text colour (were as low as 1.5:1); visible keyboard focus on dependency-map nodes. Checked light and dark on 17 pages: no unlabeled controls or fields.
- Committee calendar (meetings, open item deadlines, action due dates) on GovCom → Meetings; request templates (replace a tool, promote after trial, retire, correct guidance); Settings → System → Change log (activity log with people/workflow/system filters and search).
- Features: two new switches (migration 0129) — "What's new strip" (`radar_updates`) and "Archy — change the radar" (`ai_radar_changes`, `proposeRadarChange` moved there). Each switch now lists everything it would also stop (`affectedBy`, transitive); `feature-isolation.test.ts` proves switching any feature off changes only features that require it, and core services never switch off.
- Archy moves: new model `public/media/archy-v2.glb` (original rig + Think, Study, Exercise, Sport clips from `scripts/archy-moves.mjs`). Think plays while the assistant prepares an answer; Study/Exercise/Sport play in turn after quiet spells (never under reduced motion or with the panel open).
- Email center (Settings → Workflow → Email): every email topic with who/when, preview, "send test to me" (own address only) and switches for the four notification-copy topics (all off). Migration 0128: `email_topics`, `notification_email_claim/done` (service role), admin "new request to review" notice; job `/api/public/jobs/notification-email` (not scheduled). Executive briefing can be emailed to yourself. Nothing is delivered until RESEND_API_KEY + COMMITTEE_FROM_EMAIL are set and the job is scheduled.
- Experience batch: page skeleton instead of a blank wait; sans headings in Mission/ToBe/Doppler; Archy 3D loads after first interaction (still on phones); Reports → Ready reports (summary, reviews, data quality, changes, requests, decisions); People page reorganised (role selector, More menu); Integrations show switched-off services and Git sync sits under API & Git sync; sitemap.xml 500 fixed; Technologies table view with compare and filtered Excel export; notification filters; public /help Q&A.
- Owner tasks done (2026-11-21): 0126 V1 committee removal run and recorded (128 migrations), SETUP_TOKEN removed from Vercel and redeployed, Supabase Auth Site URL set.
- AI tools: check a request before sending (missing info, tips, similar technologies) and suggest missing items when returning one; reviewer brief fills "Approve with changes"; editors draft empty guidance and review notes on the technology page; Settings → AI tools (consistency check, executive briefing); committee impact analysis; "Ask AI" in the quick finder (Ctrl K); "What's new for me" on Notifications; AI column mapping in Excel import.
- Archy "Change the radar" mode: Archy prepares one add/move/edit/remove; editors confirm and it is saved under their own permissions, others send it as a pre-filled request.
- "What's new" strip under the header: recent additions/moves, committee decisions and reviews due within 14 days; dismissible until something new appears; no external sources.
- Settings: 9 groups → 6, shorter section names (no truncation), one quick-access strip, attention overview before the group cards, section rows with icons; Requests settings now only hold rules and link to the Requests page.
- Requests: admin Overview (totals, awaiting, returned, approved, rejected, median time to decide, by type, per month, needs-attention list). New decisions: approve with changes (ring/section/name/description, from→to kept) and return to requester with a missing-information checklist (migration 0127 `request_decide`, applied on V2).
- Assistant panel redesign: Archy header with status and allowance, settings drawer (storage + usage policy), avatar-led answers, source chips, typing dots, single rounded composer. Archy 3D colours now follow the site primary colour (runtime material tint) with a soft halo.
- Buttons: softer corners site-wide (`--radius-button`, at least 0.625rem) even when a design theme uses sharp corners.
- Appearance: admins can remove design themes from the gallery (confirm first) and restore them from "Removed themes". Classic and the active theme cannot be removed; nothing changes until Save.

## 2026-11-20 — V2.1: top menu redesign (owner request)

- Header spans the full width: logo and title at the far left, then a divider and the menu; search and the icon buttons sit at the far right. Menu links carry icons; the open page is a filled pill.
- Fix: inner pages showed the Classic look after moving away from the home page. The pre-paint theme script re-ran on every client navigation and reset the saved site theme; it now runs once per page load, so every page keeps the home page's colours.
- Requests is a direct link (with its count) instead of a one-item submenu: any menu group holding a single page now renders as a link, at render time (stored menus unchanged).
- New **GovCom** button (title "Governance committee") for every signed-in account with the committee feature: members, managers and admins open the committee workspace, everyone else the public decision log. The committee entry no longer repeats under Analyze.

## 2026-11-20 — V2.1: governance committee rebuilt (owner request)

- `/manage/committee` rebuilt from scratch (spec `spec/SPEC-committee-v2.md`) as eight screens: Overview (journey, what needs attention, next meeting), Pipeline (kanban with requirements and deadlines), Meetings (plan → prepare → session → minutes → closed), Decisions (decision records, apply to radar, impact reviews, exceptions), Execution (actions, owners, % done), Targets (quarterly, measured from the record), Team (roles, terms, activity, rules) and Reports (printable).
- New: voting by circulation, decision records (context, options, decision, consequences), approvals with conditions and an end date, exceptions with expiry, impact review after a decision, fast track for low-risk items, the public decision log at `/decisions`, impact on dependent technologies before a move to Hold (also on the dependency map focus view), and AI drafts for item briefings and minutes through the shared AI gate.
- Database: new `gov_*` engine (migration `0124_governance_v2`, hardening `0125_gov_hardening`); every write is an audited definer function; quorum, majority and recusal stay in SQL. Requests hand off with `gov_item_from_request` and get the committee outcome back as before. The old `committee_*` tables and functions are removed by `0126_remove_committee_v1`, run by the owner. Notices and email stay held.
- Design pass (design guide): one soft-pill status palette on the app's semantic tokens with AA-checked text in light and dark mode; due, risk, stage, attendance, vote, action, target, impact and exception states as labelled pills; destructive actions (withdraw, delete meeting, revoke exception, cancel action, delete target) confirm first; failed reads show an error with retry.

## 2026-11-20 — V2.1: dependencies map

- Dependencies page redesigned (owner choice B + C): technology cards grouped by quadrant with typed, coloured links that light up on hover; selecting a card opens a focus view (uses / used by / related). List view kept.
- Editors link technologies by dragging from a card's dot to another card, or with "Add relationship" (searchable fields, grouped type buttons, sentence preview, loop and conflict warnings). The reason is now optional; every change is still logged.
- Four new relation types: built on, part of, alternative to, conflicts with (migration `0123_relation_types`). Labels, colours and dashes come from one `RELATION_INFO` table used by the map, the radar and technology details.

## 2026-11-20 — V2.1: simple AI settings (owner request)

- Settings > AI is one page with two cards: the provider/model/key, and the daily request limit for regular users with a token-only usage log. Admins and site services (AI Suggest, monthly review, AI Trends) are never limited.
- Removed prices, spend caps, cost holds, organisation quotas, the failure breaker, warning thresholds, cost analytics/exports and the configurable reply length (now fixed at 8000 tokens, which also fixes AI Suggest truncation on reasoning models). Migration `0122_ai_simplify`; usage rows keep token counts, cost columns dropped.
- Automatic abuse protection stays (2 running answers, 6 per minute, temporary AI-only suspensions) without a settings screen.

## 2026-11-20 — V2 (standalone): build, database baseline, assistant facts

- Build no longer depends on Lovable: explicit Vite/TanStack Start/Nitro config, Node and Vercel outputs; `.env` untracked; every variable documented in `.env.example`.
- `supabase/v2/schema.sql` rebuilt from the live catalog (122 tables, 370 functions, 116 policies) plus `bun run setup:db` / `setup:admin` for a new, empty project (refuses the live project). Data copy is content and settings only.
- Assistant answers owner/champion, team, status, last change and approval reason, last update, next/last review (overdue computed), licence, security, when to use, alternative, history and assessment score — read with the caller's own client. New governance starters and "Ask Archy" on every technology panel. Scope guard accepts governance words and champion names.
- AI Suggest "Run now" only reports success when a draft was saved; failed or cut-off runs now show the reason (e.g. raise Max answer tokens) instead of "New suggestions generated".

## 2026-11-18 — Batch B4: demo-import check, new-version notice, typed RPC, final regression

- Demo-import browser check now opens the Demo data panel in Manage > Import (real panel verified read-only in the preview: load, preview, cancel).
- New-version notice: build ID at `/version.json` (opaque, no-store); tabs re-check on focus, at most every 10 minutes while visible, and after failed server calls; dismissible English banner with Reload, never auto-reloads; skipped offline, 5 s request timeout; no CSP change. Unit + browser tests (guest and admin).
- Typed RPC finished: `scripts/rpc-inventory.ts` (TypeScript checker) reports 0 unsafe calls; 3 documented loose calls for functions absent from generated types (legacy `ai_begin`/`ai_begin_scheduled`, staged `member_activity_stats`, staged `request_workspace_*`).
- Regression scripts aligned with English-only (batch-f Teams card) and the reviewed guest relationship-links function added to the e2e anon allowlist. OPEN-ITEMS: Arabic stored-text item closed; publish decision added. No publishing, flags, email or schema changes.

## 2026-11-18 — Batch B3: Arabic removed from data, minutes, notices, AI and exports

- Editors no longer show Arabic inputs; saves pass stored `*Ar`/`*_ar` values through unchanged (criteria, minutes `body_ar`, sheet updates). Live read-only check: no visible record had empty English with Arabic text, so all Arabic display fallbacks were removed.
- Minutes, print page and pre-read pack email are English only. Notifications show `title_en`; account, weekly and recovery notices pass the English text where a DB function still requires an Arabic argument. Teams cards are English only.
- AI prompts, assistant context/retrieval/starters, insights, placement suggestions and monthly review are English only; Arabic typed input is not blocked. Unused Arabic switches removed from AI message helpers.
- Sheet import ignores Arabic columns/headers (old files still import); full/compare exports and public API v1/radar export omit Arabic fields (noted in API docs). Help booklet has no Arabic text but mentions an "Arabic edition" (report only).
- Non-test `src` files with Arabic script: 0. No schema changes, Arabic data deletion, publishing, flags or email.

## 2026-11-18 — Batch B2: Arabic interface branches removed

- Every Arabic/RTL branch in `src/components` and `src/routes` reduced to its English path (Arabic literals, `dir` flips, `ar` props and two-language label helpers removed); Signature theme cards, ADR viewer, Strata decor, settings search and period labels are English-only.
- i18n compatibility removed: `Lang` is `"en"` only, `lang`/`dir` left the context, and `pairLang`/`pickLang`/`dirArrow`/`dateLocale`/`AR_LOCALE`/`translateUi` deleted. `tp()`/`pick()` stay only to read stored [English, Arabic] content (B3).
- Browser scripts test English only. Remaining Arabic is limited to B3 areas (minutes/print, AI, notifications/emails/webhooks/credentials, import, stored data fields). No DB, publishing, flags or email changes.

## 2026-11-18 — Batch B1: review baseline hardening + English-only foundation

- Part 0: migration 0121 backfills missing review baselines (first change event, Riyadh), records a baseline on every item creation path, and skips re-validating a stewardship insert that only mirrors the item date. Live: 24/24 baselines, 0 date mismatches.
- Part 1: Arabic removed from the interface — no language switch, `<html lang="en" dir="ltr">`, stored/URL `ar` ignored, Arabic dictionaries, RTL variants/rules and the Arabic font removed. `lang`/`dir` stay as constants until B2.
- Arabic-only tests removed; Home visual/font and builder suites now cover LTR only; new English-only browser acceptance. Arabic DB columns untouched; no publishing, flags or email.

## 2026-11-18 — Batch A follow-up

- Owner-approved review-date synchronization applied as 0120; live dates and private helper grants verified.
- Non-admin owner regression added on disposable database; email protection and incremental RPC work tracked separately.
- No publishing, feature-flag changes, or email activation. [Evidence](archive/FIXES-2026-11-18-A-FOLLOWUP.md).

One entry per batch or review, newest first. Detail lives in the linked archived record; open gates are in [OPEN-ITEMS](OPEN-ITEMS.md).

## 2026-11-18 — Owner fixes batch A

- Analytics CSP permits same-origin scripts while retaining inline nonces and denied inline handlers.
- Work proceeds in six separately checked commits; review-date SQL awaits owner approval before application.
- No publishing, feature changes or email activation. [Per-item evidence](archive/FIXES-2026-11-18-A.md).

## 2026-11-17 — Radar screen: Local time panel removed

- The Mission radar no longer draws the decorative "Local time" clock/date panel; Rings, Technologies, System status and Target lock are unchanged (all decorative and `aria-hidden`).
- Code only: `src/components/radar/stage/MissionDecor.tsx`, no migration, no data change. The corner "Over time" link stays as it was — the owner picked the clock panel as the box to hide.
- Checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; home-layout DB 12/12, home-layout pixel/font parity, home builder browser and radar relations all pass.

## 2026-11-17 — Improvement batch 3 (maintainability, no behaviour change)

- Committee server functions split from one 1,802-line file into a private shared helper plus seven modules; export names, middleware, feature guards, admin checks and rate-limit keys unchanged (69e3ab7d). Server-function IDs follow file paths, so publish at a quiet time; open tabs need a reload.
- Committee and monitoring database calls are typed against the generated schema (`src/lib/typed-rpc.ts`); a wrong function, argument name or type now fails the typecheck. Documented per-function nullable overrides only (c173abf9).
- AgendaItemPage, MeetingWorkspace, SiteHeader, RadarChart and HomePageBuilder split into sibling components and hooks with identical markup, ARIA, keyboard behaviour and test ids; the translation-coverage test now scans the new files.
- Checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; committee DB/browser suites, ops-monitoring 13/13, settings/header/customer-UX/about browser checks, radar relations, theme save, home-layout browser and pixel/font parity all pass.

## 2026-11-17 — Improvement batch 2

- Monthly evaluation reminder fixed and switched on: month-only history dates (`2026-10`) now read as the first of the month, unreadable dates are ignored (migration 0118, `history_date`).
- Owner lifted the live-notification hold for the evaluation reminder only (in-app); delivery released, feature on (audited), schedule `evaluation-reminder` resumed. First send: Tue 1 Dec 2026 ~09:00 Riyadh.
- Dry run 2026-12-01 / 180 days: 2 recipients (both editors), 12 overdue technologies; outbox unchanged (54, none today).
- Documentation consolidated: this changelog, [OPEN-ITEMS](OPEN-ITEMS.md), batch/review/closed readiness docs archived, agent rules trimmed, one-off scripts moved to `scripts/archive/`.
- Checks: typecheck 0, lint 0, test:unit 0 (1,815 pass), check:migrations 0; reminder suite 11/11, date rehearsal 4/4.

## 2026-11-17 — Improvement batch 1

- "New" badge expires after 90 days or the first completed review (`effectiveStatus`, migration 0117 status dates); stored data unchanged.
- Performance: 91 policies use `(select auth.uid())`, 19 foreign-key indexes (0116); committee meeting detail loads in parallel.
- Unused features turned off (api_keys, team_usage, saved_views, discussion, tech_feedback); data kept. [Detail](archive/REVIEW-2026-11-17.md#improvement-batch-1-17-nov-2026-after-5f59f24d)

## 2026-11-17 — Final review fixes (code and database)

- Committee rate-limit keys, governance policy editor restored, unused code removed, sitemap and CSP narrowed (c5a45d59).
- Least-privilege anonymous grants, editions/citations retired, data cleanup, health-check schedule (0115); health checks answer within the scheduler limit. [Detail](archive/REVIEW-2026-11-17.md)

## 2026-11-15 — Code, security and UX review

- Home Builder tests, sorting, undo/redo, pixel and font-glyph acceptance restored; customer UX fixes for favorites, assistant storage and Stop/Close.
- Disposable test lifecycle and authorization fixes; full-suite accounting with real exit codes. [Detail](archive/REVIEW-2026-11-15.md)

## 2026-11-10 — Code, technical and security review

- Prioritised findings fixed, code/asset removals, retention alignment (0093).
- Follow-ups from the external reviews of 12 and 14 Nov. [Detail](archive/REVIEW-2026-11-10.md)

## 2026-11-14/17 — Improvement batch G: governance committee

- Quorum and majority rules tied to votes, set-up wizard, sample members, self-approval off.
- Conflicts of interest, linked accounts, e-voting, circulation, register and follow-up; pack/minutes (0111–0113). Notices stay held. [Detail](archive/IMPROVEMENT-BATCH-G.md)

## 2026-11-14 — Improvement batch F: request transparency and Teams

- Request SLA targets (working days), stage tracker, overdue-first queues and per-stage in-app notices.
- Microsoft Teams channel queue (secret-name only); email and Teams delivery await owner actions (0109). [Detail](archive/IMPROVEMENT-BATCH-F.md)

## 2026-11-14 — Improvement batch E: unmet searches and page feedback

- Private unmet-search insights and page feedback with admin views and monthly summary (0108). [Detail](archive/IMPROVEMENT-BATCH-E.md)

## 2026-11-14 — Improvement batch D: bilingual interface

- English/Arabic coverage across shared UI with RTL; database-stored notices fall back to Arabic templates. [Detail](archive/IMPROVEMENT-BATCH-D.md)

## 2026-11-14 — Improvement batch C: adoption

- Home-only first-visit tour with Help replay; monthly evaluation reminder planner, preview and opt-in email (0107), held until owner release. [Detail](archive/IMPROVEMENT-BATCH-C.md)

## 2026-11-14 — Improvement batch B: radar assistant

- Progressive authenticated answers with settled Stop, safe citations, public-data starters and deterministic retrieval. [Detail](archive/IMPROVEMENT-BATCH-B.md)

## 2026-11-14 — Improvement batch A: tooling and agent context

- Cached ESLint and Prettier CI steps; instruction rules relocated into topic docs; completed notes archived. [Detail](archive/IMPROVEMENT-BATCH-A.md)

## 2026-11-18 — OpenAI (ChatGPT) model provider

- Settings → AI model: OpenAI added to the approved provider list (key read only from `OPENAI_API_KEY`), OpenAI presets, and an admin-only "Load latest OpenAI models" list. OpenAI requests use `max_completion_tokens` and reasoning effort for GPT-5+/o-series. No DB change; not published.

## 2026-11-18 — Expired sessions go to sign-in; security suite green

- Protected pages clear an expired/revoked stored session and redirect to sign-in (not home or "unavailable"); a failed feature-flag read no longer redirects to "unavailable". Guests unchanged.
- Security e2e: viewer import step no longer waits for /manage (viewers land on home); suite 73/73.
