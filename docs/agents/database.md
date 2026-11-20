# Database — agent rules

## root-07

- Radar data: `radar_items` (role holders) + `radar_config`; a trigger mirrors items via `sanitize_radar_item` into public `radar_items_public`. With `approved_only` on, public = current edition (`radar_set_publish_policy`).

## root-08

- Item writes only via `radar_mutate_item` (role/revision/reason checks) or replace/import/request functions; all changes appended to `radar_change_events`. Imports: all-or-nothing `radar_import_batch`; replace/restore admin-only after dry run + typed confirm (`data-safety.ts`).

## root-09

- Technology edit entry points reuse ItemEditorModal; prepareItemEdit preserves identity/history and validates complete drafts before existing store mutations, preventing field drift between summary and Settings.

## root-10

- Candidate technology permissions use server-validated capabilities; missing policy RPC means pending activation, never proof of enforcement. Policy SQL rehearsals run alone on disposable databases so unapproved guards cannot affect baseline fixtures.

## root-11

- Candidate ownership captures actor/date for ordinary adds, never imports; review baselines need private transaction receipts. Synthetic browser acceptance uses real SQL.

## root-13

- Store mutations use `runSave`; config saves queued per key, optimistic + CAS. Imports lock submission through RPC + store refresh, independent of realtime.

## root-23

- Editions/What's New retired: pages go to /history; the retired API answers 410.

## root-29

- Stewardship/reviews: writes only via `stewardship_upsert`/`review_*` functions; typed `relations` (seven types defined once in `RELATION_INFO`, `src/lib/relations.ts`; reason optional for relation changes, still logged) with `dependencies` kept in sync; append-only `review_events`.

## root-35

- Visitors read settings only via `radar_config_public()` (display allowlist); `radar_config` SELECT is role holders only; SSO domain resolved server-side on click.

## root-44

- Embed reads public data (`public-read.ts`); realtime: per-audience subs, payload apply (`realtime-apply.ts`), 500 ms refetch fallback; assistant history per account, cleared on sign-out.

## root-57

- Staged DB changes awaiting approval live in `supabase/pending/` (never in Drizzle history until approved and applied); move them into Drizzle history byte-for-byte when applied.

## root-58

- Account switches fence role reads and drop account-keyed Query caches (`account-query-isolation.ts`); store item writes carry an immutable base revision captured when the editor opens.

## root-60

- Data cleanup runs only via dry-run-default `scripts/data-cleanup-dryrun.sql` (docs/DATA-CLEANUP.md); executing it needs separate owner authorization.

## lib-03

- Item field limits, formula neutralization, link rules and the safe CSV cell encoder live in `item-field-rules.ts`; the same limits are enforced server-side in `radar_mutate_item`/`radar_replace_all` — change both together. Every generated CSV must use `safeCsvCell`/`neutralizeFormula`, never a local encoder.

## lib-04

- Spreadsheet parsing stays on the main thread by decision (Nov 2026): the 5 MB file cap plus the worksheet-dimension pre-check in ExcelImport bound memory and parse time, so a Web Worker adds complexity without real gain. Revisit only if the file cap is raised.

## lib-20

- Demo data: admin `demo_snapshot_capture` (no user ids/security); download only.

## lib-21

- /compare links carry ids only; `saved_views` owner-only.
