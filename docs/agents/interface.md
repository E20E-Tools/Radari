# Interface — agent rules

## root-04

- Keyboard: shared Buttons, aria-pressed filters, Radix dialogs/tabs.

## root-05

- Root owns main around Outlet and the non-embed footer; pages never duplicate main/footer.

## root-06

- Content pages use PageHeading.

## root-25

- English-only UI (owner decision 2026-11-18): no language switch, always `<html lang="en" dir="ltr">`; stored or URL language values are ignored. `useI18n()` `t()`/`tx()` are English pass-through helpers; There is no `lang`/`dir` in the context; `tp()`/`pick()` only read stored [English, Arabic] content. Do not add Arabic text, `*Ar` UI, RTL variants or Arabic fonts. Arabic DB columns stay but are unused. Why: owner removed Arabic support.

## root-51

- Legacy browser data download-only; components never write radar items.

## components-01

- Item details: Radix Dialog; blips open on Enter/Space; no drag. Every detail layout follows the site theme (no forced dark). Quick panel = fixed summary order (header → what it is → ring verdict with attention chips → should I use it → at a glance → last change → actions) via `item-detail/quick-parts.tsx` (QuickBody) for all layouts; long content (guidance, AI, assessments, usage, timeline, discussion) lives on /tech/$itemId (hero: name, what it is, chips, verdict panel, actions, mini-radar; main column + sticky "At a glance" sidebar for owner/licence/security/review/links/tags; sticky nav lists only sections with content: Overview, Guidance, Usage, Governance, Discussion), which reuses useItemDetailModel for gates and lazy-loads heavy panels. Section labels are sentence case. Pure rules in `lib/tech-summary.ts`. Alternative looks (Settings › Appearance): quick panels `brief`/`dossier`/`board` (`item-detail/layouts/signature.tsx`) add their own header visuals then the same QuickBody; the full page's `settings.techPageLayout` (`classic`/`brief`/`dossier`/`board`, `lib/page-layouts.ts`) only rearranges the route's shared pieces (actions, facts, clearance, health, sections) in `tech-look/TechPageViews.tsx`, so content and gates are identical in every layout. Why: one set of gated pieces, several arrangements, no drift between layouts.

## components-06

- Charts: screen-reader tables/summaries; decorative SVG hit regions stay out of the accessibility tree.

## components-07

- Reports use progressive disclosure for advanced options; keep the preview mounted for print and Word capture even when hidden on screen.

## components-09

- SiteHeader layout: brand start, nav middle (route-active pills, mega-menus with icon/description), utilities end (quick-finder search with Ctrl K hint, Help menu, theme toggle, account avatar menu); mobile uses one sheet. Items come only from `visibleMenu` (settings.navMenu); icons/descriptions are a display map in `lib/nav-meta.ts` with fallback; retired pages are hidden at render via `stripRemovedPages`, never by editing stored menus; MenuEditor strips them the same way when loading a saved menu so it stays editable instead of falling back to the default. Header site name: phones clamp it to two lines, `sm`+ uses one line with an ellipsis, the full name stays in the link text and `title`, and the brand column is width-capped from `lg` so a long admin-set name never pushes navigation or utilities off-screen. Why: a fixed-height brand column previously cut wrapped names mid-line.

## components-11

- Analyze pages (/ai-suggest, /trends, /history, /timeline, /compare, /inspector, /dependencies) share `analyze/AnalyzePage.tsx` (header, sub-nav, KPIs, cards, FilterToolbar, empty/error/skeleton states); pure filter/period/diff/Sankey rules live in `lib/analyze.ts`. Sub-nav is display only — each route keeps its own feature/role gates.

## arabic-switch

- Retired 2026-11-18 with Arabic support; `settings.arabicEnabled`/`arabicEnabled` in the public config remain stored but unused.

## ui-z-01

- Z-index layers: 1 app shell, 10 local overlap, 20–30 sticky page bars and in-page popovers, 40 site header, Archy dock and fixed save bars, 50 Radix dialogs/menus/sheets, 60 new-version notice, 100 skip link. Pick the existing layer; `src/lib/z-index-scale.test.ts` fails on any other value. Why: overlays stack predictably without z-index escalation.
