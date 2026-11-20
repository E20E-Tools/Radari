# Improvement batch D — bilingual English/Arabic interface

**Status: complete (parts 1–3).** Remaining gaps are content-only or need a separate database approval (listed at the end).

Owner changed the "English-only UI" rule to bilingual (English default/fallback, Arabic RTL).
Rule updated in `docs/agents/interface.md` (root-25) and the root `AGENTS.md` index.
No database changes, no publication.

## Delivered

- **Language engine**: `I18nProvider` now supports `en`/`ar`; choice persisted per browser
  (`localStorage` key `radar-lang`); default = browser language if Arabic, else English.
  No per-account store: no cheap existing per-user preference table (same finding as batch C).
- **Pre-paint**: `LANG_PRE_PAINT_SCRIPT` (nonce'd like the theme script) sets `<html lang dir>`
  before first paint, so layout direction never jumps. Text switches to Arabic at hydration
  (server render is English because the choice lives in the browser).
- **Toggle**: `LanguageToggle` (EN | ع) in the desktop header (≥ sm), mobile navigation sheet,
  and every entry/sign-in/reset/MFA frame (all six sign-in designs).
- **Dictionary**: `dict.ar` filled for all existing `t()` keys (previously English placeholders);
  new `tx("English text")` layer backed by `src/lib/i18n-ui-ar.ts`.
- **Font**: Arabic text uses IBM Plex Sans Arabic (already loaded; CSP unchanged).
- **Glossary**: `docs/agents/i18n-glossary.md`.

## Coverage by area

| Area                                                                                            | Status                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry, sign-in, reset password, MFA, sign-in frames                                             | Complete (scan-tested). `/reset-password` and the MFA screen no longer show a second language switch (the header one is visible).                                                                                                                                                |
| Header / navigation / account menu / tour / Help menu                                           | Complete (Help items, review badge, Settings link translated). Admin-editable menu labels use their existing Arabic label.                                                                                                                                                       |
| Home radar, filters, legend, side list, chart labels/aria, quick detail panel, /tech, /sections | Complete (part 2, scan-tested)                                                                                                                                                                                                                                                   |
| Technologies list, compare, history, timeline, inspector, dependencies, trends, AI suggest      | Complete for interface text (part 2). AI-written trend reports and advice stay in the language the model returns.                                                                                                                                                                |
| Requests centre (my requests, new-request wizard, request page/timeline, review queue)          | Complete (part 2). The old request-review address only redirects to the requests centre.                                                                                                                                                                                         |
| Assistant panel and Archy                                                                       | Complete; starter questions are written in the selected language (Arabic names when present) and pass the scope guard (tested). Archy speaks in Arabic only when the browser has an Arabic voice, otherwise shows text only.                                                     |
| Notifications bell and page                                                                     | Complete: stored Arabic title first; English-only titles from known database templates are shown in Arabic at display time (`notificationTitle()`, stored rows unchanged); app-created titles (account security, emergency sign-in alert, weekly summary) now store real Arabic. |
| Shared dialogs/side panels/toasts/Export PDF/footer heart                                       | Close labels, toast region and Export PDF translated; English fallback outside the app wrapper.                                                                                                                                                                                  |
| Settings (all sections)                                                                         | Complete (part 3): shell, search index/labels, landing cards and facts, recent sections, save bar, section error boundary, and every section and its components. Scan-tested.                                                                                                    |
| Committee / governance                                                                          | Complete (part 3): overview, meetings, meeting workspace, agenda items, decisions, follow-ups, members, governance page; "needs your action" list and committee dates (Arabic format) translated.                                                                                |
| Monitoring / security admin                                                                     | Complete (part 3): monitoring, errors, services, security audit, dependency monitoring, AI security, security viewers, `decisions.$citationId`, review calendar (`/reviews`), "service unavailable"/"no access" pages.                                                           |
| Content `*Ar` fields                                                                            | Shown on all part-2 pages when Arabic is selected and present (name, description, rationale, badge, history notes), English fallback. Import/sync still ignore Arabic columns — needs a decision before re-enabling.                                                             |
| Dates                                                                                           | All translated pages format with `ar-SA`, Gregorian calendar, Latin digits (`fmtDate`; committee formatter follows the selected language).                                                                                                                                       |
| Directional icons                                                                               | Part-2 breadcrumbs, back/next and from→to arrows mirror in RTL (`rtl:rotate-180` / `dirArrow`).                                                                                                                                                                                  |
| `embed.tsx`                                                                                     | Complete: `?lang=en` or `?lang=ar` sets language and direction; without it the embed follows the visitor's selected language. Settings → Embed widget offers Automatic/English/Arabic.                                                                                           |

## Tests

Part 1 results: typecheck clean; lint 0 errors; `test:unit` 1,494 pass. Entry/auth/reset browser checks passed.

Part 2 results: typecheck clean; `bun run lint` 0 errors (7 pre-existing warnings), Prettier clean;
`test:unit` 1,545 pass / 0 fail; i18n scan + dictionary tests 62 pass. `COMPLETED` now covers 56 files.
New tests: library labels shown through `tl()` (request statuses/kinds/decisions/fields/steps, compare
groups, advice fit, attachment error) and every request validation message have Arabic text; Arabic
assistant starters pass the scope guard.
Browser (Arabic RTL, signed-in, read-only): home, quick detail panel, /tech page, technologies,
requests (list + new request), assistant panel, compare, history, notifications — each at 1280 and
375 px, light and dark (36 screenshots). All `<html dir="rtl">`, no horizontal overflow, no page
errors. Remaining Latin text is content only: section/technology names and descriptions without an
Arabic version, the admin footer credit, the site title where no Arabic title is saved, and some
stored English-only notification titles.

- `src/lib/i18n-dictionary.test.ts`: every key has non-empty en/ar, Arabic script present,
  placeholders preserved, glossary ring names, browser-default resolution.
- `src/lib/i18n-hardcoded.test.ts`: fails on hard-coded English literals in completed files;
  extend `COMPLETED` as each area is finished.

Part 3 results: typecheck clean; `bun run lint` 0 errors (7 pre-existing warnings), Prettier clean;
`test:unit` 1,649 pass / 0 fail. `COMPLETED` now covers 156 files (100 added in part 3). New test
`src/lib/notification-title-ar.test.ts` (stored Arabic wins, template Arabic, English fallback).
Browser (Arabic RTL, signed-in, read-only): Settings landing, Appearance, Users, Features, committee
overview and meetings, monitoring (shows the translated "service unavailable" page because the
monitoring service is switched off), and `/embed?lang=ar` — 1280 px and 375 px (light and dark).
All `<html dir="rtl" lang="ar">`, no horizontal overflow, no page errors, no untranslated interface
phrases detected.

Part 3 tools: dictionary `src/lib/i18n-ar/admin.ts` (generated from the admin screens, reviewed against
the glossary) plus hand-written `src/lib/i18n-ar/admin-extra.ts`; `tp()` for legacy `[en, ar]` pairs;
`useUiText()` for shared primitives that can render outside the language provider.

## Remaining (content-only or needs approval)

- Content without an Arabic version: section/technology names and descriptions, saved meeting
  titles, admin-entered footer links, technical identifiers (feature keys, emails, model names).
- Database-created notification text is stored English-only (committee reminders, committee
  decision on a request, monthly evaluation, discussion/mention, Hold alerts, dependency and
  monitoring alerts). They now display in Arabic through the template fallback; storing Arabic in
  the database needs a forward migration that replaces those functions — not done (no database
  changes in this batch). Unknown future wording falls back to English.
- Import/sync still ignore Arabic columns (decision pending from part 2).
- Machine-assisted Arabic in `admin.ts` would benefit from a native-speaker review pass.
