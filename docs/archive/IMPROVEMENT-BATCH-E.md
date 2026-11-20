# Improvement batch E — unmet searches and page feedback

Owner-approved, additive. Live migration `drizzle/migrations/0108_batch_e_insights.sql` (byte-identical to
the rehearsed file). App **not published**.

## What users see

- **Technology pages and the quick detail panel:** "Was this page helpful? Yes / No". On No: optional
  reasons (Outdated, Missing info, Unclear guidance, Wrong ring) and an optional comment (max 500, no `<` `>`).
  English and Arabic, RTL, phone.
- **Settings → Security & monitoring → Searches & feedback** (admins only), two tabs:
  - _Unmet searches_: 7/30/90 days; normalised text, searches, visitors, last searched, possible match
    (assistant aliases + fuzzy names); Add technology (opens the existing add form, role-gated), Dismiss /
    restore (audited); CSV via `safeCsvCell`; single-visitor queries hidden by default.
  - _Page feedback_: per technology helpful %, votes, top reasons, latest comments (admins only); 7/30/90/365
    days; CSV; read-only status and dry-run preview of the monthly summary.
- **Settings landing:** "Unmet searches (30 days)" card for admins.

## Privacy and security

- Search misses keep only normalised text (lower-case, Arabic letter forms unified, diacritics removed) and a
  16-hex daily-salted visitor key; emails and 6+ digit numbers are never stored. Unique visitors are counted
  per day (keys rotate daily, so cross-day identity is not linkable). Who searched is never shown.
- Feedback stores a salted SHA-256 of a random browser token (guests) or account id (signed in). One vote per
  item per voter per 30 days, enforced in the database. Clearing browser storage creates a new guest token.
- All six new tables: RLS on, **no client privileges** (service role only). Reads through admin-only definer
  functions (`is_active_admin`, MFA rule respected). Anonymous writes only through the two service routes.
- Retention (`retention_prune`): feedback 12 months, unmet searches 90 days. Dismissals are kept.

## Feature switches

| Key                     | Default | Depends on                 |
| ----------------------- | ------- | -------------------------- |
| `unmet_searches`        | on      | `visitor_analytics`        |
| `tech_feedback`         | on      | —                          |
| `tech_feedback_summary` | **off** | `tech_feedback`, `follows` |

The monthly summary reuses the paused evaluation-reminder schedule (#5) and route. It also has its own
delivery hold (`tech_feedback_settings.summary_delivery_released = false`) because live notices stay held
until the owner supplies the real test account email. One run per month; admins only; in-app only.

## Live verification (after applying)

Unchanged: 24 radar items (digest `eba341c1…`), 53 outbox, 10 notifications, 57 audit rows, settings digest,
all 47 previous feature flags. New flags as above; summary held; 0 runs; anon/authenticated have no
privileges on the new tables or the submit/ingest functions.

## Checks

- Unit: `unmet-searches`, `tech-feedback`, `analytics` (result count), `features`, notification Arabic title;
  full suite 1,671 pass. Dictionary + hard-coded English scan (new files added) pass.
- Disposable DB: `batch-e-insights.db.test.ts` 9/9 (permissions, normalisation, PII filter, suppression,
  audited dismiss, vote dedupe/validation, no direct writes, admin-only report, summary off/held, retention).
- Isolated browser: `insights-browser.db.test.ts` — widget vote and both admin tabs in English and Arabic at
  1280 px and 375 px, no horizontal overflow, guest vote through the public route (202), nothing queued.
  Screenshots: `/tmp/browser/batch-e/`.
- Typecheck clean; `bun run lint` 0 errors (7 existing warnings), Prettier clean.

## Not done / needs the owner

- Monthly summary delivery: needs the live-notice hold lifted, the feature switched on and schedule #5 resumed.
- Not verified on the published site (not published).
