# Feature and menu controls — 2026-11-06

## Scope and result

- Cancelled separate Demo environment preparation removed (`docs/DEMO-ENVIRONMENT-PLAN.md`). It had no runtime implementation, external project, domain or accounts. Demo snapshots and Settings import remain intact.
- Current registry: **56 capabilities: 48 switchable, 8 always-on**. Added Demo snapshots/import and explicit always-on Settings/menu, identity/security and Help entries. Existing keys retain compatibility.
- Feature Settings reads installed registry keys via an authenticated active-admin server function. Missing keys show **Pending activation**, with disabled switches. No fake successful save for uninstalled keys.
- Availability impact includes recursive parents, alternative dependencies and guest/viewer/editor/admin audiences. No automatic silent modification of other keys when disabling a feature. Group switches remain explicit bulk staging; changes require review and a five-character reason.
- Menu editor keeps one visible English name (legacy label field mirrors it), allows all current allowlisted destinations including disabled ones, adds relocation and per-role preview, retains ordering/add/edit/delete/default/undo. Empty source groups are removed by relocation. Unique IDs, group limits, HTTPS without credentials and parent+child audiences are tested. Settings entry is fixed outside editable navigation.
- AI Suggest report CSV/Excel respects Reports; Print/PDF respects its separate switch; Run now respects Monthly AI review; approving into Requests respects Requests. Server approval functions now additionally guard Requests.

## Coverage inventory

| Group        | Capabilities                                                                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Explore      | Radar (core), technology details (core), technologies list, sections, quick finder, compare, package inspector, follows/notifications, discussion, team usage/Hold report, saved views |
| History      | History, timeline, decision citations, trends                                                                                                                                          |
| Governance   | Requests, assessments, reviews/workspace, dashboard, dependency map, governance center (core), governance committee                                                                    |
| AI           | AI shared service, insights, technology trends, assistant, AI Suggest, monthly review, monthly email, classification/request advice                                                    |
| Content      | Excel import, Demo data, Git sync controls, reports/activity, appearance (core), backups (core), Settings/menu administration (core)                                                   |
| Integrations | Public API, public export/feed, embed, integration center, webhooks, ADR viewer                                                                                                        |
| Identity     | Security audit view, error/service monitoring, dependency monitoring, identity/security protection (core), SSO, API keys, weekly digest                                                |
| Extras       | Help (core), QR, Print/PDF, intro video, help booklet, visitor analytics                                                                                                               |

Existing route ownership unit test checks all content/API/job paths with intentional exceptions for layouts, unavailable screen, security CSP reporting, sitemap and retired redirects. Public API wildcard covers its versioned endpoints. Job handlers separately check their switches. Component-only gates remain in header/search/share/print/detail/report/dashboard/settings views. Server-function metadata does not itself enforce access: existing middleware/RPC/write rules remain authoritative. No global automatic guard replaces authorization.

### Genuine prerequisites retained

- AI children require AI; technology trends also require Trends.
- Saved views require Dashboard; weekly digest requires Follows.
- API keys need Public API **or** Git sync.
- Monthly email requires Monthly AI review. Its sender/recipient/approval holds remain unchanged.
- Request approval is a specific AI Suggest action prerequisite, not a dependency for reading/exporting/dismissing suggestions.

Core availability, authentication, authorization, MFA, CSP and immutable logs are not switchable security mechanisms. Disabling a security _view_ does not disable underlying protection.

## Database changes — installed on production Nov 6 2026 as migration 0077 (rollback: docs/archive/FEATURE-CONTROLS-ROLLBACK.md)

`supabase/tests/feature-controls-rehearsal.sql`:

- Reconciles all 56 definitions/defaults/prerequisites, including missing default-off monthly email and Demo key; leaves existing flag values and user data untouched.
- Corrects default projection so default-off keys remain false rather than a blanket true.
- Moves individual suggestion decision gate from monthly generation to AI Suggest, preserving active-admin-only authorization and grants. This lets admins review retained suggestions after automatic/manual generation is stopped.
- Gates Demo snapshot build/capture and snapshot SELECT with `demo_data`; preserves active-admin checks and all existing snapshots.

The file is a standalone local rehearsal, not a migration-journal entry. **Production approval is still required** before applying these changes. Current production individual decisions still depend on Monthly AI review until that installation. Publishing code does not install SQL. Generic radar import remains its existing protected Excel/import operation; no Demo-only bypass added.

## Verification

- 65 focused menu/impact unit cases passed, including parent-group audience restriction.
- Final full unit runner: 987 ordinary + 78 separate-process cases passed, no failures.
- Six dedicated disposable DB cases passed: complete registry parity, off/on for all 48 switches, retained data/core/unrelated access, retained-suggestion decisions with monthly generation off, direct AI Suggest-off refusal, Demo capture/read refusal and editor decision refusal.
- 23 existing switch/permission DB cases passed, including editor/guest/MFA/audit/history/data retention and saved-view gates.
- Persistent browser acceptance (`feature-controls-browser.db.test.ts`, `scripts/feature-controls-browser.py`): synthetic admin 1280×1800 and 390×844 add/move/save/reload/delete menu entries; disable/save/reload/restore Compare; SQL read-back and unrelated radar/AI access; viewer cannot access Settings. No page errors or horizontal overflow. Screenshots inspected.
- Existing loading-performance browser acceptance passed again: admin/editor Excel, fixed wait, one item/config request each starting 1–3 ms apart, viewer/guest/MFA refusal preserved.
- Edited-file lint clean; automatic preview build OK; migration check remains 77.

No hosted SQL, data/config changes, publication, paid AI, mail or notification delivery occurred. Browser fixture uses real local SQL with local PostgREST representations for UPDATE acknowledgements and UUID arrays; it cannot contact hosted backends.
