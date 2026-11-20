# Roadmap

- [x] Batch A follow-up part 1: 0120 applied; live 24 rows/0 mismatches; owner DB 6/6; four checks 0.
- [x] Batch A follow-up part 2: central metadata suppression including reset bypasses; mocked sender 7/7, four checks 0.
- [ ] Batch A follow-up part 3: seven groups committed and checked; remaining AI budget/JSON/protection/trends, recovery/identity, requests/teams/integrations and remaining UI/API wrappers deferred at a clean checkpoint.

- [x] Owner fixes A1: CSP same-origin analytics; four checks exit 0, preview no CSP violations.
- [x] Owner fixes A2: approved sync applied as 0120; live verification and non-admin owner regression passed.
- [x] Owner fixes A3: approved 0119 applied; live catalog confirms hidden timeline default; home DB 12/12 and checks 0.
- [x] Owner fixes A4: public bounded cached health endpoint; four checks 0, ops DB 13/13, real preview HTTP 200/no-store.
- [ ] Owner fixes A5: remaining loose RPCs typed; checks + commit.
- [x] Owner fixes A6: central test-account exclusion including app-triggered Auth recovery; no delivery activated.

- [x] Improvement batch 2: evaluation reminder month-only date fix (0118) + activation (hold lifted for this reminder only); docs consolidated into CHANGELOG/OPEN-ITEMS with archive moves, agent rules trimmed, two one-off scripts archived.
- [ ] Arabic terminology alignment: the «معماري…» wordings are replaced with «البنية المؤسسية»-consistent terms (tagline, ADR records, EA team and its approval, theme names/descriptions, assistant policy text, disposable test-copy review-stage label). The live database has no such text (verified read-only), so no hosted migration is involved; the historical 0111 sample member job title is untouched per the forward-only rule.

- [x] Customer UX: account/browser-scoped Settings pins with authorization filtering, dirty-guard preservation and no eviction at the 8-pin limit (bilingual feedback).
- [x] Customer UX: explicit assistant Close versus Stop behavior and bilingual busy guidance.
- [x] Customer UX: per-account assistant storage choice keeping distinct browser-kept/session-only histories (no copy, no overwrite, locked while busy; sign-out handling unchanged); units/browser/quality/docs in docs/archive/REVIEW-2026-11-15.md.
- [x] Customer UX final review (EN/AR × phone/desktop + short phone): hidden pins no longer block new pins and are explained; pin-limit notice no longer covers Save/Discard; assistant header compacted so the question box and Send/Stop stay reachable with storage help open; visible "Stopped" note; sidebar names keep full-text tooltips. Evidence in docs/archive/REVIEW-2026-11-15.md.
- [x] Review follow-up: header site name no longer cut off (two clamped lines on phones, ellipsis + full-name tooltip on desktop, no overflow with long names); assistant Stop/error notes scoped to their storage record so switching never shows a stale note. Evidence in docs/archive/REVIEW-2026-11-15.md.
- [x] settings-browser.db.test.ts now seeds the saved site Settings style/mode by SQL and proves a retired browser-local style is ignored; unrequested assistant sign-out session deletion removed. Evidence in docs/archive/REVIEW-2026-11-15.md.
- [x] Approved Home Builder/test follow-up: isolated lifecycle, exact definer gates, partitioned default DB suite (540 pass, zero final failures/skips), quality checks and dated evidence. No hosted mutations or publishing; see docs/archive/REVIEW-2026-11-15.md.
- [x] Fresh DEEP source/security triage: explicitly skipped by the owner for the current customer-UX task; no scan retrieval or request.
- [x] Restored active Home visual/font coverage removed in 9ea6b66e: pointer order assertions, 48 pixel comparisons, four contrast checks, 20 root checks, 12 Home fonts × canvas/visitor glyph proofs and six saved font themes × two pages. Separate disposable suite exit 0; no hosted writes.

- [x] Final 15 Nov regression follow-up: Settings render loop/conflict translation, settle-once batch exceptions/attempt accounting, focused acceptance and final quality evidence. Code/disposable verification only; no hosted changes or publishing.

- [x] Improvement batch G part 1: committee quorum (auto/fixed) + majority rule tied to votes with override reason; set-up wizard, readiness guards, six sample members, self-approval off. Live 0111 applied after disposable rehearsal; meeting/agenda digests unchanged. Evidence: docs/archive/IMPROVEMENT-BATCH-G.md. No publishing.
- [ ] Improvement batch G part 2 (conflicts/recusal, circulation votes, decision register, follow-up reminders): waiting for the owner's "Continue batch G part 2".
- [ ] Improvement batch G part 3 (pre-read packs, live meeting mode, minutes, KPIs): waiting for part 2.

- [ ] Improvement batch F: request SLA targets (working days, Sun–Thu) + chips + stage tracker + My requests/queue overdue-first + admin overdue line; per-stage bilingual in-app notices; opt-in "Request updates" email (held); Microsoft Teams channels (env-secret URL, allowlist, test-before-ok, queue delivery, Adaptive Card); feature switches; units/DB/isolated browser; docs/archive/IMPROVEMENT-BATCH-F.md. No publishing.

- [x] Improvement batch C implementation: home-only tour and Help replay; monthly evaluation preview/scoped digests/opt-in email; approved 0107 applied after disposable rehearsal, existing item/config digests unchanged. 1,482 units, 11 reminder DB + 86 RLS tests, isolated guest/account/48 tour captures/Settings preview passed; full lint zero errors in 14.65s; automatic types/build passed. No publication or sending; schedule 5 created and paused. Evidence: docs/archive/IMPROVEMENT-BATCH-C.md.
- [ ] Monthly reminder activation: blocked by the standing real-test-email hold and owner approval to publish, release delivery and resume paused schedule 5; no live queue/runs/email claims.

- [x] Improvement batch B: authenticated progressive answers/settled Stop, safe citations, public-data starters/allowance and deterministic retrieval; 1,465 units passed, automatic types/build OK, full lint zero errors in 13.50s; isolated unpaid browser passed. Evidence in docs/archive/IMPROVEMENT-BATCH-B.md; no database changes or publishing.

- [x] Improvement batch A: cached ESLint + standalone Prettier/CI steps; all 109 original rules preserved in concise indexes/topic docs (23/13/11/8 lines); 31 completed notes/plans archived with references/index. Full lint PASS in 12.94s, types PASS, 1,436 units PASS; mapping/evidence in docs/archive/IMPROVEMENT-BATCH-A.md. No database changes or publishing.

- [x] External review batch 3: contained orbit rotation; 48 entry/auth/MFA design-mode-device-direction combinations and contrast records; final animated phone orbit regression passed. 27 units, 12 projection DB tests, 86 RLS tests, types/formatting passed; separate lint rules passed, combined worker timed out. Review/screenshots recorded; no hosted changes or publishing.

- [x] External review batch 2: verify greeting sizing; accessible Settings search, single save bar, partial-save reporting, recent sections, phone top link, loaded-data facts and lazy errors; prove cleanup reachability and dependencies; isolated browser, focused tests, lint/typecheck; no backend changes or publishing. 36 units, isolated browser (search/draft/recent/chunk Retry/375px + eight greeting combinations), typecheck and preview passed; full lint worker timed out, separate non-format rules and changed-file formatting passed. Removed five unreachable files and one unused package; full evidence in REVIEW batch 2.

- [x] Nov 14 external review batch 1: verify/apply owner-approved perm-table ACL hardening only; record F15 evidence; repair assistant history/rating, Archy lifecycle/voice, and sign-in; run focused units, touched DB suites, lint/typecheck and isolated browser checks. No publication or real row changes. Applied 0105 with unchanged counts/digests; 24 units, 85 RLS, F15 SQL and isolated browser passed; typecheck/preview passed. Combined lint timed out; all non-format rules and changed-file formatting passed. Hardware audio/real 3D and paid AI remain unverified; details in REVIEW F15.

- [x] Archy off/save/reload/on/save/reload and chat verified at 1280/390px using real disposable SQL, with two audit events per device and unchanged config/unrelated flags. Corrected isolated test selection and loading waits; 45 focused units and isolated browser passed. No production data changes or publishing; no application defect found.

- [x] Archy is discoverable under Features using the installed assistant switch. Desktop/393px signed-in browser verified switch/review/discard and browser-only flag off/on hides/restores mascot and chat; no settings writes or publication. Focused feature/settings tests passed.

- [x] Six Settings designs are selectable with pressed-state feedback and shared SiteLook Save/Discard. Isolated browser tested all six at 1280/390px, Discard, Save and reload; 21 unit/contrast tests, lint and preview build passed. No hosted settings writes, migrations or publishing.

- [x] Verify all 17 restored themes and six Settings previews in Appearance: replaced swatches with token-based style miniatures; signed-in browser checks at 1280/719/390px in light/dark passed, preview/reset leaves storage unchanged, no page errors or overflow. 14 focused tests passed; no settings saves or publishing.
- [x] Restore all 17 design themes and six Settings-style swatches under Appearance with reversible previews; no stored settings changes or publication.
- [x] Mission Control/shared design draft connected to Use theme and existing Save/Discard; desktop/phone browser checks passed without clicking Save; 21 focused unit tests and 2 disposable projection tests passed. No hosted writes or publishing.
- [x] Owner-approved public design projection applied byte-for-byte as 0103_design_theme_public; settings/category digests and timestamps, function owner/grants/search_path unchanged. Disposable browser Save/reload + anonymous phone read-back passed, plus 2 projection tests. No hosted settings writes or publication; shared design code remains preview-only until separately published.

- [x] Nov 13 Unified saved site appearance: ignores legacy personal theme/mode/radar/detail/Settings overrides; admin-only site appearance controls. 21 focused tests and public/admin browser comparison (fresh/legacy storage, desktop/phone) passed with identical Hub palette/font/light mode and no runtime errors. No publishing or stored settings changes.

- [x] Nov 11 Requests rebuilt from scratch (task 2 of 3): one /requests centre (My requests / New request / Review queue with counts), 3-step wizard for add/move/update/remove with radar search, auto-filled ring/quadrant, similar-request warning, autosaved draft and live validation; confirmation with next steps; unified statuses incl. Withdrawn/Applied; request page with timeline, conversation, files, withdraw/edit; review queue with saved filters, side panel, Approve/Reject/Request info/Send to committee (reason required) and radar-impact preview. Database 0097 applied. Not published.
- [x] Nov 11 Full committee browser flow on a throwaway database (`committee-flow-browser.db.test.ts`): plan, agenda, review, attendance, votes, decision, follow-up, finalize, PDF/Excel exports, apply to radar, follow-up list, dark phone.
- [x] Nov 11 Requests sent to the committee show "With committee", then "Committee decided" once the minutes are final (list, detail, counts; 15 s refresh).
- [x] Nov 11 Background animation radius on phone: all 16 animated themes, light/dark, no errors.
- [x] Nov 11 Requests browser acceptance rewritten and passing on a throwaway copy: guest/viewer/editor/admin tabs, all four request types, withdraw, request info + reply, approve + apply (add, update), reject, send to committee, phone dark. Fixed: a sent draft could reappear in New request. Throwaway setup now loads the 0085 prerequisites before 0096/0097.
- [x] Nov 11 Settings rebuilt (task 3 of 3): landing with nine group cards + status, global setting search that jumps to section/tab/card, fixed grouped sidebar (dropdown on phones), breadcrumbs, Branding & About split out of Appearance, six personal Settings styles (light/dark), shared SettingsCard/SettingRow/Advanced/DangerZone blocks, old ids redirect. Units 1,348 pass; admin browser check desktop/phone light/dark. Not published.
- [x] Nov 11 Settings browser acceptance on a throwaway database (`settings-browser.db.test.ts`): admin/editor/viewer, light/dark, desktop/phone, all six Settings styles, no saves.
- [x] Nov 11: Settings sections moved onto SettingsCard/SettingRow/Advanced/DangerZone, one commit per group (General & branding + Appearance together in one earlier commit). Role browser check passed (admin/editor/viewer, light/dark, phone, 6 styles, no saves); Classic contrast measured (4.90 light / 6.76 dark).
- [x] Nov 11 Settings leftovers moved in JSX (separate commits): AI protection/usage/cost (section header, toolbar, limits as rows, tables in cards), Integrations (Webhooks/API keys/Embed rows + toolbars, revoke/delete confirmed), Security & monitoring (recipients/alerts/retention/status as rows, tables in cards). Reports hub keeps its own report builder layout by design.
- [x] Nov 11 Committee browser test extended and passing on a throwaway database: agenda from radar + 4 requests, quorum blocks decisions (observer not counted), observer has no vote, Approve/Reject/Defer/Request changes, minutes, apply to radar, follow-ups, PDF/Excel, Chair/Member/Observer views, non-member viewer kept out, dark phone.
- [x] Nov 11 Requests follow the committee automatically: With committee when placed on an agenda, then Approved/Rejected/Needs info/Deferred when minutes are finalized, timeline entry, decision log and one in-app notice to the owner (no email). 6 DB tests + browser test passed, then applied live as 0098 (no existing requests affected). Not published.
- [x] Nov 11 Phone browser check: no negative-radius console errors on the home radar (guest viewer and admin). Settings role check now waits for full loading (Appearance/Monitoring included for admin) and asserts disallowed sections have no controls or menu entries in the page.

- [x] Nov 11 Governance Committee rebuilt from scratch (task 1 of 3; Requests then Settings follow): Overview with what needs a decision / next meeting / overdue follow-ups and personal "Needs your action"; one stepper Agenda → Review → Decide → Finalize → Apply → Follow-up; quick session creation with drag-ordered agenda from radar or requests; agenda item decision page (summary, rings, justification, assessment, discussion, links, votes, Approve/Reject/Defer/Request changes with required reason); searchable decision register with PDF/Excel minutes; follow-ups with overdue alerts; Chair/Member/Observer roles and quorum. Keep security rules; migrate existing data; remove old committee screens; no publishing.
- [x] Nov 11 Governance Committee page: summary of open requests (today), new requests, approvals/rejections and committee decisions for Last 30 days / This quarter / This year / Last 12 months / All time, with a weekly or monthly breakdown. 6 unit tests; admin browser check at 1280 and 776 px (live data currently empty, all zeros). Not published.
- [ ] Nov 11 Email admins when a new request arrives, with a direct review link (blocked: no sender domain set up, and the live-notification hold needs the real test email address).
- [x] Nov 11 Settings → Appearance rebuilt as one page: themes, light/dark, site colours & font, radar/details styles (site default + personal), markers, motion, logo/name/footer and About, labelled "Only you"/"Everyone" with one Save. Removed duplicate Branding & theme, Radar & details design, personal-look My preferences and the header Preferences/Appearance duplication (guests keep a small dialog). Fixed unsaved dark preview snapping back and Save bar hidden under the chat button. 1,323 units pass; admin browser check (no site settings saved). Not published.
- [x] Nov 11 Welcome page deleted: home goes from the entry screen straight to the radar, the Home Page Builder offers only Entry/Radar, and stored layouts keep a hidden welcome screen because the live database validator requires entry+welcome+radar. Guest and signed-in previews verified in the browser (no interstitial, builder tabs Entry/Radar only); 1318 units pass, lint/typecheck clean, build OK. No database change, no publishing.
- [x] Nov 10 owner-approved activation: byte-exact 0091_home_builder_and_about applied; public/admin RPC reads pass, empty layout state and policy/trigger confirmed, settings/technology digests unchanged. All ten custom blocks forward root styles (20 light/dark canvas checks); 37 focused/1268 full units, 12 disposable SQL checks and full isolated browser suite pass. No shared layout saves or app deployment.
- [x] Nov 10 final frontend fixes: container primary/background tokens preserved, original idle personal-font loader restored exactly; custom card/button and active filter contrast 10.35:1 in both previews; 42 visual comparisons and 12 HomeFonts options verified; all 6 existing fontTheme + 6 personal themes checked on home/Settings with loaded faces and actual glyphs (classic retains OS fallback). 67 focused / 1258 total units and 12 isolated SQL checks pass. Browser assertions completed but final harness cleanup failed with Route already handled; not a fully green browser run. SQL unchanged, no hosted writes/deployment.
- [x] Nov 10 Home Builder follow-up completed: consolidated About/home SQL, original/grid parity (18 defaults + 24 open ring/quadrant lists, all <0.5%), narrower canvas/Visitor view, private actor names, inner styles and all 12 font options verified in canvas + isolated published home; 57 focused units, 12 SQL tests and isolated browser acceptance pass. Docs updated; no shared writes or deployment.
- [x] Home Page Builder preview: three-screen editor, validated layouts, accessible drag/span controls, styles/custom blocks, protected draft/publish/history/import/reset; 98 focused units, 10 disposable DB tests and isolated browser save/read-back + 36 preview modes pass; lint and automatic build OK. No hosted writes or deployment. Details/limits: docs/HOME-BUILDER.md.
- [x] Home Page Builder/About activated as 0091_home_builder_and_about with owner approval; no layout/settings/data writes or app deployment.
- [x] Nov 7 Arabic mobile header: fixed clipped titles at 320/375px, extra tagline spacing at 400–622px and cramped sheet branding. Browser-only Arabic provider verified RTL at 320/375/390/400/622px light/dark, scrolled header and sheet focus return; no overlap, clipping, horizontal overflow or page errors. 23 navigation tests and edited-file lint pass; automatic build OK. English-only site setting preserved; no saved settings/data changes or publishing.
- [x] Nov 7 compact sign-in screens: removed empty SSO spacing and bottom padding, kept 16px inputs and 44px controls, added short-screen spacing and landscape columns. Welcome/sign-in pass at 320x480, 320x568, 375x667, 390x844, 622x922, 568x320, 667x375 and 1280x720 in light/dark without scrolling or page errors; local validation works without sending email. Edited-file lint and automatic build pass; no data/settings changes or publication.
- [x] Nov 7 entry-screen uniform background and compact height: removed footer/gutter colour seams and border, shared viewport height with footer, slightly reduced logo. Guest entry and sign-in verified at 622x922, 1920x1080, 1280x720, 390x844 and 375x667: no scrolling/overflow or page errors; matching shell/frame/footer backgrounds, screenshots checked, automatic build OK. No settings/data changes or publication.
- [x] Nov 7 mobile About acceptance: guest dialog and admin version/developer/update draft preview/Discard verified. Fixed Preview About focus return and unbroken long-text overflow; 320/375/390px scrolling and dark mode pass with no page errors. Seven focused units, edited-file lint and automatic build pass. No hosted settings saves, database changes or publishing.
- [x] Nov 7 About under Help: compact version/developer/logo/update dialog and Branding editor/preview with Save/Discard. Guest desktop light/dark/mobile and admin preview/Discard verified; logo loads, Escape returns to Help, no page errors or mobile overflow. 24 focused units and 1 rollback-only disposable projection test passed; lint/automatic build clean; 91 migrations valid. No live settings/DB changes or publishing; release number deliberately unset.
- [ ] About custom content for guests: included in the consolidated Home Builder activation above; the retired about_public_config.sql marker was deleted (2026-11-17). Actual hosted Save/read-back awaits approval.
- [x] Phase 1 cleanup/security/bug fixes (Nov 6): stale grants revoked (0079), editor Manage link, single radar sweep, MFA once, dead code removed
- [ ] Email alerts for important technology review requests and decisions (blocked: sender domain + real recipient email needed per live-notification rule)
- [x] Nov 6 22:53 OpenShift placement suggestion false "off-topic" error fixed: `checkAiScope`/`guardAiText` gained an opt-in `candidateName` mode (short, name-like intake text such as "OpenShift" is in scope) used only by the placement suggestion and request-advice entry points; assistant chat strictness unchanged. 6 new scope tests, 1,138+78 units green, browser check signed in returned "OpenShift — Platforms & Infrastructure / adopt" with both advisory notices shown. Security event from the earlier failed attempt left in place (append-only audit). Not published.
- [x] Nov 6 08:21 browser acceptance: toggle/save/reload/restore every switch, check core/dependency isolation and complete menu editing on disposable data only; repair reproduced issues, no publication or hosted writes. Done Nov 6: extended menu test passed desktop+phone (group, https-only validation, order, audience preview, relocation, rename, undo, default) after fixing a stale test locator; no app defects found.
- [x] Nov 6 08:02 cancelled separate Demo plan removed (no runtime/project existed), Demo snapshots/import preserved. Reviewed 56 current capabilities (48 switches/8 core); added installed-switch readiness, recursive per-role impact, missing/core definitions, AI Suggest action/report gates; menu relocation, single English label, expanded destinations, audience preview and validation. Final 65 focused units + 987/78 full units; 6 isolated DB + 23 existing DB and desktop/mobile save/read-back browser pass; loading/Excel/MFA regression passes. No hosted changes/publishing/mail. Details: docs/archive/FEATURE-CONTROLS-VERIFICATION.md.
- [x] Nov 6 09:58 feature-control and menu-editing app code published to https://radar.e20e.tools after a fresh clean scan (3 info findings, all previously dismissed, none critical) and a clean tree at the extended-menu-test commit. Deployment completion not yet confirmed by a fetch.
- [ ] Feature-control database-side activation still requires separate approval: install tested registry/default-off monthly email/Demo gates and change individual suggestion decision availability from Monthly AI review to AI Suggest (active-admin authorization preserved). Candidate: supabase/tests/feature-controls-rehearsal.sql, not in migration journal. Until installed, missing switches display pending and production suggestion decisions retain the old monthly prerequisite.
- [x] Nov 6 07:44 parallel radar item/config loading and concurrent entry deduplication implemented with identity/audience fencing; isolated admin/editor browser shows one item request and one config request starting 2–3 ms apart (previous published trace had two of each). Four scoped-read tests cover parallel start, concurrent reuse/later refresh, stale-account rejection and embed scope. Realtime 9 tests pass; optimistic/CAS mutation paths retained. No publishing or hosted data changes.
- [x] Nov 6 07:43 AI Suggest loader starts guarded read before component mount into account-keyed Query, fixed Suspense loading sections and retry view; server auth/feature/role checks unchanged, MFA wrapper retained. Isolated desktop admin/mobile editor exports verified with synthetic rows, viewer/guest refused, mandatory recovery-MFA screen hides suggestions; loading screenshots reviewed. 4 export + 4 read unit tests, 8 isolated permission tests and browser acceptance pass; automatic build OK. No publishing, paid AI, decisions or mail. Details: docs/AI-SUGGEST-LOADING.md.
- [x] Nov 6 07:35 published AI Suggest verified signed in as requesting admin on canonical domain and hosting URL (redirects to canonical): HTTP 200, both sections and CSV/Excel/PDF controls present; actual ai-suggest-2026-11.xlsx download has AI Suggest sheet, 9 expected columns, 128 records across New candidate/Ring move/Keep, zero formula cells. Desktop 1280x1800 and mobile 390x844 screenshots checked; no horizontal overflow, page errors, alerts or same-origin failed responses. No defect found; no code fix/republication, review decisions, paid AI or mail. Telemetry posts suppressed in browser QA. Evidence under /tmp/browser/ai-suggest-live/.
- [ ] Nov 6 monthly AI Suggest email activation: managed sender domain absent; designated admin email required. Existing monthly callback active at 02:42 UTC on day 1 (05:42 Riyadh); ai/ai_monthly_review enabled, ai_suggest_email absent so default-off. Pending notification outbox 0. No sending, queuing or activation performed. Before activation, scaffold managed templates and replace only this feature's legacy recipient loop with one designated active-admin recipient and month-based idempotency; do not alter unrelated email paths.
- [x] Nov 6 explicit publication request: installed admin guard verified on production; 77 migrations valid; earlier isolated Excel/admin/editor and 8 permission tests pass; current automatic build OK. Fresh security scan has no actionable critical findings. Deployment completion verified through authenticated live AI Suggest and successful Excel download at 07:35 UTC. Email remains inactive.
- [x] Nov 6 AI Suggest Excel export: added alongside CSV and Print/PDF via shared nine-field report mapping and lazy formula-safe exporter. Four helper tests pass; actual admin desktop/editor phone downloads contain both sections, reasons/sources/decisions and text-only formula-like names; no overflow or browser errors. No publishing. Details: docs/archive/AI-SUGGEST-VERIFICATION.md.
- [x] Nov 6 AI Suggest: prepared active-admin-only `ai_suggestion_review_item` forward SQL in dedicated rehearsal (not migration journal). Baseline reproduces editor accept/dismiss bypass (2 expected failures); candidate passes 8/8 including state/audit preservation, active-admin success, suspended/missing identity and feature-off refusal. 153 related AI/RLS checks pass; migrations check unchanged, 76 entries. No hosted changes.
- [x] Nov 6 07:30 approved AI Suggest production permission installation: migration `0076_ai_suggest_admin_only.sql` applied through migration tool; live catalog confirms active-admin-only guard, safe owner/search_path and no anonymous execution. Full-row digests/counts of 8 suggestions, 24 private/public radar items and 1133 audit entries unchanged. Rollback plan saved; no publishing or feature activation.
- [x] Nov 5 21:30 AI acceptable-use policy and limits reviewed (docs/AI-USAGE-POLICY-REVIEW.md): existing DB-enforced limits judged reasonable and coherent (personal/org quotas, $20 monthly dollar hold, concurrency, input/output caps, timeout, breaker, bilingual scope guard); staff bypass limited to personal counts per approved preference. No changes needed; 98 isolated AI DB tests + 916+88 units pass. No production changes.
- [x] Nov 5 21:35 Settings Import Demo Data added: per-snapshot "Import into radar" in admin-gated DemoDataSection merges demo technologies via existing all-or-nothing `radar_import_batch` (merge mode, restorable snapshot first, can_edit_items + feature gate unchanged), with validation (`demo-import.ts`: format/id/damage/row-limit checks, formula neutralization, envelope id wins over payload id), preview counts and typed confirmation. 5 new unit tests + 12 isolated import DB tests pass; 921+88 units, typecheck, lint, build green. Browser acceptance (scripts/demo-import-browser.py via demo-import.db.test.ts, runs alone on throwaway DB) verified preview counts, cancel leaves DB untouched, confirm merges (1 added/1 updated), restorable radar_snapshots row saved first, and import audit events recorded; screenshots confirmed visually. No production changes or publication.
- [x] Separate Demo environment cancelled by Khaled on Nov 6; unimplemented environment plan removed. No separate project/accounts were created. Existing Demo snapshots/import remain available.
- [x] Nov 5 21:55 published requests flow reviewed and browser-tested on throwaway DB (scripts/requests-flow-browser.py + requests-flow.db.test.ts): guest redirects to sign-in; viewer/editor see My requests + New request without Admin review; admin sees Admin review with the pending request; editor legacy submission lands as pending; no error state and the candidate workspace correctly stays off while its RPCs are uninstalled (PGRST202 fallback). Fixture improved to answer missing RPCs with real PostgREST 404/PGRST202 instead of 500; demo-import and full e2e-security suites re-run green after the fixture change. No defects found in the published flow; full activation still pending email setup and explicit approval.
- [ ] Nov 5 20:31: prepare/test request-new, request-edited and requester-status email content; keep actual sending disabled pending sender domain, real test account and explicit approval. No hosted queues or mail.
- [x] Nov 5 20:30 Strategy Objective optional, all visible request-field save/cancel/reload and move reasons verified; private Cybersecurity application after Admin passed with actual synthetic-role UI and SQL, without identity impersonation. Admin/Modify/department/unrelated/security request/review/report flows checked. 916+88 units, 16 isolated SQL/browser tests, edited lint and preview build passed. Delegation browser, failure retention/concurrency and canonical review/ownership remain for final promotion. No hosted changes, activation, mail or publication.
- [x] Nov 5 19:38: desktop/phone six-theme circular-map checks complete; enlarged mobile map/readable labels, separated parallel/reciprocal paths and moved ring headings clear of link text. Weekly local scheduler claim/success/busy/freshness verified; activation checklist documented. 20 focused units + 21 isolated trends/browser + 10 Security DB tests pass; edited lint and preview build OK. No hosted scheduling, production writes or publishing. Dense real-world graphs remain unverified; browser harness logs teardown route warnings after successful assertions.
- [x] Nov 5 19:38 follow-up: 10 isolated desktop/phone Security navigation flows verify admin Settings entry, named viewer header/mobile entry and read-only tabs, editor/ungranted viewer denial, guest sign-in redirect. Existing authorization unchanged; 10 Security DB rules pass.
- [x] Nov 5 21:20 final request authorization checks: 16/16 isolated SQL permission tests pass (admin-only decisions, two-stage Adopt, department scoping, revoked-rights refusal, no impersonation, no double-apply, legacy-bypass refusal, delegation admin-only); typecheck, 916+88 units and edited-file lint all green. Remaining before promotion: browser delegation/failure/concurrency, reply/attachment coverage, sender setup/test recipient, explicit activation approval. See docs/archive/REQUEST-WORKSPACE-READINESS.md. No hosted changes, paid AI, schedules or publication.
- [x] Nov 5 19:05–19:06: optional move dialog/advice and ignore action, Settings oversight links with existing URLs/access, and weekly callback boundary prepared. 907+88 units and 20 isolated tests pass, including desktop/phone cancel/save/read-back despite mocked AI failure, admin Settings navigation, and local weekly callback authentication/period checks. Preview build OK. No publication, hosted scheduling, production writes or paid calls.
- [x] Circular relationships map implemented with recorded radar rings and labelled directional links; six-theme dark/forced-RTL desktop/phone synthetic maps checked. Existing relationships route remains authenticated; no access expansion or invented relations. Fit includes rings and labels; zoom available.
- [ ] Remaining acceptance: tablet map and dense real-world link readability, delayed AI response invalidation browser test, browser-harness teardown warnings and real scheduled delivery require further verification; hosted weekly activation still needs approval. Desktop/phone readable-label and Security access checks are complete above. Existing technology-policy readiness blockers remain unchanged.
- [x] Nov 5 19:03 optional move advice and Security audit Settings grouping implemented in the entries above; existing security-viewer direct routes and server gates preserved.
- [x] Nov 5 History dropdowns and AI insight expansion implemented; AI trends candidate adds last-good report, admin manual refresh, weekly admission/lease, last-update date and failure retention. 899+88 units and 20 isolated tests (including 4 admin/viewer desktop/phone browser flows) pass. No hosted changes, AI spending or publishing.
- [ ] AI trends activation waits for separately approved forward migration, service enablement and managed weekly schedule; candidate SQL is rehearsal-only. Live generation and real weekly delivery remain unverified; general model knowledge is not live web research. Existing technology-policy blockers below unchanged.
- [x] (Activated live 2026-11-06 as 0088_technology_policy) Technology policy candidate expanded: creator capture, narrow owner/security mutation path, review receipts and per-item UI/matrix integration. 36 candidate DB, 8 role/viewport browser save/cancel flows, 879+88 units and 393 baseline DB checks pass; Owner & Department visually verified. Remaining: admin delegation UI, historical restore/replace and request/committee scenario coverage; final migration/activation approval, legacy classification and missing historic provenance. No hosted changes or publishing.
- [x] Complete technology editing: summary/list/detail reuse the full Settings form; complete-draft validation, pending-save guard and failure retention added. 868+88 units and 393 disposable DB tests pass (includes browser save/read-back); real admin summary/list/detail opening and 390px/desktop forms verified, empty-name save rejected before mutation, no page errors, preview build OK. No hosted radar writes or publishing; full new-field database round-trip and forced failed-network browser save not separately exercised.
- [x] Rename technology detail/edit labels: Champion → Owner; Security → Cybersecurity; Tech champion / contact → Owner; Teams / projects using it → Department. Presentation only, stored fields preserved; admin dialog labels verified.
- [x] Nov 4 19:35 CI audit gate verified live and CI failures traced: read-only GitHub checks confirm the `--audit-level=moderate` step reached e20etools/technology-radar-live and the quality job passed with it. All 55 runs to date failed only in two development-only jobs: e2e-security (workflow never installed the `requests` package its suite imports) and permissions (U12 warm-up exhausted its 6x45s window before the People & access panel rendered). Fixed: `requests` added to the workflow's pip install; warm-up first pass gets a 150s cold-compile window plus panel-state diagnostics so a future timeout names what the panel showed; guard test added (`scripts/ci-audit-gate.test.ts`, 3 tests) covering both the gate level and installed python packages. Verified locally: 857+88 unit tests, lint/typecheck/format, 393/393 permissions database suite, e2e-security 1/1, `bun audit --audit-level=moderate` clean. Nothing published; the permissions warm-up fix is only confirmed green by the next hosted run.
- [x] Nov 1 10:14 R03–R05 isolation gate: supported drafts.list explicitly reports current draft uses live database; project_info independently confirms tools and client are bound to the same live identity as main. Cloud health alone is not isolation. Stopped before SQL review/preparation, migrations, account creation and hosted tests; no backend/account/settings writes, GitHub changes, acceptance, activation, mail/notifications, deletion or publishing. Only roadmap and project constraint memory updated.
- [ ] R03–R05 isolated-only readiness blocked: owner/platform must provide an independently identifiable cloud test backend with no copied production accounts/data; recheck tool and client bindings before resuming R05 then R04 review/tests. R03 remains disabled; hosted Auth/MFA/session/quiescence unverified. R01 operator/global-impact authority and designated email/provider checks remain separate blockers.
- [x] Automated dependency vulnerability monitoring (Nov 4 brief): implemented in draft (scanner+OSV cross-check, workflow, Renovate config, signed ingestion, notices off). Open, blocked on approvals: accept/publish, GitHub/Renovate activation and first verified runs, live-notice hold. Original scope: weekly/file-change scans, complete exposure reports, review-only update PR configuration, deduplicated in-app admin notices, and isolated tests. Repository activation, live notifications and publishing remain stopped pending their respective approvals.
- [x] AI cost monitoring: implemented admin-only Settings analytics and Reports CSV using existing ledger/holds, cost provenance, provider attribution, immutable prices and warnings; draft-only changes 0070/0071. Units 775+88 pass, lint/format and 72-migration check pass; full isolated DB 370 pass/1 pre-existing U12 browser timeout. Preview build OK.
- [ ] AI cost browser verification: blocked by existing CSP rejecting the draft proxy hostname (contains underscore); do not weaken authentication/CSP. Full isolated suite remains non-green due U12 browser timeout; approval/release should wait for these checks.
- [x] Nov 3 22:30 Outbound HTTP hardening published to radar.e20e.tools after the user approved publishing (767 tests pass, guard tests 20/20, guest radar reads fine, protected pages still redirect; site answered HTTP 200 with the correct title). Deep security scan finished with zero findings but scanned the pre-hardening snapshot; quick database check still shows the three info-level notes on teams, team_usage and feature_flags.
- [ ] Nov 3 22:05 AI budget step 9 closed out: the copy now carries the main project's own scheduled-model migration (`0065_ai_scheduled_model_pin`) instead of a duplicate, and keeps only the monthly-review improvement (a scheduled run refused for an unpriced model logs and reports the clear English reason naming that model, not just the short code). Verified on the aligned copy: typecheck, lint, format, 66 migrations, 747 unit tests and 114 AI/feature database tests pass. Publishing from a copy is not possible, so the copy must be updated and accepted into the main project, then published from there.
- [x] Nov 1 10:11 R01/R03–R05 authorization review: fresh live catalog confirms platform defaults unchanged, six R01 helpers service-only, staged identity/security/signup contracts absent. 237 focused disposable tests pass/0 fail/skip. Execution-channel request forwarded (receipt only); docs/archive/r01-r03-r05-authorization-review.md records dependency order and distinct approval/capability gaps. No production writes, notification/mail, GitHub changes or publication.
- [ ] R01/R03–R05 next gates: authorized platform operator/impact approval for R01; finish R03 legacy/cutover/evidence safeguards; establish verified isolated hosted Auth/MFA acceptance; R05 protection before R04 installation; live installation, identity activation and policy changes each await reviewed approval. Current publish does not install rehearsal SQL.
- [ ] Nov 1 approved R03–R05 phase: separate code draft created with stop-before-write isolation gate. Creation tool confirms it shares the LIVE database, so hosted migration/Auth acceptance is blocked and prohibited there; need an approved separate test project/backend with synthetic data. Draft may perform read-only/local review only. No claim of backend isolation or production execution.
- [x] Nov 1 09:28 R23 review: both moderate paths reproduced; scoped esbuild 0.25.12 proposal passes audit-path removal, 463-file lint, offline Drizzle generation and actual Node loader in temporary copies. Global minimatch 11.0.3 passes current lint but changes legacy API; ESLint 10 candidate adds 6 diagnostics and still needs cross-major minimatch handling. No project dependency changes adopted; 581 current units/full lint pass, both original advisories remain explicitly open. Remaining operational blockers reassessed without GitHub/production changes or publishing; docs/archive/r23-remediation-verification.md.
- [x] Nov 1 approved GitHub repair candidate prepared locally: pinned/manual-safe workflows, 4 independent CI DB suites, GET-only approved smoke, no-secret radar validation, high-port TLS, env allowlist and 7 AI tests converted from hosted REST to rollback-only SQL. Vite 8.1.6 resolves high audit; 581 units, 280 DB, 4 retention, 17 boundaries and 8 TLS cases pass; lint/migrations/build OK. No GitHub/provider/production writes or publishing. 2 moderate advisories, hosted CI/protection, snapshot reconciliation and approved destinations/keys remain external/separate blockers; docs/archive/r23-remediation-verification.md.
- [x] Nov 1 09:08 review-only plan approved; local candidate implemented and verified in the entry above. GitHub settings, source reconciliation, hosted runs, production writes and publishing remain unapplied pending separate approval.
- [x] Nov 1 09:02 request: 8 real handler/SQL/HTTP and sender/TLS local acceptance cases pass; 576 units and 17 DB boundaries pass. Credential-stripped no-env launcher independently verifies disposable socket DB; real local receiver validates payload and redirect denial. GitHub GET verifies old main, no branch protection/review environment, empty repo variables/secrets, last CI failed. No production/provider writes or publishing. Hosted deployment/Git sync status remains unverified; details in docs/archive/r23-remediation-verification.md.
- [x] Nov 1 R23 approved local safety implementation: explicit fetch-blocked unit runner, analytics ingestion split/opt-in isolation contract, separate CI rehearsal stages, and default-off approved sender/file guards. 576 units, 280 DB regressions, 4 retention and 17 repair boundaries pass; expected ingestion refusal verified; viewer R09 read-only browser checks pass. No dependency upgrades/installs, provider writes, secret changes, production data changes or publishing. Details: docs/archive/r23-remediation-verification.md.
- [ ] R23 remaining: reviewed parent-scoped esbuild candidate needs approval/adoption and full updated-project acceptance; minimatch needs compatible upstream/parent solution or separately validated targeted handling. Both original moderate advisories remain open. Source reconciliation, main protection/required checks, protected environment reviewers, scoped-key/destination setup and fresh hosted CI need external settings/approval. Git sync status/full hosted transport unverified; local acceptance complete and Vite high resolved. No clean-release claim.
- [x] Nov 1 R23 readiness review: existing GitHub workspace connection GET inventory found three private main-branch candidates; no project link or content reads. 16 helper tests/33 assertions pass; current ADR/manifest tools are not an automatic repo scanner. Scope selection and least-privilege runtime access still needed; docs/archive/r23-repository-readiness.md. No production/config/repository writes or publishing.
- [x] Nov 1 R09 actual-account verification: administrator/editor/viewer real sessions; 30 preview page checks, search/details, actual protected reads and nonce/attack probes pass; 6 focused tests/21 assertions pass. No product edits, database migrations/settings/role writes, publishing, tracking delivery, AI calls or notification actions. Hosting-added scripts/headers and successful write flows remain outside this read-only localhost verification; see docs/archive/r09-page-protection.md.
- [x] Oct 31 17:45 R04 continuation: reproduced 8 defects; fixed malformed/null policy denial, mixed domain elements and cleared/reconfirmed revoked-role recreation with private first-confirmation receipts and policy-row locking. 49 R04 tests (3 real overlapping races + installation baseline) and 280 DB regressions incl U12 pass/0 fail/skip; edited lint clean. Results/handoff: docs/archive/r04-signup-verification.md and docs/r04-installation-readiness.md. No activation, publication, hosted writes or existing-data deletion.
- [x] Oct 31 17:32 continuation: R04 signup-mode/confirmation rehearsal implemented; 17 focused isolated tests + 280 existing DB regressions incl U12 passed with no failures/skips; edited lint and automatic build OK. Results: docs/archive/r04-signup-verification.md. No activation, publication, hosted writes or existing-data deletion.
- [x] R05 settings screen uses protected path (falls back until installed)
- [x] R05 readiness review after screen update (report delivered)
- [ ] R04 remains partial: connect signup controls only after R05 protects security settings; stage compatible additive migration and verify actual isolated hosted invitation/confirmation. No per-step approval needed for safe local work; R03 external cutover and other documented blockers remain stopped.
- [x] R03 concurrency/account verification: reproduced 4 failures on real overlapping PostgreSQL connections; one-shot dispatch, dispatched-failure uncertainty, hold fencing, locked rollout and null-retry checks fixed in rehearsal. 7 races + 12 actual shared-executor/local-Auth-flow + 71 R03 acceptance + 280 DB regressions = 370 pass/0 fail/skip; 503 units pass/3 optional live skips; edited lint and automatic build OK. Results/boundaries/blockers: docs/archive/r03-concurrency-verification.md. No hosted Auth/write/migration, activation, publication or existing-data deletion.
- [x] R03 continuation: shared rollout/token-intent gate contains updated direct Auth callers; removed member deletion/create destructive compensation; partial Auth/session/audit failure needs operator review. Service-only reconciliation rehearsal adds append-only evidence, independent reviewers, quiescence certification and terminal Auth/session verification; uncertain reset mail remains held. 70 R03 tests, 280 DB regressions incl U12 and 503 units pass; 3 optional live tests not run. No migration/hosted write/publishing/deletion.
- [ ] R03 external execution remains blocked: durable serialization for legacy/create/nonadmin paths and quiescent compatible cutover; independent operational evidence/late-worker fencing; real isolated hosted Auth/mail/session acceptance; generated additive RPC contracts. No approval to publish or apply rehearsal SQL.
- [x] Oct 31 16:58 UTC continuation: R03 rehearsal credential decisions now share claim lock order, reject existing reservations and enabled/missing-rollout legacy approval, validate null decision/token and requester activity. 52 R03 tests/117 assertions, 280 existing DB regressions including U12, 485 units/3 optional live skips pass; edited lint clean. Safe server denial mapping tested. Original normal post-claim rejection already returned not_pending (not reproduced as successful rejection); actual null-token completion bypass and legacy-approval gaps reproduced/fixed only in rehearsal. No migration, hosted access/write, publishing or production deletion; reconciliation evidence/all-direct-path/isolated-hosted rollout blockers remain in docs/r03-identity-rollout.md.
- [x] Oct 31 16:46 UTC R03 follow-up: reproduced/fixed stale demotion and null role/decision defects in rehearsal, fail-closed missing rollout configuration, and removed uncertain UI retry. 36 R03 isolated tests/80 assertions, 280 existing DB regressions including U12, 482 units/3 optional live skips pass; edited lint and automatic build OK. Browser cancellation/read-back/operator review verified. No hosted writes, migration, publishing or production deletion. Remaining rollout/reconciliation/direct-path gaps documented in docs/r03-identity-rollout.md; R03 production completion remains blocked.
- [x] Oct 31 continuation: U12 re-run passes with 71 focused acceptance cases; full isolated suite 280 pass/0 fail/0 skip. No publishing or production-data deletion.
- [ ] Execute remaining commands from the Oct 31 review (R02–R25 plus blocked R01 platform step): review sensitive changes in the plan first, preserve no-publish/no-production-deletion safeguards, and track external blockers individually.
- [x] Read the newly uploaded review as reference; it contains the R01–R25 repair sequence already tracked below. No additional repair commands executed or authorized by the upload alone.
- [x] Removed missing-signature filtering from R01's allowlist comparison, added an explicit public-signature existence test and rollback-only rename rehearsal proving the empty-missing assertion fails. Exposed two absent demo RPCs in the old fixture; disposable runner now applies original 0033 with explicit-only table defaults before 0038, preserving the committed snapshot and all production state. Full isolated suite including U12: 274 pass, 0 fail/skip, 558 assertions; edited-file lint and automatic build pass. No publication, live migration/write or production data deletion.
- [x] Unified CI permissions with `test:db`, removed retired Board invocation, added Python/Chromium and local-app prerequisites. No-skip runner rejects absent/mismatched disposable marker before starting tests; 4 boundary cases passed, missing-marker command refused as expected. Full isolated suite including U12: 272 pass, 0 fail/skip, 550 assertions. No publishing, production writes/deletion or snapshot changes; hosted CI execution not available locally.
- [x] Oct 31 11:41:23 UTC request: approval remains unverified (no operator response/record available); live read-only evidence confirms change not applied (1 effective global PUBLIC EXECUTE + 2 explicit public-schema user defaults). Six internal functions remain service-only. Isolated R01 verification: 73 pass, 0 fail/skip, 137 assertions; documented outcome, no U12 in this focused run, publishing/deletion/live writes. Platform execution item remains blocked.
- [x] Prepared the Oct 31 uploaded-review repair plan after source audits and read-only live grant/function checks; no application, permission or production data changes.
- [x] R01 migration 0038 restricts six internal RPCs to service_role; live catalog read confirms anon/authenticated denied and service allowed. postgres-created functions are private by default. Legacy wrapper retained because source referenced it; server compatibility endpoint now calls authenticated request_act. No data deletion or publishing.
- [x] R01 tests: 193 isolated DB tests across 10 files and 26 focused unit tests pass, no skips; catalog allowlist, all five role denials, credential/recovery/weekly notification persistence/deduplication, session revocation and real editor ring-move trigger pass. Edited-file lint and automatic build pass; original restored schema left intact, harness loads exact 0038 grants.
- [x] R01 follow-up: U12 completed in 189 seconds, exceeding its old 180-second limit; added bounded Python/child deadlines and locator diagnostics. Full isolated suite including U12: 265 pass, 0 fail/skip; 26 focused unit tests pass. No browser errors; save/delete/import/rollback/public read-back/scope/conflicts verified. Edited-test lint and diff checks pass.
- [x] R01 safe creator boundary: read-only live catalog confirms all 134 public functions are postgres-owned with private defaults; added CI assertion rejecting non-extension app functions owned by another creator. No new migration or live writes in this follow-up, no publication/deletion; existing snapshot retained.
- [ ] R01 platform execution remains pending: docs/r01-authorized-default-privileges.md documents the authorized operator procedure, global-default impact review and rollback-only verification; it has not been applied. Oct 31 recheck: migration role still not authorized for platform creator; anon/authenticated platform defaults remain. All six internal helpers remain service-only; 72 isolated tests re-run successfully. No privilege escalation, publishing or production data changes.
- [x] R01 documented operator procedure and added six exact-signature service-only ACL/PUBLIC-inheritance checks alongside actual user-call denials. Focused isolated suite: 72 pass, 0 fail/skip; lint and diff checks pass. No migration applied, publication or production data changes.
- [x] R01 approval path documented (owner → platform approval → authorized operator → reviewer), with required evidence and global-impact approval. Rollback-only operator rehearsal verifies actual anon/authenticated denials, explicit service result 17 and probe removal. Focused isolated suite: 73 pass, 0 fail/skip; lint/diff checks pass. Live platform execution remains blocked; no publishing/deletion or production changes.
- [x] Oct 31 11:38 UTC request: submitted authorized-operator execution request via platform feedback; receipt only, no assignment/approval/execution evidence. Re-ran isolated verification: 73 pass, 0 fail/skip, 137 assertions; documented result in runbook. Platform execution remains pending; no publishing or production changes.
- [x] Oct 31 11:39:44 UTC live read-only recheck: requested platform state not applied (2 explicit user EXECUTE defaults + implicit global PUBLIC EXECUTE remain). Re-ran isolated verification: 73 pass, 0 fail/skip, 137 assertions; documented result. Platform execution still pending; no publishing/deletion/live writes.
- [ ] R02–R25 approved plan in progress: R02 applied/catalog-verified; U12 passes. R03 staged and rollout-blocked; R07/R08/R10/R12 partly implemented. R04–R06/R09/R11/R13–R25 uncompleted; external blockers: R01 platform operator, R20 sender domain, R23 approved repositories/connection, R24 explicit destructive approval. No publication or production deletion.
- [x] R02 migration 0039 removes direct-write policies and authenticated write/TRUNCATE access; live read-only check: 24 items, 24 public items, 130 events, 5 snapshots unchanged, zero direct-write policies. Six admin/editor denial cases pass. Expanded source guard and quadrant tests use protected mutation RPCs.
- [x] Current batch verification: full isolated DB 280 pass/0 fail/0 skip including U12; units 471 pass/0 fail with 3 optional live-ingestion skips; lint no errors/ESLint warnings. R07 request checks add 5 outage/disabled/core cases (11 focused tests total). Automatic build OK. R08/R10 broader route acceptance still pending; no publishing or production data changes in this continuation.
- [ ] R03 staged implementation after separate plan approval: protected account queue/third-admin decision, service-only claim/finish, explicit uncertain-outcome block, seven-day credential protection and Settings controls implemented. 23 isolated R03 tests pass (including component confirmation + actual local RPC read-back), 280 existing DB regressions including U12 pass, 475 units pass/3 optional live skips; lint/build OK. No live migration, publication, production suspension/deletion or data write. Remaining blocker: compatible deployment is prohibited; all Auth paths and operator reconciliation must be audited before enabling external execution. See docs/r03-identity-rollout.md; SQL remains rehearsal-only.
- [x] Migration 0037 locks AI admission/completion RPCs and usage/breaker table writes (including TRUNCATE) to service_role. Admin budget/feature controls remain authorised/audited. Full isolated DB suite: 225 pass, no skips; 31 focused unit tests pass. Production usage/settings/radar/feature digests identical before/after.
- [x] Shared English AI policy in assistant, request advice and Settings; safe live-limit projection, misuse/suspension rules, privacy and incomplete dollar accounting explained. Signed-in Settings/chat browser checks at 1280/390px pass with no page errors; automatic build OK, lint has one pre-existing chat hook warning. UI not published.
- [x] Active admins/editors bypass personal minute/day/month request-count quotas; site-wide budgets, concurrency, request size, provider pause and AI-only suspensions remain. Both staff roles and viewer quota enforcement verified on disposable DB.
- [x] PDF wide tables now print all selected fields as labelled records (A4, 10pt); fixed first blank page and inherited Settings background/margins. Phone/desktop acceptance passed all 8 formats and merged screens; visually inspected 24 technology pages per device plus filtered report; no clipping/blank pages or production writes. 11 focused tests pass; unpublished.
- [ ] Add permission-preserving email delivery of exported reports to user-selected recipients — blocked: no owned sender domain configured. Managed email supports protected download links, not attachments; sender setup required before scaffolding or delivery testing.
- [x] Consolidated reports under Settings: Report builder, radar analysis, activity/sign-ins and visitor analytics; old /manage/report redirects here. Selected technologies/columns, 16 field/date filters plus followed-only; Excel, CSV, JSON, Word, HTML, Markdown, text and PDF via print. Admin/MFA/service gates preserved; no schema or radar data changes.
- [x] 48 focused tests pass; authenticated browser downloaded all seven formats and verified Docker-only Excel/JSON/text/Word contents, empty selection disables export, legacy redirect and mobile no-overflow; PDF rendered with controls excluded, all existing views load with no page errors; lint/build pass. Not published.
- [x] Added two independent browser editors, winning-save/stale-save conflict with draft retention and stale-delete full-state preservation, plus 2 SQL revision/audit cases. No product changes or production access.
- [x] Actual admin UI assigns/replaces/clears quadrant scopes with persisted read-back; loaded editor create/update denials preserve drafts and state, access restores after clearing. Staff list is a local read fixture, mutations use real SQL.
- [x] Added own/other scope visibility, admin visibility, anonymous denial and direct insert/update/delete denial for editor/admin, plus other-editor RPC denial. All 156 isolated DB tests pass, no failures/skips, no production access/migrations/deployment.
- [x] Reviewed editor permission acceptance coverage; six remaining coverage gaps documented in docs/archive/editor-permission-coverage-review.md and reported (not confirmed security defects).
- [x] Added publication acceptance: independent signed-out radar verifies create/edit/delete/import and absence of denied/failed changes; five SQL cases cover public projection/privacy/import modes. Full isolated suite 143 pass, zero failures/skips; no production access/data changes or deployment.

## Oct 31 follow-ups

- [x] Expanded isolated delete permissions: viewer/no-role/anonymous/missing identity/demoted editor denied; quadrant grants/revocation enforced; authorized deletes retain audit tombstones and remove public rows. Browser confirms revoked deletion is refused then authorized retry succeeds. Full DB suite 138 pass, no skips; no production access or migrations.
- [x] Isolated browser acceptance verifies create/edit/read-back, denied saves after demotion preserve drafts and all data, restored permission retry succeeds, viewer add/edit/delete controls absent and no-role editor entry blocked. APIs/websockets intercepted; no hosted sessions, product code changes, production writes or publishing; no page errors.
- [x] Expanded isolated editor create/update permissions: admin/editor/viewer/no-role/anonymous/missing identity; permitted/forbidden quadrants and moves in both directions; demotion/revocation and modal/detail/manage source gates. Denials preserve complete data/projection/audit/snapshots. 54 U12 cases and all 128 DB tests pass without skips; no product behavior changes, production access, migrations or publishing.
- [x] Expanded isolated U12 import failures: add/update/merge rollback compares full rows/revisions/public projection/audit/snapshots; malformed payloads and viewer/quadrant denial, corrected retry. Browser verifies empty-file rejection, mid-batch rollback, accurate row errors and successful corrected Excel retry. 27 U12 / 101 full DB tests pass, no skips; no production access, migrations or publishing.
- [x] Fix the visitor-analytics ingestion rate tests (3 failing live cases) without changing product behavior — see the entry below
- [x] Fixed the visitor-analytics ingestion rate tests (3 live cases): each case now uses its own synthetic trusted edge address so it owns a clean per-minute window, and the burst expectation matches the anonymous limit of 10/min; product behavior unchanged. Full unit suite 482 pass / 0 fail, database suite 74 pass / 0 fail.
- [x] Published governance/permission/radar updates after review: full unit suite 482/482, database permission suite 74/74 with no skips, quick security scan clean apart from one info-level note, no critical findings.

## Oct 31 review — leftovers from the recent batch

- [x] Retired public editions API: authenticated/rate-limited 410, no publication reads, removed from OpenAPI; web links still redirect to History (browser verified).
- [x] Removed obsolete committee wording from request/governance/AI/permission views; normalized only exact retired default matrix rows in memory, without database writes.
- [x] Removed obsolete Arabic UI literals, prompts and help sections; retained legacy input parsing and security patterns via escaped constants, plus input fixtures in tests. Blank legacy fields/types kept.
- [ ] 1 app request awaiting requester reply: "Renovate" move Trial -> Assess (submitted 2026-10-28 08:54 UTC) — admin asked for justification, trial results and risks on 2026-10-30; keep status at needs_info until the requester replies, then the decision belongs to the admin
- [x] Linked footer names to confirmed https://e20e.tools and https://dt.guide, preserving appearance; signed-in browser screenshot and hrefs verified.
- [x] U12 editor save/delete/import on disposable local Postgres + intercepted browser: create/edit/read-back, cancel/delete/audit/public projection, add/update/merge/atomic failure, viewer and quadrant denials. Fixed reversed deletion/move prompt and import single-submit/refresh. No hosted sessions, migrations, production writes or publishing.

## Oct 30 batch (approved plan)

- [x] Direct edit button on technology pop-up and full page (browser-verified; edit window opens)
- [x] Example dependency relationships (15 technologies, 27 links; the 2 existing links kept)
- [x] 3 Dependency Inspector example files + "Try an example" (package.json, requirements.txt, pom.xml in public/examples)
- [x] Remove Committee review; admin decides directly (backup in backups/committee-review-backup-2026-10-30.json; old decisions kept as audit)
- [x] Remove Radar editions: section removed from Settings, /editions and /whats-new forward to /history, visitors see live data; still open: the public /api/public/v1/editions endpoint
- [x] Per-quadrant editor permissions (server-enforced trigger + Settings panel; no tick = all quadrants)

- [x] Rename Manage to Settings
- [x] Services review (Editions and What's New removed from the switch list; 43 remain)
- [x] AI opinion with extra details on request/add-technology forms (adviseOnRequest + RequestAiAdvice; advice only, admin decides)
- [x] Remove Arabic: language switch removed, site forced English, Arabic text cleared from the 24 technologies and 4 categories, Excel template columns dropped (backup in backups/arabic-text-backup-2026-10-30.json)

- [x] Reorganise Settings buttons into Content / Configuration / Access & oversight (browser-verified)
- [x] Diagnosed admin request access in signed-in browser: current Docker request belongs to the admin; saved allow_self_approval=false blocks own advance/approve/reject/publish, not admin access. Assignment/comment controls work; quorum=2 but only one other reviewer exists. No permission or request data changed; any self-review policy change needs the user's decision.
- [x] Moved What's New under Analyze group and renamed Workspace group to Requests; updated default menu, saved settings and tests; verified signed-in header and both dropdowns in the preview (shared database means this applies on live too).
- [x] Fixed dependency-map spacing, visible arrows, zoom/pan/reset, filters and node inspection; verified signed-in EN/AR without changing data.
- [x] Replaced the Manage menu scrollbar with a tidy wrapping grid; verified EN/AR desktop/phone and inline opening.

- [x] Reconnect Groq with a securely stored key, restored missing provider/default budget configuration, and verified a complete signed-in assistant answer about all four rings. Shared provider-matched credential resolver covers chat, analyst, shared runner and settings; 74 tests pass, edited-file lint and automatic build pass. Not published. Radar history records a separate restore_backup at 17:26:35 UTC; this AI task did not restore technologies.

- [x] Re-tested signed-in English/Arabic radar: four fresh axe scans pass; 21 chart controls named, no focusable descendants hidden by aria-hidden, Space opens ring list/detail, result counts update for zero/matching search, dialog traps Tab/Shift+Tab and Escape restores marker focus. Fixed language attributes on Overview/Rationale headings and fallback/translated content, named filter group and results landmark, announced list results and improved its close control. 22 regressions, edited-file lint and automatic build pass; no navigation/theme/data changes or publishing. Actual NVDA/VoiceOver spoken output remains blocked by sandbox capabilities; manual checklist in docs/archive/bilingual-confirmations-accessibility-review.md.
- [x] Clarify bilingual confirmations for replacement/restoration, account roles/suspension/deletion, API revocation, channels and governance publication; preserved previews, typed operation tokens, reasons and authorization. 30 regression tests pass, including cancellation and exact typed safeguards; real EN/AR suspension prompts canceled without account writes. Backup controls remain intentionally hidden with Publishing, so their UI flow was not exposed or restored. No data/theme/navigation changes or publishing.
- [x] Review browser accessibility tree: contextual chart marker names/ring counts, no duplicate SVG controls, localized dialog close/search names, equivalent trend tables/history, account input labels and focused status announcements. Fixed technology-dialog description association and focus return; EN/AR Enter/Escape returns to marker. 14 axe scans across five pages, account sections and detail dialogs report zero WCAG A/AA violations; mobile EN/AR 390px verified without overflow, no runtime errors; edited-file lint and automatic build pass. Actual NVDA/VoiceOver speech testing remains unavailable in this sandbox (browser semantics, not a human screen-reader certification).
- [x] Apply revised U9: shared PageHeading across 22 content-page/inline-section files with 24px semibold theme-aware typography and bilingual wrapping; branding, authentication and technology covers retain their hierarchy. Verified 240 signed-in heading checks across 20 routes in actual English/Arabic, light/dark and 1280/622/390px without heading or page overflow or runtime errors; Requests/Governance remain inline with correct heading levels. Ten regression tests, edited-file lint and latest automatic build passed. Existing page widths/panels, navigation, themes and data unchanged; not published.
- [x] Finish page accessibility: root-owned main landmark, removed nested route/inline-section main wrappers; 16 actual routes have exactly one main, landmark axe checks pass EN/AR light/dark at 1280/390px. Chart names now full opacity, keyboard focus highlights markers and reveals tooltip; Enter/Escape verified. Marker number contrast measured 5.07–10.99:1 across current light/dark ring colors; retained correct dark number token. 10 regression tests and edited root/chart lint passed, latest build OK. No navigation/theme/data changes or publishing. Full chart background/animation and screen-reader checks remain unverified; intentional 20% team dimming retained.
- [x] Fix U12 review accessibility findings: foreground-token ring/caption/sub-tab/date text, bilingual control names, Governance status semantics and chart keyboard activation; native-video Escape closes. 64 axe scans reported zero WCAG A/AA violations; 440 caption/ring text samples across existing palettes/modes and animation phases measured minimum 11.27:1. EN/AR keyboard checks, 41 tests and edited-file lint passed; latest build OK. No navigation/theme choice changes or publishing. SVG/screen-reader exhaustive review remains unverified.
- [x] Create dedicated editor/viewer .invalid test accounts using admin-only account creation with random undisclosed passwords, no outbound email; actual sign-in, public/internal item reads, editor edit dialog, viewer write denial, both self-promotion denials and hidden secret settings verified. Existing item/config/non-test-role digests unchanged across negative probes. No successful writes to radar data performed.

- [x] U12 review: 32 EN/AR light/dark desktop/phone page scans + 32 Manage-section scans, keyboard search/filter/detail/video/tab checks, actual admin/visitor reads, 30 non-mutating unit tests passed. Report: `/mnt/documents/e20e-u12-accessibility-role-review.md`. No app/navigation/theme changes or publishing. Remaining measured contrast, unnamed selects, Governance status semantics and incomplete SVG contrast reported. Background live API tests exposed PUBLIC ingestion/helper execution; one synthetic analytics visit recorded, not deleted.
- [x] Successful editor save/delete/import U12 acceptance completed on the disposable local database; successful browser actions and persisted read-back covered without changing hosted radar data or existing accounts.

- [x] Review English/Arabic mobile layouts: fixed narrow-phone branding and technology-column overflow, cramped search tools, small navigation targets, and welcome ring/name localization plus missing color dots. Verified signed-in at 320/390/622px: no page overflow or errors, expanded technology readable, radar and video dialog fit, 17 regression tests pass, edited-file lint clean, build OK. Data/themes/navigation unchanged; not published.

- [x] Apply U2–U4 button standardization and U12 contrast/focus/bilingual checks; navigation, themes, data, and safeguards preserved. Shared action buttons and links, pressed states, visible keyboard focus, accessible QR dialog/detail tabs/upload control. Signed-in English/Arabic light/dark checked at 1280/622/390px without overflow or page errors; Manage tabs stay inline. 56 Bun regression tests pass; edited-file lint clean and latest build OK. Existing unrelated full-project lint findings remain; Vitest cannot run these Bun-native tests. Not published.
- [x] Review uploaded technology-radar UI prompts against current code; recommend selective button/accessibility/layout improvements, preserve intentional navigation removals and theme choices, and retain existing destructive-action safeguards. No UI refresh implemented.
- [x] Add eight clearly labeled sample technologies across all quadrants and rings; atomic add-only import verified, all five existing records and all settings unchanged, all eight visible in the technology list and radar.
- [x] Disable hosted public sign-up after administrator bootstrap — hosted settings verified disabled; email sign-in remains enabled; existing confirmation, anonymous access and user-confirmed password protection settings preserved.
- [ ] Validate and import original radar exports — blocked: awaiting uploaded item and configuration files.

- [x] Add per-account AI suspension history with account email/UUID, reason, Riyadh start/expiry and early-release status; active-block release stays inline in Manage. 12 unit tests pass; signed-in admin browser verified actual block, early release and preserved history with no page errors; test account unblocked afterward, no publishing.

- [x] Protect AI with active-account/session checks, scope preflight and refusal rules, security monitoring and expiring AI-only blocks. Migration 0060 applied to shared backend; no publishing. 49 regression/unit tests + 4 isolated database tests passed; signed-in browser verified off-topic refusal, real Docker answer, repeated-violation block, disabled Send, monitoring read-back and admin release. Conservative automated detection can produce false positives; not CAPTCHA or proof of bot identity.

- [x] Create a six-page English-only PDF help booklet; inspected every page and corrected cover/footer overlaps.
- [x] Move compact introduction button beside home search; verified alignment, playback and closing at 1280/622/390px, lint clean, build OK; not published.

- [x] Add introduction video to home with a clear play button; native inline playback verified at 1280px and 390px with audio unmuted, CDN MP4/WebM fallback, no overflow; not published.

- [x] Add signed-in technology addition/move requests, admin review, further-information replies and approval-driven radar updates.
      Eight request-validation tests pass; owner/admin read policy and anonymous RPC denial checked; both request pages redirect signed-out visitors to sign-in; latest build OK.
- [ ] Verify request submission → information reply → admin approval/rejection through signed-in pages (blocked: requesting user has no matching auth account; needs preview sign-in).

- [x] Shrink all radar markers into circles with fitting numbers, restrict Manage to Admin/Full and Modify, and add subtle internal-header brand motion; verify interactions and reduced motion.
      Verified 24 circular markers, technology detail opens on circle click, Manage hidden for guests, no mobile overflow, reduced-motion disables header animation, and all five navigation permission tests pass.
- [ ] Verify Manage visibility in a signed-in Admin/Full and Modify session (blocked: no auth account matches the requesting user; sign in through the preview).

- [x] Refine radar header and filter layout, triple radar/sign-in logos, use a technical brand font, and remove sign-in terminal animation; verify both screens.

Verified live at 1280/721/375px: loaded logos (desktop header 288px, sign-in 432px), Sora brand font, working search and ring filters, zero sign-in animation elements, no horizontal overflow or browser errors.

- [x] Shrink the radar by 10%

- [x] Show the complete technology detail structure for every technology, including unfilled fields and timeline

- [x] Report: selectable data with Word, Excel and PDF export
- [x] Remove white radar line and verify printed report colours and charts
- [x] Administration tab management: English names, definitions and preview before Save

Verified in authenticated preview: full and technology-only Excel downloads, Word images with complete section labels and no sweep, PDF radar/chart colours, disabled empty exports, tab rename persistence and restoration. Four automated tests passed; Word package validation passed.

- [x] Home radar footer “Build with ♥ E20E.Tools & DT.Guide” with editable names in settings

- [x] Theme management with English names, descriptions and a preview before saving
- [x] Preserve saved theme colours in PDF radar and charts
- [x] Click a radar section to open its technologies, rings and radar locations
- [x] Rename administration settings Admin button to Users

- [x] Remove side-window controls and automatic opening from home and administration
- [x] Merge radar settings and sections/colours into one nonduplicated screen

- [x] Compact tabs (size / colors / quadrants) on public radar page
- [x] Public history screen: radar as of any date, with current quadrant colors
- [ ] "Move to database" button: cannot press in user's browser — user must press it themselves (blocked on user action)
- [x] Qwen / Claude presets for assistant model
- [ ] Save OpenRouter key and test assistant — blocked: needs the user's OpenRouter API key
- [x] Admin activity log (sign-ins + changes)
- [x] PDF export on timeline and history pages
- [x] AI assistant settings tab (model, speed, ratings)
- [x] Combined reports tab (sign-ins, edits, timeline)
- [x] Registered visitors tab
- [x] Full PDF report page
- [x] Edit/delete registered visitors with notice
- [x] Live notice bar on radar for added/removed technologies
- [x] Sections & colours editor with Save
- [x] Save and check the full PDF report
- [x] Technology detail: alternatives, ownership, governance and links (English fields)
- [x] Radar sections & quadrant colours moved to its own admin tab
- [x] Rename Combined reports tab to Events & Logs
- [x] Verify technology detail fields: fill Recommended alternatives, Ownership and Licences, then check they show in English only
- [x] Click a ring on the radar to list its technologies
- [x] Narrow radar frame 5% on main page (user request)
- [x] Technology defaults (expert, teams, licence…) set from Settings and pre-filled
- [x] Standalone Technologies page grouped by ring × section with search and change filter
- [x] Ring technology list shown as a right-hand side panel beside the radar
- [x] Restore previous radar size (undo the 5% narrowing) and keep it at full width beside the panel
- [x] Top navigation (Radar / Technologies / Manage) hidden on small screens before guest sign-in
- [x] Users tab: promote-to-Editor / Admin button per user with immediate effect
- [x] Technology details: move-to-ring button (Adopt/Trial/Assess/Hold) updating radar and side panel instantly
- [x] Technologies page: edit every technology (ring, quadrant, expert, team, licence, security approval, official docs link)

Verified in the signed-in preview: promote round-trip (admin → Modify → admin) applied instantly and restored, edit modal saved all fields and persisted after reload, ring move updated badge, radar and timeline immediately. Test data was reverted afterwards.

- [x] Responsive radar header on small screens (no overlap, no horizontal overflow at 375/622/1280px)
- [x] Radar + ring side panel in two-column grid so the 881px radar shows fully
- [x] Cyber Security quadrant icon changed to a shield (ShieldCheck)
- [x] Hide Radar / Technologies / Manage links on the sign-in page and welcome gate (shown after guest or account entry)
- [x] Sign-in screens: logo and radar name moved out of the top bar to above the login box
- [x] "Build with ♥" line moved to the bottom of the sign-in page itself, not under the login box
- [x] Hide the floating AI assistant on the sign-in screens; it appears after entering
- [x] Logo + site name + footer saved together, live on every page
- [x] User account settings: change email, reset password, suspend (admin)
- [x] Remove "Welcome to Tech Radar" heading from the welcome gate
- [x] Shrink and tighten the radar page header tabs, search box and filter panel to cut page height
- [x] Sign-in page only: larger site logo plus a radar-style backdrop (rings, axes, slow sweep beam)
- [x] Technologies page: radar-styled expandable cards + follow button with notifications
- [x] Interactive radar rings: click ring opens its details; filtering updates rings live
- [x] Sign-in screens: remove the language and colour controls from the top of the page (no header bar at all)
- [x] Radar page: remove the "Filter the radar" title and the Radar history / Over time links from the filter card
- [x] Radar page: clicking any quadrant/ring filter or a radar sector/ring label shows its technologies in a right-hand side list
- [x] Remove the unused space above and below the logo and site name (header and sign-in screens)

Verified live at 1280/375px: radar header 216px → 118px tall with the logo artwork unchanged (144px wide), sign-in logo 324px wide with no dead space, nothing clipped or overlapping, no horizontal overflow.

- [x] Dedicated page per technology, linked from technology details, with images and interactive details
- [x] Link to the "Over time" page beside the radar; ring side-list entries open technology pages
- [x] Reorganise technology detail panel and technology page (key facts, overview/rationale cards, collapsible guidance, sticky header)
- [x] Fill technology guidance (public facts) and marked placeholder owner/security/review values
- [x] Reduce the empty space on all four sides around the radar itself
- [x] Technologies page: fill expert, usage team and security approval with real values (no placeholder text)

Verified live at 1280/721/375px: radar card 881×797 → 881×730, circle 632px → 661px, gap above/below the circle 100px/66px → 35px/35px, "Over time" moved into the card corner with no label clash, no horizontal overflow. Database check: 0 rows contain "placeholder", 0 rows missing champion/teams/security/review; confirmed on /technologies and /tech/docker. Champion and team names are illustrative samples, not the user's real staff — replace from the pencil button or send the real list.

- [x] Fill alternatives, official links and timeline for each technology; check on phone
- [x] Technology management page: add new technologies and update them from a log, auto-linked to radar and tech page
- [x] Save followed technologies to the signed-in account (sync across devices)
- [x] Followed technologies report window (section, status) with alerts on status/security approval change
- [x] Sign-in page only: raise the logo and site name slightly toward the top

Verified live at 1280×1800, 721×922, 1280×900/880/780/620, 375×900/812/600: brand lifted 36px on the user's preview height, 24px on tall phones and mid-height desktops, 12px on phones, and no lift where the column is already flush with the top; the sign-in box and footer never moved and the app-page header logo is unchanged.

- [ ] Replace sample expert/team names with real ones (blocked: waiting for the user's list)

## Attached command plan (05–28, one at a time with verification)

- [x] 05 SSO readiness, invite-only domains, admin MFA, enforced SSO with admin recovery link
- [x] 06 Atomic replace/restore with snapshots, dry run, double confirmation, idempotency
- [x] 07 Import modes, limits, row error report, checksummed versioned backups
- [x] 08 Single checked edit path, derived status, required reasons, append-only change events
- [x] 09 Save results, rollback, conflict prompt, no premature success, double-submit guard
- [x] 10–25 done; [ ] 26–28 — continue in order after the user reviews each command's results
- [ ] 05 server-side limits: domain allowlist and MFA are checked in the app, not yet in the database (needs follow-up command); real SAML provider registration needs the company IdP metadata (blocked on user)
- [x] Correct monthly review: Nomad Adopt→Trial, GPT-4 → proper section + current name
- [x] Every monthly review recommendation must state its source or note it relies on general knowledge only; show clearly on What's New

## جديد 2026-10-15 13:04

- [x] «ما الجديد»: زر قبول/رفض لكل ترشيح/توصية على حدة (وليس قبول المراجعة كاملة) — في MonthlyAiReview
- [x] «ما الجديد»: زر قبول/رفض لكل اقتراح على حدة
- [x] إعادة ترتيب شريط التنقل + تحديد ما يظهر للأدمن/المحرر/المشاهد (image-8)
- [x] نقل شريط الحلقات داخل الصف الأعلى مع مسافات (image-9)
- [x] نافذة تفاصيل التقنية مربعة في المنتصف (بناء سليم، يتبقى تحقق بصري)
- [x] إعادة تنظيم شاشة الأدمن (/manage): دمج المتصلات وترتيب منطقي حسب سير العمل (اعرض المقترح على المستخدم أولاً)
- [x] Show the word "Ring" before the four ring filters in the radar filter row (currently sr-only).
- [x] "Ring"/"Quadrant" captions styled as the same chips as the filters they introduce, with a slow colour drift (verified at 1280/622px, EN+AR, no overflow)
- [x] Require admin two-step sign-in + setup guide
- [x] Diagnose/fix 17 failed AI calls; show error code on Governance page
- [x] Test Fast mode with long questions; fix cut-offs/empties
- [x] Diagnose 'unparseable' AI reply; show clear message
- [x] E20E Hub theme + font option (kept alongside the old themes)
- [x] Theme & font pickers moved to the top of the radar settings (own Save, layout editor keeps its own)
- [ ] Publish to radar.e20e.tools (requested 2026-10-19 09:08 UTC) — publish scheduled; as of 09:15 UTC the live site still serves the previous build (stylesheet hash and app code unchanged, no E20E Hub tokens), so the new theme and the reordered settings screen are not visible there yet. Re-check shortly or re-request publish.

## 2026-10-19 Finish partly built features (plan approved; no publish, no live data changes)

- [x] F4 · F1 · F9 · F8 · F6 · F7 · F5 built and tested on preview
- [x] Publish — superseded: published 2026-10-31 23:05 UTC to the hosting subdomain (custom domain radar.e20e.tools still not connected)

- [x] Improve 'SSO & account access' settings screen and verify it works
- [x] Add a radar-specific permission matrix under People & access without changing role permissions — 15 responsibilities verified in signed-in admin preview at 1280px and 761px.
- [x] Add an admin-controlled guest-entry switch under People & access; preserve public read-only radar data — toggle/Save state and disabled guest entry (including stale guest session) verified; 41 tests pass, latest build OK. Saved-setting persistence not exercised because preview and live share settings; no live settings changed or publishing performed.
- [x] Browser tab: E20E brand mark as the site icon + tab title 'E20E Tools - Technology Radar' — verified on preview (title, three icon links, all icon files 200, old default icon removed); preview only, not published.
- [x] Integration Center: each group now has a clear heading and a one-line description (AI model, SSO & account access, directory connector, team channels, chat platforms, code & work tracking, API keys, external references) — verified signed-in as admin in English and Arabic at 1280px; preview only, not published.
- [x] Remove the "AI analyst" card from Manage → AI — card deleted from manage.tsx; AI limits & usage and answer-ratings sections kept; verified signed-in as admin at 1280px (no "AI analyst" text, no page errors), lint clean, build OK. Preview only, not published.

- [x] Reorder Manage navigation with consistent icons; Requests, Governance and report export render inline. Verified signed-in English/Arabic, 1280/798/390px with no page errors or horizontal overflow; 25 tests pass, lint clean, build OK. No live data changed or publishing.
- [x] Translate the AI suspension history table and release button fully into English (admin page)
- [x] Persist AI suspension history (account, reason, times) in the database so it survives restarts — verified in the admin preview; not published

- [x] Fix prompts 1–8 (rate limits, budget race verified, chart styles, logging, pagination, shared admin check) — not published
- [ ] Replace sample technologies with real radar data (source: original site public list or user export)
- [x] Check how the test weekly summary looks in the notification bell
- [x] Removed "AI analyst" from the Analyze menu (desktop dropdown, phone sheet and quick finder) while keeping the /analyst address working; fixed two crashes on that page caused by monthly-review draft rows (unknown kinds and missing evidence/criteria lists). Signed-in EN/AR menus, phone sheet and quick finder verified; typecheck, lint and build OK. Not published.

- [x] Rebuild Workspace menu: remove duplicates, merge similar items
- [x] Rebuild requests system from scratch, unified in one place, then test it

## 2026-10-22 Publish reviewer display-name fix

- [x] Fresh security scan (18:46 UTC): one info finding, already ignored by user (public radar_config read); no critical findings.
- [x] Publish requested for https://radar.e20e.tools; live site served HTTP 200 with the correct tab title, and the published requests page file (requests-DI00dR_G.js) contains request_reply_authors plus the display-name/You/Reviewer labels, so the fix is deployed.
- [ ] Reviewer names seen on a live request reply in the browser — blocked: no request with a reviewer reply exists, and creating one would write test data to the shared live database.

## 2026-10-22 Publish top-menu changes

- [x] Fresh security scan (19:46 UTC): one info finding, already ignored by user (public radar_config read); no critical findings.
- [x] Publish requested for https://radar.e20e.tools; live site served HTTP 200 with the correct tab title, and the published app code (index-B6fMscuM.js) contains the new default menu — Analyze group leading with whats-new and the group labelled Requests/الطلبات — so the menu changes are deployed.
- [ ] Arabic and phone rendering of the new menu on the live site — not checked after publish.

## 2026-10-22 Self-review check

- [x] Own ring-move request: review actions enabled once a reason is typed
- [x] Quorum 2 distinct approvers + self-review rules verified (tests + database rules)

## 2026-10-29 Security fixes FIX-01..03

- [x] FIX-01 admin credential four-eyes + audit
- [x] FIX-02 ADR repo allowlist
- [x] FIX-03 emergency sign-in limits
- [x] FIX-04 assistant history screening
- [ ] FIX-05 vault secrets (blocked: platform refused vault access for the agent)
- [x] FIX-06 legacy import removed
- [x] FIX-07 Git sync hardening (mode kept "direct" until admin switches to proposals)
- [x] FIX-08 public settings allowlist
- [~] FIX-09 stage 1: strict CSP Report-Only + reports, HSTS, Permissions-Policy, embed path (switch to enforced after one week of reports)
- [x] FIX-10 small hardening batch
- [x] FIX-11 logic fixes
- [x] FIX-12 database review (admin MFA currently off by earlier choice)
- [ ] ADR approved repositories (waiting for the repo list)
- [x] BOARD-01 board data model, permissions, rules and tests
- [x] BOARD-02 board members screen
- [x] BOARD-03 meetings, agenda, candidates, propose buttons
- [x] BOARD-04 attendance, quorum, decisions, notifications
- [x] Directions and actions tabs (document BOARD-06 core)
- [x] BOARD-06 direction labels, four-quarter summary, public page
- [x] BOARD-05 minutes, apply decisions, exports
- [x] BOARD-07 scheduling, reminders, help, final tests
- [x] Published board review screens + 8-page booklet to the live site (2026-10-29)

## 2026-10-29 Latest board security recheck

- [x] Basic checks rerun; zod 4.6.6 + seroval 1.7.3 eliminate scanned production advisories (CDN xlsx unscanned). Board audit fixes: atomic application/event attribution, immutable decision-linked citations, term-valid officers, locked/cross-meeting direction protection, serialized scheduler. Migrations 0019–0021 applied to shared live database; client changes unpublished. 28 focused tests + rollback-only backend probes pass; lint/build clean. Full suite: 433 pass, known ingestion throttling failure persists. Governance unchanged; temporary test rows rolled back.
- [ ] Deep scanner results pending; review and address findings when completion notification arrives. End-to-end populated board UI and concurrent-session tests not exercised; no isolated database available.

- [x] Board DB test setup: throwaway local database so board permission tests run in the test suite
- [x] Governance view: recent board decisions with short reason, authorized users only
- [x] Updated PDF help booklet: retained the original eight pages and added matching English/Arabic Governance pages covering health checks, newest eight decisions, 140-character reasons, Riyadh dates, admin-only visibility and separate review policies. All ten rendered pages inspected; no new clipping/overlap issues; preview download matches exactly. Publishing requested.
- [x] Confirm live booklet deployment — live download returned HTTP 200 and the updated ten-page PDF on 29 October 2026 at 23:16 UTC.
- [x] Read the uploaded security-and-board-review-2 instructions; the new FEATURE-01/02 commands are separate from the booklet request and have not been started.

## Feature switches FEATURE-01 / FEATURE-02

- [x] Registry of 46 services; additive storage and audited atomic admin changes; server-function/API/job gates plus direct optional RPC/write protection. Core services remain on.
- [x] Live client state, page/menu gates, staged bilingual admin settings, dependencies and history; Governance/permissions/help guidance. Controlled booklet download retains ten pages.
- [x] 78/78 disposable-database permission tests (none skipped), 46 focused unit/navigation/admin tests, build OK. Signed-in staging/discard, reason guard and dependency prompt checked in EN/AR at 1280/375px without page overflow or runtime errors. No live switches saved; no publishing.
- [ ] Remaining acceptance verification: actual UI save/read-back and disabled API/job responses against isolated app settings; exhaustive optional entry-point audit and component/role tests. Blocked for live toggle QA because preview/live share settings; do not toggle production services during tests.

- [x] Test feature on/off effects on other features and data
- [x] Test AI board summary draft + board-member confirm when a decision exists
- [x] Browser-test "Refresh & download template" Excel file
- [x] AI advisory opinion on new/edit technology requests (best quadrant/ring, radar fit) for requesters and admin reviewers; admin keeps final decision
- [x] Remove Board review section (code + data)
- [x] Dropped the 9 empty Board tables and 45 Board functions after publish (approved 2026-10-30; empty-table guard in migration)
- [x] Help booklet rebuilt without Board review: eight pages, the two Board pages removed and the English/Arabic Governance pages rewritten (section 06) to cover health checks, disabled services, admin change review and the separate Requests policy. All eight pages rendered and inspected; download route serves the new file; copy saved as e20e-tech-radar-help-booklet_v3.pdf. Unpublished.

## Oct 30 plan

- [x] Direct edit, map/inspector examples, admin-decides requests, editions removed, quadrant permissions, Settings rename, services review, AI opinion on forms, Arabic removed (backup in Files)
- [x] Publish — requested and scheduled 2026-10-31 23:05 UTC; site responds 200 at the hosting subdomain
- [x] R07 recheck: feature switches fail closed (stale cache, failed marker → non-core 503//unavailable, throttled log, jobFeatureAllowed)
- [x] R08 Git sync hardening (rate limit before auth, fail-closed 503, allowStaticSyncSecret switch, key prefix audit, workflow RADAR_SYNC_KEY)
- [x] R09 real CSP nonces — implemented, unpublished; results and test-safety incident in docs/archive/r09-page-protection.md.
- [x] R10: least-privilege grants applied live 2026-10-31 (migration r10_least_privilege: TRUNCATE removed from anon/authenticated, unused SELECT/INSERT/UPDATE/DELETE revoked); generic error messages closed via src/lib/safe-db-error.ts dbError() across ~27 server functions; 566 unit + 280 DB tests pass. Follow-up: sanitiser still passes some technical codes (e.g. schema_cache_error) — needs an allowlist.
- [x] R11 role privacy applied live 2026-10-31 (migration 0045); live read-only checks pass; publish off
- [x] Team owner id hidden from non-admins (live); admin teams list uses team_owners_admin
- [ ] R12 CI green — test copy: lint fixed (43 format errors), migrations, 559 unit, 280 permission tests pass; blocked: build tool pin (vite 8.1.5) audit advisory needs decision
- [~] R13 editions retirement — redirects + 410 API in place; dashboard "changed since edition" filter hidden by decision 2026-10-31 22:38 UTC; Atom feed still reads frozen edition data (awaiting decision)
- [~] R14 committee leftovers — stale "committee" error text fixed; quorum field kept at 2 per standing rule; "(not used)" label and retired assignment reads still awaiting decision
- [x] R16 Arabic leftovers cleanup: 786 identical ternaries collapsed (83 files), FeatureDefinition/rate/recovery/role messages single-language, sync strips *Ar (import already did), DB rehearsal staged + 7 isolated tests pass, unit suite 527 pass. dict.ar/embed-RTL/monthly-review ar and 304 differing ternaries documented as remaining (docs/archive/r16-arabic-cleanup.md). Production install awaits approval.
- [x] R17 lighter realtime: per-audience channels (visitors→radar_items_public, role holders→radar_items), config events refetch config only, single-row payloads applied via realtime-apply.ts, debounced 500ms refetch fallback on incomplete payload or >20 events/500ms burst; pendingCfg/inflight untouched. 6 new unit tests; 535 unit tests pass, 0 fail.
- [~] R18 partial: isStaff→hasRole renamed everywhere + "Your account has no access yet" message; listMembers uses admin-only member_activity_stats SQL aggregation (staged rehearsal supabase/tests/r18-member-stats.sql, 5 isolated tests pass, legacy fallback until installed) + mapMemberStats unit tests. OPEN: replace window.prompt askReason with accessible ConfirmDialog (reason 3+ chars, cancel keeps draft) + its cancel test.
- [x] R21 item discussion (rehearsal, not installed): item_comments table + definer-only writes (add/edit 15min/hide/unhide), 10/hour rate limit, follower + champion-mention notifications (discussion kind), feature switch "discussion" (on, signed_in), UI section on /tech/$itemId with safe-link plain text. 11 isolated DB tests + validation unit tests pass; 572 units, 280 isolated regression incl U12 (stale "Admins only" expectation fixed to "No access yet"). Install steps: docs/archive/r21-item-discussion.md.
- [x] R21 five install blockers fixed in rehearsal (literal mention match, blank legacy title, scoped author names, live feature-defaults rebuild, single shared notify_users); 15 R21 DB tests pass.
- [x] R22 screens: Used by chips + legacy note, Teams/suggestions admin, Settings → Reports Hold compliance tab; team_usage switch; 7 DB + browser acceptance pass.
- [x] R21+R22 install — shared notify_users, R21 and R22 migrations applied live 2026-10-31 in order, screens linked, both switches ON (audited)
- [x] R23 approved one-off dependency/workflow review — e20etools/technology-radar main pinned to 95132c4; 488 tree entries, five inspected files, no detected current Hold indicators in manifest/lock/workflows. Report flags older dependency snapshot, CI safety drift and legacy sync template. Not a full source/history/infrastructure or vulnerability certification; no changes/sync/link/publishing. See docs/archive/r23-repository-readiness.md.
- [ ] R23 ongoing automated/full-infrastructure coverage — not implemented; additional deployment repositories/scope and read-only runtime setup require approval. One-off selected snapshot review completed separately.
- [x] R24 data retention — approved periods installed live 2026-10-31 (migration r24_retention, service_role only, dry-run default, no cron/scheduled job); no deletion run. OPEN: empty _dry_run value falls into the delete path instead of rejecting; equal-timestamp keep-20 case and admin-log/radar-history survival untested.
- [x] R21 migration review: review rehearsal SQL + safe-install requirements (no install/activation/publish/deletion).
- [x] R21 browser test: two test accounts on disposable DB — post, reply, hide, notifications (no activation/publish/deletion).

- [ ] Live check: real notice to a test account only — postponed by user (needs a test account)
- [x] Steps 5–7: shared notification piece, R21, R22 installed on live database; both switches OFF
- [x] Step 8: screens linked to installed R21/R22 database (switches OFF)
- [x] Switch-on + publish done 2026-10-31; live signed-in page checks run 2026-11-01 (24 pages 200, 0 console/page errors, search + tech detail + /embed OK)
- [x] Switch ON discussion + team_usage (done, audited; publishing off)
- [ ] Live notice test on hold (user instruction 2026-10-31 22:06 UTC): send no notification of any kind until Khaled supplies the actual test account email. Outbox verified quiet: 72 rows, 0 unprocessed, newest 2026-10-30 23:49 UTC.
- [x] Dashboard: "Changed since edition" filter option hidden (2026-10-31 22:38 UTC); general news summary untouched. Guard test src/lib/dashboard-news-summary.test.ts.
- [x] Quorum field labelled "(not used)" beside the existing label; value unchanged (2), no database change.
- [x] R09 strict page protection: local nonce enforcement/10 paths/details/probes verified; 6 focused and 557 local units pass, build/lint OK. Unpublished, no migration; broad test commands unexpectedly included live-backed analytics (possible visitor-activity writes, no cleanup). Hosted authenticated/hosting-injected scripts still unverified; see docs/archive/r09-page-protection.md.
- [x] Signed-in acceptance on the published site (2026-11-01, khaledccie@hotmail.com): 24 pages 200, 0 console errors, 0 failed responses; search, tech detail, /embed and /editions→/history redirects OK. No problems to report.
- [x] Fix open security findings on teams/team_usage reads (2026-11-01): migration 0048 replaced USING (true) with `auth.uid() IS NOT NULL` on both read rules; live check — signed-in reads team names and usage logs (200), owner id denied (403), visitors denied (401). Both scanner findings cleared; guard test src/lib/teams-read-boundary.db.test.ts (5 tests).
- [x] Isolated suite green (2026-11-01): default `test:db` 280 pass / 0 fail (12 files); r24-retention runs explicitly (4 pass) because it deletes fixture rows; r22-browser + r21-discussion-browser 2 pass; unit-only suite 595 pass / 0 fail.

- [ ] Re-open new sign-ups after 6h (paused 2026-11-02 ~16:00 UTC; reopen ~22:00 UTC / 01:00 Riyadh) — needs user to ask

## AI budget hardening (steps 1–9, one isolated draft per step)

- [x] Step 1: every AI reply capped at the stored per-answer limit (src/lib/ai-budget.ts capOutputTokens); no silent minimums.
- [x] Step 2: monthly review split into token-limit-safe groups sharing one budget hold per run (ai-batch.server.ts runProviderBatch).
- [x] Step 3: token counts read from both provider reply formats; a missing count is estimated and flagged, never stored as zero (ai-usage.ts, tokens_estimated).
- [x] Step 4: atomic worst-case cost holds — ai_hold_cost / ai_hold_raise / ai_finish against the monthly dollar limit; abandoned holds released (ai-cost-hold.db.test.ts).
- [x] Step 5: unpriced model refused under a dollar limit (code model_unpriced, model named), cost NULL with no limit; each usage row stores the model actually called; admins get ai_unpriced_models().
- [x] Step 6: a failed usage/cost write is retried once, then safe-code logged and recorded as an audited unsettled marker; the caller withholds the result (ai-settle-failure.test.ts).
- [x] Step 7: AI insights and the committee summary confirmed on the shared budgeted provider path; the failure logging from step 6 merged.
- [x] Step 8: src/lib/ai-entry-points.test.ts (88 tests) proves registration, guards, budgeted path and pricing-model match for all seven entry points; pricing mismatches fixed (suggestPlacement plus the assistant/analyst/batch jobs now name the model they call).
- [x] Step 9: the scheduled monthly review names the model it calls — migration 0065_ai_scheduled_model_pin adds the three-argument ai_begin_scheduled (service_role only), beginAi passes _model for scheduled runs, and four new database checks in ai-cost-hold.db.test.ts cover pricing, refusal naming, the no-model fallback and role denial.
- [x] Step 9 approved by Khaled 2026-11-03; AI budget hardening plan complete. Accepting this draft is the remaining action (user decision).

- [ ] API health monitoring (uploaded brief) — review and propose plan after Security page check
- [ ] Centralized error monitoring (uploaded brief) — plan with API health monitoring

- [x] Tablet-width check (all six themes, light+dark, signed in)
- [x] RTL check (forced): radar, Settings, admin, dialogs, tables in all six themes
- [x] Dark mode check at desktop + phone, all six themes
- [x] Dark-mode check at tablet width (all six themes)
- [x] Dark-mode recheck of expanded technology details (desktop + phone, six themes)
- [x] Add/edit technology windows in dark + forced RTL, six themes

- [x] فحص أداء التطبيق المنشور وزياراته (11 زيارة/30 يوم، TTFB ~2ث، LCP ~5.3ث، خطأ ByteLengthQueuingStrategy ×2)
- [x] إصلاح بطء التحميل الأول: تأجيل خطوط السمات (8 عائلات) والخلفيات المتحركة حتى الخمول؛ الفيديو كان مؤجلًا أصلًا؛ تحقق متصفح، دون نشر
- [ ] تحسين فهرسة محركات البحث للتطبيق المنشور لمستخدمي E20E Tools (طلب 22:31)
- [x] تحليل بطء استجابة الخادم الأولى: cold start هو السبب؛ أُخرجت recharts من الرسم البياني للبدء البارد (تحميل كسول) — تم
- [x] تحسين فهرسة محركات البحث: خريطة موقع ديناميكية + robots + noindex — تم (تصل للموقع المنشور عند النشر القادم)
- [ ] نشر ثم التحقق من sitemap.xml وrobots.txt على الموقع المنشور (طلب 22:43)
- [x] نشر + التحقق من sitemap.xml وrobots.txt على الموقع المنشور — تم (200، 37 رابطًا، بلا صفحات خاصة)
- [x] تحسين الإقلاع البارد: إخراج react-markdown/highlight.js وjs-yaml من رسم البدء البارد — تم وتم النشر

- [x] Footer credits editable in Settings (text + links)
- [x] Remove History and API links from footer on all pages
- [x] Nov 6 Step 4: /requests rebuilt (header/KPIs, segmented tabs, 4-step wizard, request cards/table + drawer, review queue split view). Not published.

- [x] Promo video (English, voiceover, tech music, feature screenshots)

- [x] Remove floating Help (assistant) button at bottom of pages

- [x] Long promo video (1-2 min, 70% app screens, TAQNIA.ME credit)
- [x] Replace Help booklet PDF with uploaded user guide
- [x] Test every AI feature and fix failures
- [x] Add deployment guide (on-prem data centre / cloud) to repository, English
- [x] Add My requests screen to long promo video (keep 1–2 min)
- [x] Create 4 accounts and suspend other non-admin accounts
- [ ] Remove khaledccie admin — waits on admin@e20e.tools signing in (app blocks self-suspension)
- [x] Clear old requests/security/log/event data
- [x] Fill empty technology fields (strategy objective)
- [x] Settings → Users: switch to turn guest access on/off
- [x] Review booklet/guide/video, then publish site updates
- [ ] Price openai/gpt-6-astra — waiting for real input/output prices

- [x] Free AI model only (awaiting choice)
- [x] Check updated Help page in preview
- [x] One AI model for all AI features + test each
- [x] Remove safe Lovable references from public site and repository docs; explain required code references
- [x] Review docs/DEPLOYMENT.md + README self-hosted/container/cloud instructions for completeness/accuracy
- [ ] Run Docker Compose setup from deployment guide and verify app in container — BLOCKED: no container engine in this workspace; needs owner machine/CI

- [ ] Verify published site: guests cannot access any AI service
- [x] Committee minutes email: server builds PDF, no caller-supplied attachment
- [x] Clean standalone copy delivered (technology-radar-clean.zip)
- [x] Add human-review confirmation step (security + licence checkboxes) before applying AI placement suggestion to the form
- [x] Retry once on empty AI reply in placement suggestion (published; tested without saving)
- [x] Nov 11 Signature themes batch 1/3: shared stage engine (registry, paired personal radar styles, once-per-load entrance, blip life, gallery) + Architecture Strata, Warp Transformation, Mission Control. Visual only; no DB/permissions/routes/data changes; not published.
- [ ] Signature themes batch 2/3 (next message from owner).
- [ ] Signature themes batch 3/3 (later message from owner).

## Users & permissions rebuild (approved 2026-11-12)

- [x] P1+P2 applied live 2026-11-12 as `0099_perm_foundation` (byte-identical to tested file; 4 quadrant groups, 27 services)
- [x] P3 Users page: `0100_perm_user_groups` applied live (byte-identical); group picker, direct admin-set passwords (audited, sessions revoked), delete non-admin accounts
- [ ] P4 Groups page + editable Permission Matrix built (Settings → Groups & permissions); DB change staged `supabase/pending/perm_groups_matrix.sql`, 9/9 disposable tests — applied live as 0102 (byte-identical), not published
- [x] P5 Page/menu service gates (hide only on explicit No access; needs P4 live to take effect). Server data gates stay role/RLS based
- [x] P6 Change log tab + CSV, Help updated, admin browser check (no saves). Live save checks wait for P4 approval
- Known unrelated: U12 editor browser acceptance times out waiting for "Add technology" (fails without the new change too)
- [x] Server-side "No access": staged `supabase/pending/perm_server_enforcement.sql` (7/7 isolated DB tests); server actions check the service via featureGuard once applied — applied live as 0102 (byte-identical), not published
- [x] Technology lock: view-only technologies show a lock and hide Edit (active once server change is live)
- [x] Users: Access panel, group filter, initial groups, password generator, typed-email delete; Matrix: "Has now" column, batched service save/discard, Sync quadrant groups
- [x] Editor/viewer isolated browser test (`perm-roles-browser`) passed: editor denied page + locked item, viewer unchanged
- [ ] Resend invite — not applicable: accounts are created with a password, no invite path exists

- [x] Click-test new admin buttons (create account, groups, permission saves) on disposable copy only
- [x] Security review 12 Nov: per-account limits, fail-closed anonymous writes, 12-char passwords, env test, noUnusedLocals
- [x] Archy 3D guide replaces chat launcher (English, signed-in only)
- [x] Verify Archy greeting bubble + voice after first click

## Shared night mode

- [x] Add shared Appearance display mode with preview, Save/Discard and isolated account/guest checks (13 unit tests, 4 projection tests, desktop/mobile Save and guest read-back passed).
- [x] Apply approved display-only siteMode projection byte-for-byte as 0104; settings digest, owner/grants/search_path unchanged; no production settings changes or publication.
- [x] Let every account and guest toggle night mode locally without changing the saved design or production settings; desktop/mobile toggle and reload checks passed with unchanged settings digest.

## Appearance organization

- [x] Group all 17 themes together, separate six Settings styles, colours, fonts, radar/details and display mode; preserve options and Save/Discard.
- [x] Verify all choices, navigation and draft interactions on desktop/mobile (36 unit tests and isolated browser Save/Discard/reload passed), without production writes or publishing.
- [x] Recheck Appearance at 1280/719/390/320px: seven category destinations, 17 themes, six Settings previews, light/night screenshots and no horizontal overflow passed on disposable data. Existing Save/Discard/reload and guest read-back passed on rerun; the first expanded run had an intermittent later header-toggle assertion. No confirmed layout defect, production settings writes or publication; browser coverage expanded only.

## Improvement batch F (requests transparency + Teams)

- [x] SLA targets (Settings → Requests), stage tracker, chips, overdue-first queue, admin overdue line
- [x] Bilingual linked requester notices for every stage; opt-in "Request updates" email (held)
- [x] Teams channel type: secret-name only, host allowlist, test-before-ready, queued Adaptive Cards
- [x] Disposable rehearsal, live additive migration 0109 (byte-identical), docs `docs/archive/IMPROVEMENT-BATCH-F.md`
- [ ] Release request email — waits on the owner's real test email and explicit release approval
- [ ] Turn on Teams — waits on the owner adding the `TEAMS_WEBHOOK_URL` secret and approving activation

- [x] Expired session on Security page redirects to sign-in
- [x] Fix security e2e browser page-load timeout and rerun full suite
- [ ] Browser-test OpenAI setting, sample question, and keep OpenAI as live provider
- [ ] Allow openai in ai_begin_attributed (awaiting owner approval), then retest assistant question
