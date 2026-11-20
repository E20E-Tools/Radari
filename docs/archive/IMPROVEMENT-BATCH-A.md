# Improvement batch A — tooling and agent context

## Scope

- Tooling/documentation only; no database access or changes, publication, authorization changes or app behavior changes.
- Removed only the direct eslint-plugin-prettier dependency and its ESLint configuration; eslint-config-prettier still disables conflicting style rules.
- Cached ESLint and repository-wide Prettier now run separately in lint and CI; check runs types, lint and unit tests.
- Original instruction bullets are preserved verbatim (apart from automatic Markdown wrapping) once, under stable source/ordinal IDs. Index links do not duplicate the detailed policies.

## Instruction counts

| Index                             | Before | After | Limit |
| --------------------------------- | -----: | ----: | ----: |
| `AGENTS.md`                       |     66 |    22 |    60 |
| `src/lib/AGENTS.md`               |     26 |    13 |    25 |
| `src/components/AGENTS.md`        |     16 |    11 |    25 |
| `src/components/manage/AGENTS.md` |     12 |     8 |    25 |

## Original-bullet relocation checklist

IDs enumerate bullet lines in the original files, ignoring headings and blank lines. All 109 original bullets are accounted for (root 60, lib 24, components 16, manage 9). The exact source rule text is retained in the target, not repeated in this report.

| Verified | Original bullet                      | Topic cue                                                         | Sole rule location                                     |
| -------- | ------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------ |
| [x]      | `AGENTS.md` #1                       | Archy shares ai_assistant                                         | `docs/agents/ai.md` (`root-01`)                        |
| [x]      | `AGENTS.md` #2                       | Home/style                                                        | `docs/agents/settings-appearance.md` (`root-02`)       |
| [x]      | `AGENTS.md` #3                       | Subdirectories have their own AGENTS.md                           | `AGENTS.md`                                            |
| [x]      | `AGENTS.md` #4                       | Keyboard                                                          | `docs/agents/interface.md` (`root-04`)                 |
| [x]      | `AGENTS.md` #5                       | Root owns main around Outlet and the non-embed footer             | `docs/agents/interface.md` (`root-05`)                 |
| [x]      | `AGENTS.md` #6                       | Content pages use PageHeading.                                    | `docs/agents/interface.md` (`root-06`)                 |
| [x]      | `AGENTS.md` #7                       | Radar data                                                        | `docs/agents/database.md` (`root-07`)                  |
| [x]      | `AGENTS.md` #8                       | Item writes only via `radar_mutate_item` (role/revision/reason ch | `docs/agents/database.md` (`root-08`)                  |
| [x]      | `AGENTS.md` #9                       | Technology edit entry points reuse ItemEditorModal                | `docs/agents/database.md` (`root-09`)                  |
| [x]      | `AGENTS.md` #10                      | Candidate technology permissions use server-validated capabilitie | `docs/agents/database.md` (`root-10`)                  |
| [x]      | `AGENTS.md` #11                      | Candidate ownership captures actor/date for ordinary adds, never  | `docs/agents/database.md` (`root-11`)                  |
| [x]      | `AGENTS.md` #12                      | History periods select end-date snapshots                         | `docs/agents/ai.md` (`root-12`)                        |
| [x]      | `AGENTS.md` #13                      | Store mutations use `runSave`                                     | `docs/agents/database.md` (`root-13`)                  |
| [x]      | `AGENTS.md` #14                      | Roles in `user_roles`                                             | `docs/agents/security.md` (`root-14`)                  |
| [x]      | `AGENTS.md` #15                      | `/manage`                                                         | `docs/agents/settings-appearance.md` (`root-15`)       |
| [x]      | `AGENTS.md` #16                      | Admin-only server fns use `admin-guard.ts` (`is_active_admin` + a | `docs/agents/security.md` (`root-16`)                  |
| [x]      | `AGENTS.md` #17                      | `admin_activity` is append-only, written by triggers/definer func | `docs/agents/security.md` (`root-17`)                  |
| [x]      | `AGENTS.md` #18                      | Sign-in                                                           | `docs/agents/security.md` (`root-18`)                  |
| [x]      | `AGENTS.md` #19                      | AI                                                                | `docs/agents/ai.md` (`root-19`)                        |
| [x]      | `AGENTS.md` #20                      | No secrets in DB (CHECKs)                                         | `docs/agents/ai.md` (`root-20`)                        |
| [x]      | `AGENTS.md` #21                      | AI                                                                | `docs/agents/ai.md` (`root-21`)                        |
| [x]      | `AGENTS.md` #22                      | AI spend                                                          | `docs/agents/ai.md` (`root-22`)                        |
| [x]      | `AGENTS.md` #23                      | Editions/What's New retired (→ /history)                          | `docs/agents/database.md` (`root-23`)                  |
| [x]      | `AGENTS.md` #24                      | Access grants                                                     | `docs/agents/security.md` (`root-24`)                  |
| [x]      | `AGENTS.md` #25                      | English-only UI                                                   | `docs/agents/interface.md` (`root-25`)                 |
| [x]      | `AGENTS.md` #26                      | Requests                                                          | `docs/agents/requests-committee.md` (`root-26`)        |
| [x]      | `AGENTS.md` #27                      | R11                                                               | `docs/agents/security.md` (`root-27`)                  |
| [x]      | `AGENTS.md` #28                      | Assessments                                                       | `docs/agents/requests-committee.md` (`root-28`)        |
| [x]      | `AGENTS.md` #29                      | Stewardship/reviews                                               | `docs/agents/database.md` (`root-29`)                  |
| [x]      | `AGENTS.md` #30                      | Notifications                                                     | `docs/agents/integrations.md` (`root-30`)              |
| [x]      | `AGENTS.md` #31                      | Analytics                                                         | `docs/agents/integrations.md` (`root-31`)              |
| [x]      | `AGENTS.md` #32                      | Integrations/ADR                                                  | `docs/agents/integrations.md` (`root-32`)              |
| [x]      | `AGENTS.md` #33                      | Webhooks                                                          | `docs/agents/integrations.md` (`root-33`)              |
| [x]      | `AGENTS.md` #34                      | APIs read public data                                             | `docs/agents/integrations.md` (`root-34`)              |
| [x]      | `AGENTS.md` #35                      | Visitors read settings only via `radar_config_public()` (display  | `docs/agents/database.md` (`root-35`)                  |
| [x]      | `AGENTS.md` #36                      | CSP                                                               | `docs/agents/security.md` (`root-36`)                  |
| [x]      | `AGENTS.md` #37                      | PermissionMatrix = role reference (grid                           | `docs/agents/settings-appearance.md` (`root-37`)       |
| [x]      | `AGENTS.md` #38                      | Dep audit                                                         | `docs/agents/integrations.md` (`root-38`)              |
| [x]      | `AGENTS.md` #39                      | E2E security                                                      | `docs/agents/testing.md` (`root-39`)                   |
| [x]      | `AGENTS.md` #40                      | Tests                                                             | `docs/agents/testing.md` (`root-40`)                   |
| [x]      | `AGENTS.md` #41                      | Settings reports share filtered/selected data and admin/MFA/audit | `docs/agents/settings-appearance.md` (`root-41`)       |
| [x]      | `AGENTS.md` #42                      | Rate limits                                                       | `docs/agents/security.md` (`root-42`)                  |
| [x]      | `AGENTS.md` #43                      | Feature reads                                                     | `docs/agents/features.md` (`root-43`)                  |
| [x]      | `AGENTS.md` #44                      | Embed reads public data (`public-read.ts`)                        | `docs/agents/database.md` (`root-44`)                  |
| [x]      | `AGENTS.md` #45                      | Bulk Manage moves keep MFA/canEdit gates, sequential upserts with | `docs/agents/settings-appearance.md` (`root-45`)       |
| [x]      | `AGENTS.md` #46                      | Weekly summary                                                    | `docs/agents/integrations.md` (`root-46`)              |
| [x]      | `AGENTS.md` #47                      | Admin `settings.navMenu` uses tested `nav-menu.ts`                | `docs/agents/settings-appearance.md` (`root-47`)       |
| [x]      | `AGENTS.md` #48                      | Credentials                                                       | `docs/agents/security.md` (`root-48`)                  |
| [x]      | `AGENTS.md` #49                      | ADR                                                               | `docs/agents/integrations.md` (`root-49`)              |
| [x]      | `AGENTS.md` #50                      | Assistant history                                                 | `docs/agents/ai.md` (`root-50`)                        |
| [x]      | `AGENTS.md` #51                      | Legacy browser data download-only                                 | `docs/agents/interface.md` (`root-51`)                 |
| [x]      | `AGENTS.md` #52                      | Recovery                                                          | `docs/agents/security.md` (`root-52`)                  |
| [x]      | `AGENTS.md` #53                      | Register new pages, server functions, APIs/jobs in `features.ts`  | `docs/agents/features.md` (`root-53`)                  |
| [x]      | `AGENTS.md` #54                      | Committee                                                         | `docs/agents/requests-committee.md` (`root-54`)        |
| [x]      | `AGENTS.md` #55                      | Monitoring                                                        | `docs/agents/security.md` (`root-55`)                  |
| [x]      | `AGENTS.md` #56                      | Appearance groups themes/styles by type on one SiteLook draft. Ra | `docs/agents/settings-appearance.md` (`root-56`)       |
| [x]      | `AGENTS.md` #57                      | Staged DB changes awaiting approval live in `supabase/pending/` ( | `docs/agents/database.md` (`root-57`)                  |
| [x]      | `AGENTS.md` #58                      | Account switches fence role reads and drop account-keyed Query ca | `docs/agents/database.md` (`root-58`)                  |
| [x]      | `AGENTS.md` #59                      | Lint fails on unused imports/variables (`_` prefix ok)            | `docs/agents/testing.md` (`root-59`)                   |
| [x]      | `AGENTS.md` #60                      | Data cleanup runs only via dry-run-default `scripts/data-cleanup- | `docs/agents/database.md` (`root-60`)                  |
| [x]      | `src/components/AGENTS.md` #1        | Item details                                                      | `docs/agents/interface.md` (`components-01`)           |
| [x]      | `src/components/AGENTS.md` #2        | Site colour palettes and fonts are listed in `lib/site-look.ts` a | `docs/agents/settings-appearance.md` (`components-02`) |
| [x]      | `src/components/AGENTS.md` #3        | Dependency map uses deterministic concentric ring placement plus  | `docs/agents/radar.md` (`components-03`)               |
| [x]      | `src/components/AGENTS.md` #4        | Dependency-map labels retain a readable screen-size floor         | `docs/agents/radar.md` (`components-04`)               |
| [x]      | `src/components/AGENTS.md` #5        | Ring moves use RingMoveDialog and prepareRingMove                 | `docs/agents/radar.md` (`components-05`)               |
| [x]      | `src/components/AGENTS.md` #6        | Charts                                                            | `docs/agents/interface.md` (`components-06`)           |
| [x]      | `src/components/AGENTS.md` #7        | Reports use progressive disclosure for advanced options           | `docs/agents/interface.md` (`components-07`)           |
| [x]      | `src/components/AGENTS.md` #8        | Radar styles                                                      | `docs/agents/radar.md` (`components-08`)               |
| [x]      | `src/components/AGENTS.md` #9        | SiteHeader layout                                                 | `docs/agents/interface.md` (`components-09`)           |
| [x]      | `src/components/AGENTS.md` #10       | Active Appearance controls edit only the saved site look through  | `docs/agents/settings-appearance.md` (`components-10`) |
| [x]      | `src/components/AGENTS.md` #11       | Analyze pages (/ai-suggest, /trends, /history, /timeline, /compar | `docs/agents/interface.md` (`components-11`)           |
| [x]      | `src/components/AGENTS.md` #12       | Signature design themes                                           | `docs/agents/radar.md` (`components-12`)               |
| [x]      | `src/components/AGENTS.md` #13       | Radar style renderers that need named components or hooks keep th | `docs/agents/radar.md` (`components-13`)               |
| [x]      | `src/components/AGENTS.md` #14       | Signature stages drop backdrop blur over animated scenes (radar c | `docs/agents/radar.md` (`components-14`)               |
| [x]      | `src/components/AGENTS.md` #15       | Home radar width comes from `useFitRadarWidth` (tested `fitRadarH | `docs/agents/radar.md` (`components-15`)               |
| [x]      | `src/components/AGENTS.md` #16       | Archy loads its custom element through the browser-only `archy-vi | `docs/agents/ai.md` (`components-16`)                  |
| [x]      | `src/components/manage/AGENTS.md` #1 | Settings (`/manage`) is one `ManageShell`                         | `docs/agents/settings-appearance.md` (`manage-01`)     |
| [x]      | `src/components/manage/AGENTS.md` #2 | New section UI uses `settings-ui.tsx` (SettingsCard/SettingRow, c | `docs/agents/settings-appearance.md` (`manage-02`)     |
| [x]      | `src/components/manage/AGENTS.md` #3 | Settings style follows saved settings.settingsStyle, with a rever | `docs/agents/settings-appearance.md` (`manage-03`)     |
| [x]      | `src/components/manage/AGENTS.md` #4 | Sections, groups, legacy ids, keywords and role visibility live o | `docs/agents/settings-appearance.md` (`manage-04`)     |
| [x]      | `src/components/manage/AGENTS.md` #5 | Old routes that duplicated a section (e.g. /manage/integrations)  | `docs/agents/settings-appearance.md` (`manage-05`)     |
| [x]      | `src/components/manage/AGENTS.md` #6 | Draft forms register through `useUnsavedForm`                     | `docs/agents/settings-appearance.md` (`manage-06`)     |
| [x]      | `src/components/manage/AGENTS.md` #7 | Appearance remains one section (`components/appearance/`) with ad | `docs/agents/settings-appearance.md` (`manage-07`)     |
| [x]      | `src/components/manage/AGENTS.md` #8 | Settings search uses the shared combobox                          | `docs/agents/settings-appearance.md` (`manage-08`)     |
| [x]      | `src/components/manage/AGENTS.md` #9 | Shared saves report each labelled form outcome sequentially and n | `docs/agents/settings-appearance.md` (`manage-09`)     |
| [x]      | `src/lib/AGENTS.md` #1               | IP parsing/SSRF classification only via `ip-address.ts` (strict p | `docs/agents/security.md` (`lib-01`)                   |
| [x]      | `src/lib/AGENTS.md` #2               | Outbound HTTP uses `http-guard.ts` (end-to-end deadlines, capped  | `docs/agents/security.md` (`lib-02`)                   |
| [x]      | `src/lib/AGENTS.md` #3               | Item field limits, formula neutralization, link rules and the saf | `docs/agents/database.md` (`lib-03`)                   |
| [x]      | `src/lib/AGENTS.md` #4               | Spreadsheet parsing stays on the main thread by decision (Nov 202 | `docs/agents/database.md` (`lib-04`)                   |
| [x]      | `src/lib/AGENTS.md` #5               | Security audit (`/security`)                                      | `docs/agents/security.md` (`lib-05`)                   |
| [x]      | `src/lib/AGENTS.md` #6               | AI financial analytics use the existing usage ledger and holds    | `docs/agents/ai.md` (`lib-06`)                         |
| [x]      | `src/lib/AGENTS.md` #7               | AI Suggest CSV/Excel share `suggestionsTable`                     | `docs/agents/ai.md` (`lib-07`)                         |
| [x]      | `src/lib/AGENTS.md` #8               | AI Suggest initial reads start from its authenticated loader into | `docs/agents/ai.md` (`lib-08`)                         |
| [x]      | `src/lib/AGENTS.md` #9               | Feature Settings uses installed registry keys for readiness and ` | `docs/agents/features.md` (`lib-09`)                   |
| [x]      | `src/lib/AGENTS.md` #10              | Menu relocation in `nav-menu.ts` preserves identity/destination/r | `docs/agents/settings-appearance.md` (`lib-10`)        |
| [x]      | `src/lib/AGENTS.md` #11              | Manage entry visibility comes from `manageLink`/`canShowManage` ( | `docs/agents/settings-appearance.md` (`lib-11`)        |
| [x]      | `src/lib/AGENTS.md` #12              | Admin tab renaming is retired                                     | `docs/agents/settings-appearance.md` (`lib-12`)        |
| [x]      | `src/lib/AGENTS.md` #13              | Site logo                                                         | `docs/agents/settings-appearance.md` (`lib-13`)        |
| [x]      | `src/lib/AGENTS.md` #14              | Request attachments                                               | `docs/agents/requests-committee.md` (`lib-14`)         |
| [x]      | `src/lib/AGENTS.md` #15              | Sign-in & security                                                | `docs/agents/security.md` (`lib-15`)                   |
| [x]      | `src/lib/AGENTS.md` #16              | AI usage                                                          | `docs/agents/ai.md` (`lib-16`)                         |
| [x]      | `src/lib/AGENTS.md` #17              | AI suspension history                                             | `docs/agents/ai.md` (`lib-17`)                         |
| [x]      | `src/lib/AGENTS.md` #18              | Request AI opinion                                                | `docs/agents/ai.md` (`lib-18`)                         |
| [x]      | `src/lib/AGENTS.md` #19              | Single AI model                                                   | `docs/agents/ai.md` (`lib-19`)                         |
| [x]      | `src/lib/AGENTS.md` #20              | Demo data                                                         | `docs/agents/database.md` (`lib-20`)                   |
| [x]      | `src/lib/AGENTS.md` #21              | /compare links carry ids only                                     | `docs/agents/database.md` (`lib-21`)                   |
| [x]      | `src/lib/AGENTS.md` #22              | Committee summary                                                 | `docs/agents/requests-committee.md` (`lib-22`)         |
| [x]      | `src/lib/AGENTS.md` #23              | Request committee progress (`committee` on listed requests        | `docs/agents/requests-committee.md` (`lib-23`)         |
| [x]      | `src/lib/AGENTS.md` #24              | Credential service reconciliation                                 | `docs/agents/security.md` (`lib-24`)                   |

## Archival decisions

- Moved 13 completed preparation/verification/rollback notes, 15 historical approved plans and 3 draft plan-archive files; full one-line index with former paths is in docs/archive/README.md.
- Retained active R01 operator procedure, R03 identity rollout, R04 installation readiness, R05 security-settings handoff, R23 repository readiness, AI trends/request/technology readiness and weekly digest rollout: these still record unresolved operational gates. Historical verification files retain their limitations and must not be treated as completed hosted acceptance.
- Kept all requested operational documents in docs/: OPERATIONS, DEPLOYMENT, SECURITY-AUDIT, DATA-CLEANUP, OUTBOUND-HTTP, E2E-SECURITY, DEPENDENCY-AUDIT, DEPENDENCY-MONITORING, HOME-BUILDER and REVIEW-2026-11-10.
- Updated explicit links in roadmap and archived AI Suggest/feature-controls verification. No tests imported a relocated document. Archive relative links and original rule preservation are checked before commit.

## Verification

- `bun run lint`: PASS, exit 0 in **12.94 seconds** end-to-end (cached ESLint then `prettier --check .`); formatting passes repository-wide with zero errors.
- `bun run typecheck`: PASS.
- `bun run test:unit`: **1,436 PASS, 0 FAIL** (1,358 in 164 shared files plus 78 in the isolated AI module).
- Focused tooling/CI regression tests: **6 PASS, 0 FAIL**, included in the full total.
- Preservation check: all **109** original bullets occur exactly once in their assigned rule location; all four indexes meet their line limits; 31 archive files and index links exist, and no stale moved-path references remain outside the archive's former-path index.
- Automatic preview diagnostics: build OK. No database/browser acceptance run needed: this batch changes tooling/docs and formatting only, not product behavior. Hosted CI execution was not run; local equivalents passed.
- Existing seven non-blocking ESLint warnings are unchanged; no lint/security rule weakened.
