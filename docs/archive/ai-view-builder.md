# AI report and dashboard builder (2026-11-27, staged)

Owner request: ask for a report or a dashboard view in plain language, even one that does not
exist yet; the AI builds it, shows it, and a dashboard view can be pinned when it works. The same
from Archy.

## Design

- **Spec, not code.** The AI replies with JSON matching `VIEW_SPEC_SCHEMA`
  (`src/lib/ai-view-spec.ts`): `version`, `kind` (`report`/`dashboard`), `title`, `description`,
  and 1–4 (report) or 1–6 (dashboard) blocks. A block names one source (`technologies`, or
  `history` = one row per ring change), up to 8 filters (`eq`, `neq`, `in`, `contains`, `empty`,
  `not_empty`, `before`, `after`, `last_days`, `next_days`, `overdue`), up to 12 columns, up to 2
  groupings (date groupings by month/quarter/year), a sort, a row limit (≤ 500) and a display
  (`table`, `kpi`, `bar`, `stacked_bar`, `pie`, `line`). Every value is checked against the field's
  type; unknown keys are refused (`.strict()`).
- **Validation everywhere.** `parseViewSpec` runs on the AI reply, on an Archy hand-off and on
  every saved-panel read. A block that breaks a rule is dropped and the reason is shown; a spec
  with no valid block is refused.
- **Execution under the caller's own session.** `loadVisible` reads `radar_items` with the
  caller's Supabase client (RLS: role holders) and falls back to `radar_items_public`. No service
  client is used. Results are computed in TypeScript (`runViewSpec`).
- **AI lifecycle unchanged.** `aiBuildReport` / `aiBuildDashboard` use `runTool` → `runJsonAi`:
  account check, scope guard on the typed request, daily limit, one budgeted call, usage settled
  once (`ai-entry-points.test.ts`). The model sees the allow-list, quadrant names and today's date.
- **Export.** Report blocks become `ReportTable`s with safe sheet names and go through the existing
  exporters; Word export captures charts through `data-report-visual`.
- **Pinning.** `saveAiPanel` re-validates and runs the spec before saving it; the button is enabled
  only after the preview rendered without an error boundary firing. `ai_dashboard_panels` follows
  the `saved_views` pattern: owner-only, admins may share with role holders, audited when shared,
  24 panels per person, feature-gated writes (`feature_table_write_gate`), owner immutable.
- **Archy.** Mode "Build a report or dashboard" (shown when either switch is on; reports only for
  admins with the Reports screen). The validated spec goes into per-account session storage
  (`ai-view-handoff.ts`, 10-minute life, account-bound, read once) and a link opens the screen,
  which re-runs it without a second AI call.

## Switches (staged, off)

| Key                    | Audience when enabled | Server functions                                                                                         |
| ---------------------- | --------------------- | -------------------------------------------------------------------------------------------------------- |
| `ai_report_builder`    | admins                | `aiBuildReport`, `runAiReport`                                                                           |
| `ai_dashboard_builder` | signed in             | `aiBuildDashboard`, `runAiDashboard`, `listAiPanels`, `saveAiPanel`, `setAiPanelPinned`, `deleteAiPanel` |

## Tests

- Unit: `ai-view-spec.test.ts` (validation and execution), `ai-view-handoff.test.ts`,
  `ai-entry-points.test.ts` (registration, guards, budgeted call, invalid spec, no-AI re-run).
- DB rehearsal (PostgreSQL 17, rolled back): `ai-view-builder.db.test.ts` — idempotent install,
  switches off, RLS, admin-only sharing, owner immutability, spec/title checks, 24-panel limit,
  audit row, writes refused when the switch is off, anon denied.
- Browser acceptance (Linux disposable DB + isolated app): `ai-view-builder-browser.db.test.ts`
  → `scripts/ai-view-builder-browser.py`. Not runnable on the Windows workstation (the isolated
  harness needs `/tmp/radar-db-*`).

## Activation (owner approved 2026-11-27)

1. Applied on the hosted database as `0156_ai_view_builder` (byte-for-byte the staged file, now
   `drizzle/migrations/0156_ai_view_builder.sql`). Verified: both registry rows, RLS on, four
   policies, four triggers, no anon access, no rows.
2. `0157_enable_ai_view_builder` switched on `ai_report_builder` (admins) and
   `ai_dashboard_builder` (signed in).
3. The screens appear once the PR is merged and deployed; until then the switches have no effect.
