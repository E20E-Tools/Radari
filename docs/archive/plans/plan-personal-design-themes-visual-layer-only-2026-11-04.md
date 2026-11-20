# Plan: Personal "Design Themes" (visual layer only)

## What users get

- A new **Design Theme / مظهر التصميم** section with 6 live preview cards: Classic (default, today's look) plus Quantum Nexus, Circuit Matrix, Holo Grid, Neural Flow (light) and Digital Twin Orbit.
- Clicking a card applies it instantly (~400ms colour fade) and remembers it for that person.
- "Enable animations / تفعيل الحركة" switch, Low / Medium / High intensity, and "Reset to Classic".
- Each theme restyles the whole app (background, header, cards, tables, buttons, inputs, badges, tabs, dialogs, toasts, charts, scrollbars, focus rings) and the radar (quadrant colours, ring lines, blips; Digital Twin Orbit adds a slow sweep line).
- Each theme has its own animated background (constellation network, circuit traces, perspective grid, neural streams with Digital Core, layered architecture stack) behind content, click-through, paused when the tab is hidden, off with reduced-motion.

## Assumptions (please correct if wrong)

1. **Where the selector lives:** the Settings page (`/manage`) is admin-only today. To keep permissions unchanged, the section goes there in the existing Appearance tab, and I also add a small "Design theme" entry to the existing header theme menu so every visitor and signed-in user can pick one for themselves. Say if you want it only on /manage.
2. **Saved where:** there is no per-user preferences table, so the choice is saved in the browser (localStorage). No database change. It is personal and does not change the site-wide admin colour theme (Classic / E20E Hub etc.), which keeps working exactly as today when "Classic" is picked.
3. **Labels:** the app is English-only by rule; I'll show the bilingual labels you specified (EN / AR) only in this section, and themes work in RTL layouts.
4. Fonts loaded only for the active theme (Space Grotesk, Orbitron, Sora, JetBrains Mono, IBM Plex Sans Arabic).

## Technical details

- `src/lib/design-theme.ts`: theme registry (ids, names, descriptions, palettes, chart colours, fonts, radius, glow), localStorage read/write, tested.
- Inline pre-hydration script in `__root.tsx` head (with the existing CSP nonce) sets `data-design-theme`, `data-motion`, `data-motion-level` on `<html>` before paint -> no flash.
- `src/styles/design-themes.css` (imported from styles.css): per-theme token overrides under `html[data-design-theme="..."]` for both light and dark, plus card/HUD/holo-border/glass utilities, scrollbars, focus rings, scanlines, title cursor; `transition` on colour tokens for the 400ms fade; `prefers-reduced-motion` disables effects.
- `src/components/design/DesignBackground.tsx`: one fixed, `pointer-events:none`, `aria-hidden` canvas layer; per-theme renderers in `src/components/design/renderers/*.ts`; requestAnimationFrame, DPR-aware, capped counts by intensity, paused on `visibilitychange`, cleaned up on unmount; content contrast kept by a token-based scrim.
- Radar: `RadarChart.tsx` reads quadrant/ring/blip colours from CSS variables when a design theme is active (Classic path unchanged); optional sweep element for Digital Twin Orbit.
- `src/components/DesignThemeSection.tsx`: preview grid (mini canvas thumbnails, sample card/button/bars), toggle, slider, reset; mounted in `AppearanceSection` and the header menu.
- Tests: registry/storage unit test (default Classic, invalid stored value falls back to Classic, intensity clamps). Browser check: radar, item details, /manage, a dialog and a table in each theme, LTR + RTL, phone width.
- No database, permission, route or data changes. Nothing published.
