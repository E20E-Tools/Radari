# Bilingual confirmations and accessibility review

## Completed

- English/Arabic confirmation copy names the action, affected account/key/channel/data, impact and cancellation outcome.
- Replacement/restoration retains preview counts and the exact typed operation token. Backup restoration warnings explain that settings are also replaced.
- Required decision/ring-move reasons and server authorization are unchanged.
- Chart markers expose technology name, ring, quadrant and status; ring controls include visible counts. Duplicate pointer hit regions and decorative SVG content do not create extra spoken controls.
- Trend chart data has equivalent screen-reader tables/history; bulk results announce concise success/failure counts without reading all failure details automatically.
- Shared dialog close labels are localized; command dialogs have names/descriptions. Technology detail descriptions are associated, and closing returns focus to the invoking marker.
- Registered-account search/email/role inputs and row action buttons have explicit contextual names; account/backup notices have status semantics.

## Verification

- 30 non-mutating regression tests passed, including exact typed-token acceptance, preview cancellation, typed cancellation, and rejection of a different operation in both languages.
- Signed-in administrator browser checks: chart Enter opens detail; Escape closes and restores focus in English and Arabic.
- 14 axe WCAG A/AA scans passed: Technologies, What's New, Manage, Trends, Dashboard, Accounts and detail dialog in both languages.
- Each of five page routes has one main landmark and one h1. Chart tree exposes 13 technology markers, four rings and four quadrants, without duplicate quadrant hit controls.
- Account suspension confirmations opened and canceled in both languages. No account edits or radar/settings mutations performed.
- Loaded English/Arabic mobile radar checked at 390px without horizontal overflow or page errors.
- Edited-file lint and latest automatic build passed.

## Remaining limitations

- Browser accessibility-tree and keyboard checks are not actual spoken-output testing with NVDA, JAWS or VoiceOver. Those desktop/mobile screen readers are unavailable here; pronunciation, verbosity and rotor behavior require a manual check on those devices.
- Backup UI is behind the intentionally hidden Publishing section. It was not restored to navigation; typed safeguards were regression-tested, not exercised through an exposed backup page.
- The legacy browser-data import is non-atomic; its warning now accurately says partial changes are possible. Mutation behavior was not changed or executed.
- No new accounts, database migrations, navigation changes, theme changes or publishing.

## Follow-up radar review — 22 October 2026

The Accessibility Review workflow found no critical automated findings. Remaining warning-level issues were corrected: English Overview/Rationale headings and fallback content now carry English language attributes while translated paragraphs retain Arabic; the filter group and results landmark have names; ring/quadrant list results update a polite status region. The list close button has a contextual name and an adequate touch target.

Verified against the signed-in preview in both languages:

- Four fresh WCAG A/AA/2.1 axe scans: radar and open technology dialog, all passed.
- 21 exposed chart controls (four rings, four quadrants, 13 technologies); no focusable controls beneath aria-hidden.
- Space activates ring results and technology details. Named result panel and its status text reflect five Adopt technologies.
- Search reports zero results for an unmatched query and one for Docker, then restores all 13 when cleared.
- Ten consecutive Tab presses and Shift+Tab remain within the dialog; Escape returns focus to the invoking marker.
- English headings and English/Arabic description/rationale paragraphs have correct language attributes.
- No runtime errors; 22 regression tests, edited-file lint and automatic build passed.

### Manual spoken-output acceptance still required

Actual NVDA/JAWS/VoiceOver sessions cannot run in this Linux headless-browser sandbox. These results establish browser semantics and keyboard operation, not speech output certification.

On Windows with NVDA, or macOS/iOS with VoiceOver, repeat in English and Arabic:

1. Open the radar, navigate landmarks, and find the named filters and Radar group.
2. Read each ring/quadrant once, then a technology; confirm its name, ring, quadrant and status are spoken without duplicate controls.
3. Search for Docker and an unmatched phrase; confirm result counts are announced politely without interrupting typing.
4. Activate Adopt; find the named results panel and close control.
5. Activate a technology; confirm dialog title/description, switch between English headings and Arabic paragraphs, and check pronunciation.
6. Tab forward/backward within the dialog, close with Escape, and confirm focus returns to its marker.

No navigation, theme, stored account, radar or configuration changes; not published. The focused follow-up blocks analytics submission in its test browser to avoid recording those visits.
