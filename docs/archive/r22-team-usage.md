# R22 — Team usage & Hold report (rehearsal, not installed)

Staged: `supabase/tests/r22-team-usage.sql`. Nothing installed, activated, published or deleted.

## What it adds

- `teams` (name, owner) and `team_usage` (team, item, evaluating|using|retiring, since, note); signed-in read only, no direct writes.
- `team_upsert` (active admins), `team_usage_set` (admins or the team owner); every change appended to `team_usage_events` (admin read).
- `team_usage_suggestions()` — admin-only, read-only matches of legacy `teamsUsing` text to team names; admin confirms via `team_usage_set`.
- Trigger notifies team owners (kind `team_hold`) when an item they use/evaluate moves to Hold.
- `hold_compliance_report()` — role holders only: teams on Hold items + Assess items without `nextReviewDate`.
- `src/lib/hold-report.ts` — report filters/summary for the report builder.

## Results

- 6 isolated DB tests pass (admin-only teams, owner-only usage, direct writes denied, anon denied, suggestions, Hold notification + report, role-holder gate).
- 5 report filter unit tests pass.

## Screens (built, rehearsal-tested — schema not installed)

- `/tech/$itemId`: "Used by" team chips for signed-in users + read-only "Legacy note" (`ItemTeams`).
- Settings → People → Accounts: Teams (add/rename/owner) and Usage suggestions review — confirm or skip; nothing changes until confirmed (`TeamsSection`).
- Settings → Reports → "Hold compliance" tab: summary, type/team/search filters, CSV export with formula-safe cells (`HoldReportSection`).
- Server functions in `src/lib/teams.functions.ts`, all behind the `team_usage` switch; admin reads use the active-admin guard; writes enforced by the database functions. Plain error messages in `src/lib/teams.ts`.
- Browser acceptance `scripts/r22-browser.py` (disposable DB, admin/owner/member accounts) passed: create team with owner, confirm suggestion (events logged), duplicate name refused, member sees chip + legacy note, owner notified on Hold (legacy title blank), report filter + CSV, member without a role refused.

## Remaining before install (needs approval)

1. Install in one ordered release: `r21-r22-notify.sql` → R21 → R22, together with these screens.
2. Regenerate database types and remove the `as never` casts in `teams.functions.ts` / `comments.functions.ts`.
3. Real signed-in click-through on the preview after install.
4. Team owners without a staff role can update usage in the database, but the owner picker only lists staff accounts for now.
