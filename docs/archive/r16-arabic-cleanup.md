# R16 — Arabic leftovers cleanup (rehearsal, not installed)

Status 2026-10-31: code cleanup applied to the repository; database changes staged in
`supabase/tests/r16-arabic-cleanup.sql` and verified on a disposable database only.
No activation, no publication, no production migration, no data deletion.

## What changed in code

1. **Identical ternaries collapsed**: 786 `cond ? "X" : "X"` occurrences across 83 files
   became `"X"` (components 621, routes 134, lib/hooks 31). No English wording changed;
   ternaries with differing branches were not touched.
2. **Feature registry** (`src/lib/features.ts`): `nameAr`/`descAr` removed from
   `FeatureDefinition` and the `feature()` helper (all 43 names were already identical
   in both languages). `FeatureSwitches.tsx`/`GovernancePage.tsx` read `nameEn`/`descEn`.
3. **Single-language messages**: `RATE_MESSAGE` (rate-limit.ts), `RECOVERY_RATE_MESSAGE`
   (recovery-flow.ts) and `roleErrorText` (roles.ts) are plain English strings now;
   `tooManyRequests` keeps its `lang` parameter for caller compatibility but ignores it.
4. **Git sync** (`radar-sync.ts`): `*Ar` fields are still accepted (strict allowlist
   unchanged) but stripped in `parseSyncBody` before anything is stored — including
   `noteAr` inside history entries. Excel/CSV import already stripped them
   (`radar-import.ts` writes `nameAr: ""` etc. since Oct 2026).

## Staged database change (rehearsal only)

`supabase/tests/r16-arabic-cleanup.sql`, loaded only when
`src/lib/r16-arabic-cleanup.db.test.ts` is explicitly selected:

- `sanitize_radar_item` stops emitting `nameAr`, `badgeAr`, `descriptionAr`,
  `rationaleAr` into the public mirror.
- `radar_mutate_item` stops writing `noteAr` into history (create and move paths).
- `technology_request_apply` stops writing `noteAr` and stops duplicating
  name/description/rationale into `nameAr`/`descriptionAr`/`rationaleAr` on create.
- One-time `radar_refresh_public()` rebuilds the mirror so existing public rows drop
  the Ar keys.

Data preservation: stored `radar_items` are NOT rewritten — old history entries keep
their `noteAr` (read paths coalesce `note`/`noteAr`), and item-level Ar fields remain
stored but are no longer projected publicly. Nothing is deleted.

## Tests

- `src/lib/r16-arabic-cleanup.db.test.ts`: 7 isolated tests, all pass —
  sanitize drops Ar keys / keeps English fields / still strips invalid rings and
  non-https URLs; create and move write history without `noteAr` while old `noteAr`
  entries stay intact; request apply (move + add) writes no Ar fields; mirror refresh
  drops Ar keys publicly without touching stored items.
- `radar-sync.test.ts`: new test — a sync file containing `nameAr` is accepted and the
  parsed item has no `nameAr` (nor `badgeAr`/`descriptionAr`/`rationaleAr`/`noteAr`).
- Full unit suite: 527 tests pass (3 optional live skips), 0 fail. tsgo and ESLint clean.

## Remaining Arabic paths (left in place, documented per plan)

- `dict.ar` in `src/lib/i18n.tsx` is still used by the public embed widget
  (`src/routes/embed.tsx?lang=ar`, RTL). Removing it changes public embed behaviour —
  needs an explicit decision.
- `src/lib/monthly-review.server.ts` still generates AI suggestions in both `ar` and `en`.
- 304 ternaries with genuinely different branches (`ar ? "…" : "…"`) remain; the Arabic
  branch is dead code because `I18nProvider` hardcodes `lang: "en"`. Removing them is a
  larger follow-up diff, out of the approved plan's scope.
- Item-level `nameAr` etc. in `radar_items` data remain stored (not rewritten).

## Before installing on production (awaiting approval)

1. Review `supabase/tests/r16-arabic-cleanup.sql` as one additive migration.
2. Install together with the code that no longer reads the Ar projections.
3. Post-install checks on a test copy: public radar renders, item detail/history show
   English notes, Git sync with an old `*Ar` file still succeeds, import unchanged.
