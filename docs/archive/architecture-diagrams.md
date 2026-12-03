# Architecture & diagrams (2026-12-03)

Historical record; never activation authority. Open gates are in [OPEN-ITEMS](../OPEN-ITEMS.md).

## What was added

- `diagrams/`: hand-written Mermaid sources for the system architecture and one request, generated database relations (from `supabase/tests/schema-current.sql`), complexity hotspots (trailmark, threshold 20), a graphify code graph (report, stats and an interactive HTML page), and an SVG and PNG drawing of each diagram. `ARCHITECTURE.md` explains them and maps parts to code.
- `scripts/diagrams/generate.py`: stages `graph`, `complexity`, `schema`, `render`. Rendering uses Mermaid from `node_modules` (dev dependency) in a local headless Chromium with every network request blocked.
- Settings → System health → Architecture & diagrams (`src/components/manage/sections/ArchitectureSection.tsx`, `DiagramViewer.tsx`).
- Live snapshot: `src/lib/architecture.{shared,server,functions}.ts`, job `/api/public/jobs/architecture-snapshot` (monthly cron `13 3 1 * *`, added only when `CRON_SECRET` exists), migration `drizzle/migrations/0167_architecture_snapshots.sql` (staged, then applied to production 2026-12-03 with owner approval).
- Rebuild: `.github/workflows/architecture-diagrams.yml` (push to `main` except `diagrams/**`, monthly `37 4 1 * *`, `workflow_dispatch`), and `src/lib/architecture-rebuild.server.ts` for the admin button.

## Decisions

- **No outside rendering service.** Sending diagram sources (including the database schema) to kroki.io was refused during the work, so every drawing is made locally. The same script works offline for the self-hosted edition.
- **Images, not a diagram engine, in the app.** Bundling Mermaid added about 930 KB (gzip) of chunks and broke the bundle budget. The tab shows pre-drawn SVG files; the live snapshot is compared with the drawn foreign keys (`database-schema-fks.json`) instead of being redrawn.
- **The interactive code graph is downloaded, not opened on the site.** It is a generated page that loads vis-network from unpkg; it is kept inside a lazy JavaScript chunk and saved as a file, so it never runs on the app's address. The report opens in the tab.
- **Feature registry:** the tab, its three server functions and the job belong to the core `settings_access` feature (admin-only Settings), so no new switch row is needed.
- **Snapshot contents:** names and counts only. Services are reported as true/false from the presence of their variables; `architecture.test.ts` checks that no secret value reaches a snapshot. Names are checked against a strict identifier pattern before they are stored or shown.
- **Database access:** admins read snapshots through RLS; only the service role writes them and runs `architecture_catalog()` (definer, `pg_temp` last, revoked from `PUBLIC`, `anon` and `authenticated`). A trigger keeps the newest 24; a partial unique index allows one first-run snapshot per deployment.
- **Rate limits:** Update now 6 an hour per admin (counted from the admin's manual snapshots); Rebuild 3 an hour per admin (counted from the audit log), both audited.

## Checks run (Windows, PostgreSQL 16)

- `tsc`, ESLint, Prettier; unit tests `architecture.test.ts`, `job-runs.test.ts`, `manage-sections.test.ts`.
- `architecture-snapshots.db.test.ts` on a disposable database (rolled back): catalog lists `auth.users` and every foreign key and no row data; 30 inserts keep 24; duplicate first run 23505; bad source and non-object data 23514; anon, editors and admins cannot run the catalog or write; editors read nothing.
- Production build: bundle budget passes; Mermaid is not in the server output; diagrams ship as hashed SVG/PNG files.
- UI gate on the new tab (`UI_GATE_ONLY=tab=architecture`): passed on desktop light, desktop dark, laptop and phone (axe, layout, touch targets, names).

## Not done here

- The workflow cannot run while GitHub Actions is refused for billing.
- `GITHUB_DIAGRAMS_TOKEN` is not set.

## Follow-ups (2026-12-03, later)

- The live check found 93 foreign keys: 63 in `public`, 24 in `auth`, 6 in `storage`. The drift check now compares `public` only.
- The test snapshot stops at migration 0155, so the diagram missed four keys (`request_comments` ×2, `ai_dashboard_panel_pins`, `architecture_snapshots`). The schema stage now also reads the migrations after `SNAPSHOT_MIGRATION`; the diagram matches production.
- Only PostgreSQL 16 is installed on the Windows machine and the snapshot is dumped by 17, so the snapshot itself was not refreshed (open item).
- `diagrams-meta.json` holds the "as of" date; it changes only when a hash of the generated sources changes, so the monthly workflow does not open a pull request for a date alone.
- Drift notice: staged `0168` (`architecture_drift_notice(_key, _count)`, service role only, active subscribed admins, dedupe by the drift-set key, in-app only), called by the monthly job after the snapshot.
- Advisor review: see SECURITY-AUDIT; no database change needed.
