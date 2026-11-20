# About Technology Radar

## What will change

- Add **About** to Help on desktop and mobile. It opens a compact, accessible dialog, not a separate full page.
- Show the current app name and logo, version, developer information and a short list of recent updates.
- Add an **About this application** editor in Settings → Branding & theme with version, developers and one update per line. Reuse the existing logo controls and Save/Discard safeguards.
- Leave the version unset until supplied, rather than invent a release number. Default developer names come from existing attribution; initial updates describe existing functionality.

## Technical details

- Store public About text under `settings.about`; reuse existing admin/MFA/CAS-protected persistence. Render plain text only and bound field sizes.
- Prepare a forward SQL change in `supabase/pending/` to expose only the three public About fields through the existing allowlist; no new table or read endpoint.
- Do not apply any live database change, save actual settings, or publish. Custom About content will reach guests only after separate approval to apply that SQL change; the dialog can show safe defaults meanwhile.

## Verification

- Focused tests for About input normalization and settings-field preservation.
- Browser checks for Help → About on desktop/mobile, light/dark and keyboard closing; admin edit/preview/Discard without saving live settings.
- Check preview diagnostics and report any unverified persistence or activation.
