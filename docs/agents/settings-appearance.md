# Settings Appearance — agent rules

## root-02

- Home/style: docs/HOME-BUILDER.md.

## root-15

- `/manage`: Settings shell (manage/AGENTS.md); credit-spending server functions check `has_role`; /manage/governance uses admin-only DB functions with four-eyes `admin_change_review`.

## root-37

- PermissionMatrix = role reference (grid: `components/permissions/`); guest-entry settings gate the home welcome experience only so public sharing stays intact.

## root-41

- Settings reports share filtered/selected data and admin/MFA/audit gates; wide print tables use labelled records for readability. Governance keeps its URL/gates.

## root-45

- Bulk Manage moves keep MFA/canEdit gates, sequential upserts with shared reason; QA must cancel, never mutate radar rows.

## root-47

- Admin `settings.navMenu` uses tested `nav-menu.ts`: fixed pages, https external links, one group level, per-role display; invalid saves use defaults. Manage stays fixed for admins; access checks unchanged.

## root-56

- Appearance groups themes/styles by type on one SiteLook draft. RadarColorTheme applies saved design/palette/font; only the header light/night switch allows a local mode override without site writes. Other personal controls stay unmounted.

## lib-10

- Menu relocation in `nav-menu.ts` preserves identity/destination/roles and prunes empty source groups; group and child audiences both constrain visibility, which never grants access. Settings remains outside editable navigation to prevent admin lockout.

## lib-11

- Manage entry visibility comes from `manageLink`/`canShowManage` (header, mobile sheet, palette); navigation only, route/server gates unchanged. A page-level MFA pass sets `MfaVerifiedContext` so nested `AdminMfaRequired` sections never prompt twice.

## lib-12

- Admin tab renaming is retired; `adminTabLabels` stays an ignored optional settings field for stored-data compatibility. Legacy design preferences remain parseable but startup follows saved site appearance; `unified-appearance.ts` determines the existing palette's mode without browser overrides.

## lib-13

- Site logo: private `branding` bucket (active-admin writes), served same-origin by `/brand/$file` (strict name/type, immutable cache, own CSP); `settings.logo` allowed forms live in `brand-logo.ts` and DB `radar_logo_valid` (trigger + `radar_config_public`) — change both together. Uploads are redrawn client-side (`logo-resize.ts`, 640 px PNG/WebP, strips EXIF); unsaved uploads are deleted on replace/remove/discard (`unsavedUpload`); `/brand/` logic lives in `brand-serve.ts` (misses: 60 s cache, debug log).

## components-02

- Site colour palettes and fonts are listed in `lib/site-look.ts` and picked in `appearance/site-parts.tsx` (root data attrs + tokens); QuadrantsEditor owns layout+quadrant edits (one draft/Save); print waits for fonts.

## manage-01

- Settings (`/manage`) is one `ManageShell`: landing page of group cards (no `section` → landing, admins also see the attention overview), global settings search (`/`, sections + `SETTING_INDEX` entries that jump to section/tab/anchor), fixed grouped sidebar (native dropdown under 1024px), breadcrumbs, URL `?section=&tab=` as the only navigation state, one lazily loaded section at a time. Why: a single findable home instead of tab grids plus duplicate routes.

## manage-01b

- Five groups (Site, Radar content, People & access, Workflow, AI integrations & system) and fourteen sections (rebuilt 1 Dec 2026). Related screens are one section with tabs (Site look, Users & teams, Committee & compliance, AI, Notifications & email, System health, Activity & reports); each tab has its own visibility in the registry and keeps its original component and gates. The landing page shows the attention overview first, then quick access (pins + recent), then group cards that list each merged section's parts. Sidebar group labels are sentence case and pin stars show on hover/focus unless pinned. Why: one home per task, fewer places to look, and old names still findable.
- Old section ids and moved tabs map in `LEGACY_SECTIONS` / `LEGACY_TABS` (`resolveTarget`); the shell rewrites the URL. Personal email choices live on the Notifications page; Settings → My notifications shows only while that page (follows) is off. Section headers show the feature switch behind the section or open tab (status + link to its switch). Why: bookmarks keep working and switches stay in one audited place.

## manage-02

- New section UI uses `settings-ui.tsx` (SettingsCard/SettingRow, collapsible AdvancedSettings, DangerZone at the bottom) so layouts stay identical; hide controls a role cannot use rather than disabling them.

## manage-03

- Settings style follows saved settings.settingsStyle, with a reversible Appearance draft preview; Save/Discard uses SiteLook. Browser-specific overrides stay inactive so accounts share the saved Settings look.

## manage-04

- Sections, groups, legacy ids, keywords and role visibility live only in `src/lib/manage-sections.ts` (tested); visibility is navigation only — every section keeps its own role/MFA/feature/server/database gates.

## manage-05

- Old routes that duplicated a section (e.g. /manage/integrations) redirect into the shell rather than rendering their own copy.

## manage-06

- Draft forms register through `useUnsavedForm`; the shell owns Save/Discard (one sticky bottom bar; header status only, state from `saveControlsState`) and the leave guard. Reset-to-default only changes the draft and applies on Save.

## manage-07

- Page layouts (`settings.techPageLayout`, `settings.govcomLayout`) are site-wide Appearance choices saved with the same SiteLook write; allowed values live in `lib/page-layouts.ts` and the public projection (migration 0138) — change both together (page-layouts.test.ts checks). GovCom layouts change the shell navigation and the Overview only; other tabs are shared.
- Appearance remains one section (`components/appearance/`) with admin site colour/font/radar/detail controls (`useSiteLook`, one settings write via `lib/site-look.ts`), all marked Everyone; site name/logo/footer/About live only in General → Branding & About. Browser-specific controls are unmounted and header Appearance shortcuts are admin-only (components-10 merged here). Why: one saved look applies across all audiences without duplicate controls or browser-specific divergence.

## manage-08

- Settings search uses the shared combobox; browser recent history is filtered through visible sections and capped at four. SectionBoundary wraps lazy sections/overview; Retry reloads the current URL to clear rejected module cache. Why: keyboard access, audience-safe history and genuine recovery without new network reads for landing facts.

## manage-10

- Component map (System health → Component map) reads only `virtual:code-map`, built by `scripts/code-map.ts` at build time and imported only by `code-map.server.ts` through the admin `getCodeMap`; the plugin refuses the client build and `scripts/code-map.test.ts` checks the map holds paths/names only. Why: a private repository's file layout is admin information, and the deployed app has no source to analyse at request time.
- Component map views and checks (`CodeMapViews.tsx`, layouts in `lib/code-map-views.ts`) use only the map's paths, kinds, line counts and links; layouts are deterministic (no random seeds or animation) and every SVG picture is `aria-hidden` with the same facts in a table or list (Matrix and Tree are HTML). The UI gate switches through every view. Why: views stay stable in the gate and never need source data.
- The daily `component-map.yml` workflow only reads: it reports changes and keeps the map as an artifact, and never commits, opens PRs or deploys (tested in `scripts/code-map.test.ts`). Why: every merge deploys production and needs the owner, so a scheduled job must not create changes.

## manage-09

- Shared saves report each labelled form outcome sequentially and never discard failures. Why: partial success must remain visible and retryable.
- Shell visibility memoization depends on feature flags/role, not the freshly allocated useFeatures wrapper. Why: recent-history state updates otherwise create an effect/render loop.
- Settings pins are per-account browser shortcuts in `settings-session.ts`, stored as validated registry ids; only pins the person can currently open count toward the fixed maximum, and at the limit a new pin is refused with visible feedback, never evicting an existing pin. Pins hidden by a role/feature change are kept, shown only as a count (never names) and return when access does. When they return the shortcut list may exceed the maximum; nothing is evicted and the limit applies only to adding. Pins are filtered by currently visible sections on every render and stay outside `UnsavedContext`; the limit toast sits at the top so it never covers the Save/Discard bar. Why: personal shortcuts must never grant access, lose user choices silently, block on controls the person cannot see, or create drafts.

## tayfi-01

- Tayfi is the product identity for every colour theme (owner decision 2026-12-04): `styles/hub-workspace.css` sets layout, surfaces, header, menus and card radius for all themes and uses tokens only; the hub theme is the Tayfi palette, defined once in `styles.css` (outranks design-theme colours via `:not(#dt)`), and `theme-contrast.test.ts` checks it. Reading columns up to `max-w-4xl` keep their width. Why: one palette source for the workspace, embed and previews, and no colour outside the contrast tests.
