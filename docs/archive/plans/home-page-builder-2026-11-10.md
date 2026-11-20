# Home Page Builder

## Result

Add **Settings → Appearance → Home page**, an admin-only visual editor with Entry, Welcome and Radar tabs. Keep the existing header/footer settings and provide shortcuts to them.

## Implementation

1. Define a bounded, versioned 12-column block model, strict shared validator, default layouts and published-only projection. Preserve today's exact rendering when no valid layout has been published.
2. Wrap existing home elements without changing authentication, guest access, radar interactions, data sources or permissions. Add the requested safe custom block types, bilingual content fields, token/light-dark colours and allowlisted fonts.
3. Build the three-pane editor with @dnd-kit reorder and canvas drag, resize/span controls, keyboard alternatives, mobile list/properties mode, device/theme/direction previews, undo/redo, add/remove/restore and style/content controls.
4. Add Save draft, Publish, typed Reset, import/export and the last 20 published versions, with protected server operations, per-key queued CAS saves, audit records and unsaved-leave protection.
5. Stage additive SQL in `supabase/pending/` for database validation, protected writes, feature registration and published-only public projection. **Do not apply it to the shared backend.** Saving/publishing remains explicitly pending activation until approved.
6. Run unit/security regressions and disposable-database/browser checks for editing, publish/restore/reset and the responsive home screens. Document results and remaining approval needs.

## Safety and assumptions

- Publish in the builder means publishing a layout, not deploying app code. Tests that publish layouts must use an isolated backend only.
- No live settings saves, hosted migrations, technology changes, email or deployment.
- Built-ins retain identity; removal goes to a tray. Critical visibility changes require confirmation; sign-in always remains reachable.
- Optional Arabic content is supported by the layout model; the site's existing English-only policy is unchanged.
- Font and image restrictions reuse existing themes and private branding storage; CSP remains untouched.

## Technical details

Integrate into the existing lazy ManageShell and unsaved-form guard. Store `homeLayout` separately in `radar_config`; expose only validated published layout, never draft/history. Database enforcement must cover direct RPC/table-write bypasses, not just the editor. Keep default rendering as the original JSX path until a valid published layout exists.
