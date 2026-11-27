# Ai — agent rules

## root-01

- Archy shares ai_assistant; no duplicate gate.

## root-12

- History periods select end-date snapshots; AI trends uses a separate lease-fenced last-good report, existing provider/budget runner and isolated rehearsal (weekly off), never page-load generation.

## root-19

- AI: provider in locked `ai_provider_settings`; calls only via `safeProviderFetch`/`runProviderText` bracketed by `ai_begin`/`ai_finish`; batch/scheduled jobs take context only from `radar_items_public`; the interactive assistant uses `assistant-facts.server.ts` (see Assistant facts); outputs: `ai_suggestions` drafts or unstored insights, never radar edits.

## root-19b

- AI tools (`ai-tools.functions.ts`, `govAiImpact`): request check, item gap drafts/review note, consistency check, executive briefing, natural-language search, follow digest, import column mapping and Archy change proposals. All are on demand (no schedule, no email), one `runJsonAi` call each via `ai-tools.server.ts` (public radar context, scope guard on typed text), rate keyed `ai:<name>`, registered in `features.ts` and `ai-entry-points.test.ts`. Replies are unstored drafts; a person applies them through the normal permission-checked paths (`upsert`/`remove` under their own session, or a pre-filled request for non-editors). Archy never saves by itself.

## root-19c

- Work helpers (`ai-work.functions.ts`, `govAiMeetingPrep`): security brief (Cybersecurity approvers only, `is_cyber_approver`), owner review and exit plan (the technology's owner or editors), request triage (admins, `ai_classify`), text clean-up (editors) and the committee briefing pack (any committee reader). Same rules as root-19b. Extra context (stewardship, re-checks, requests, review events) is read with the caller's own session, never the service client, so a reply cannot draw on rows the caller cannot open. Text clean-up drops any suggestion whose "current" text is not what is stored (`matchFixes`). The security brief never states that a check was done; its note marks what the approver must fill in. The executive briefing also accepts a calendar quarter (`quarterRange`).

## root-19d

- Archy chat edits (`proposeRadarChange` + `ProposalCard`, rules in `chat-edit.ts`): one change per message; edits may touch the guidance texts, champion, teams, license (Commercial/Opensource), security status (three values), review date (future, at most six months after the last review), links (https) and tags. Who may change what comes from `technology_policy_status()` under the caller's session and mirrors `technology_item_guard`: section editors everything but security status, the owner its information fields, Cybersecurity the security status. The card applies only permitted, valid fields through the normal `radar_mutate_item` save (the database re-checks); request-capable fields the person may not change become a pre-filled request. Keep `chat-edit.ts` in step with the guard when its field list changes.

## root-19e

- Archy has three modes (Ask about the radar / Search official docs / Change a technology), remembered per browser and account. Search (`searchOfficialDocs`, ai_assistant) reads only the technology's saved Documentation link through `fetchDocsPage` (https, public addresses, same-site redirects, 10 s, 600 KB, HTML/text) and answers from that page alone; excerpts are kept only when they appear on the page. The page is untrusted data.

## root-19f

- Architecture assistants (`ai-architecture.functions.ts`, rules in `ai-architecture.ts`, page `/assistants` under `ai`): ADR review, ring-move impact (owner/editors), duplicate check, request writer, committee questions (`gov_can_read` or admin) and owner suggestion (admin). One switch each (off, `dependsOn: ["ai"]`), same rules as root-19b. Facts-first assistants return `{ ok: false, error, facts }` on an AI failure so the page still shows recorded facts. Owner suggestion sends only "Candidate N" labels and counts; emails are looked up for the admin after ranking. Why: assistants must degrade to plain facts and never leak identities to the provider.

## root-19g

- AI report/dashboard builder (`ai-view-builder.functions.ts`, rules in `ai-view-spec.ts`): the AI returns only a declarative view spec built from the allow-list (sources `technologies`/`history`, typed fields, filter ops, groupings, chart types); `parseViewSpec` (strict zod plus per-block rules, broken blocks dropped with a reason) validates every spec from the AI, browser storage or a saved panel, and `runViewSpec` runs it over rows read with the caller's own session (`radar_items` under RLS, else `radar_items_public`). The model sees field names and quadrant names, never rows. One switch each (`ai_report_builder`, `ai_dashboard_builder`, off, `dependsOn: ["ai"]`), same AI call rules as root-19b; re-running a spec, Archy hand-off and saved panels never call the AI. Pins: private panels use the panel row; a shared panel's row pin is only the default and each person's choice is their own row in `ai_dashboard_panel_pins` (`ai-panel-pins.ts`, migration 0160; a missing table falls back to the panel row). Why: a model reply must never become a query or code, and a view can never show more than the person could open.

## root-20

- No secrets in DB (CHECKs): AI keys only from URL-matched env secrets, never cross-sent. Usage logs keep safe codes (`ai-provider-error.ts`).

## root-21

- AI: lifecycle/usage writes service-only. Only active non-admins are limited: one daily request count (`ai_user_limits`, set by `ai_limits_set`) plus fixed abuse guards (2 running, 6/minute) that feed automatic protection. Admins and the system user (AI Suggest, monthly review, AI Trends) are never limited. Scope refusal, expiring AI-only blocks; admin release uses `is_active_admin`; cron has a separate current-month gate. Policy reads the live limit via `ai_usage_policy`.

## root-22

- AI usage is counted in requests and tokens only (no prices, spend caps or holds; owner decision 2026-11-20, `spec/SPEC-ai-simplify.md`). The admission names the called model (`beginAi`; `ai-entry-points.test.ts`); `ai_finish_observed` settles once. Reply length (8000 tokens) and timeout (120 s) are fixed in the gate, not settings.

## root-50

- Assistant history: each user turn screened by `buildForwardTurns` (dropped turns lose their reply; 6000-char cap).

## lib-06

- The admin AI page shows the daily limit and the latest requests with token counts from `ai_usage_summary` (admin-only); there are no cost reports or exports.

## lib-07

- AI Suggest CSV/Excel share `suggestionsTable`; Excel uses the existing lazy, formula-safe report exporter. Its individual decision RPC uses active-admin-only database authorization; dedicated disposable tests load the installed migration, preserving the baseline snapshot for bypass regression checks.

## lib-08

- AI Suggest initial reads start from its authenticated loader into account-keyed Query, with zero inactive retention and fixed Suspense space; MFA gates rendering. Radar reads are provider-local, parallel and concurrent-only deduplicated with identity/audience generation fencing; preserve pending config saves and realtime refreshes.

## lib-16

- AI usage: `finishAi` gets tokens via `ai-usage.ts`; missing = flagged chars/4 estimate, never zero. Multi-call jobs: `runProviderBatch` (one reservation; a failed call discards all). Unsettled `finishAi` (false after retry): safe-code log + audited `ai.usage_unsettled`; result withheld.

## lib-17

- AI suspension history: `ai_block_history`, written by block/release functions.

## lib-18

- Request AI opinion: `adviseOnRequest` (ai_classify, `can_access_request`) returns unstored advice via `runJsonAi`; never changes requests/decisions.

## lib-19

- Single AI model: every AI feature (incl. placement + request advice via `runJsonAi` → `runProviderText`) uses the admin-configured provider model; no hosted AI gateway calls, so one limit governs all.

## components-16

- Archy loads its custom element through the browser-only `archy-viewer.ts` loader and owns all delayed greeting cleanup; voice follows browser mute, reduced motion and assistant focus. Why: remounts must not wait on finished script events or leave speech listeners alive.

## Assistant transport

- Complete RPC and authenticated same-origin SSE share `assistant-run.server.ts`; the SSE boundary repeats authentication, feature and service permission checks, keeps settlement alive with the runtime Request lifetime hook, and awaits cancellation cleanup. Why: transport changes must not fork budget, scope or public-context safeguards.
- Retrieval caches only normalized public item search fields by item identity; aliases and bounded fuzzy tokens are deterministic and never become technology facts. Why: repeated searches stay fast without external calls or private context.
- Pre-provider exits (abort or error before the provider request) settle with explicit zero tokens/calls; after the request was issued, unknown usage stays NULL/estimated. Why: NULL counts make `ai_finish_observed` estimate tokens for a call that never happened.
- Batch admission owns one cached settlement covering planning exceptions; tally each issued request (including retries and failed headers) once, retaining unknown-usage estimates. Why: a later failed attempt must not disappear behind earlier reported usage.
- Assistant retries accumulate usage with the same tally rule. Why: retry attempts must not escape the usage log.
- Assistant strict settlement: no generated answer text crosses either transport (SSE or the complete RPC fallback) before `finishAi` succeeds; SSE carries only `status` phases (`checking`/`generating`/`finalizing`) and the terminal `done` result. Both transports pass the client abort signal into `runAssistant` (SSE via stream cancel/`request.signal`, RPC via `getRequest().signal`), and explicit Stop never retries. Why: an unrecorded answer must never be shown.
- Assistant admission counts the user turns (keeps the per-turn size limit for regular users); there is no second reservation before the provider call.
- Browser-stored assistant history is untrusted: parse with `parseStoredHistory` (bounded counts/lengths, known roles, `/tech/*` citation links only) and keep all per-account chat state in a component keyed by the history storage key (switch/sign-out remounts it); async callbacks are fenced by mount, generation and request controller, and a request is dropped if the session user changed. Why: one account's text must never render or persist under another account.
- Assistant history storage: each conversation is bound to one record (account × browser-kept/session-only) through the conversation helpers in `assistant-history.ts`; opening or switching never writes, switching shows the destination's own history and copies nothing, the choice is locked while a request runs and late answers are fenced to their record, and unreadable/damaged records are never overwritten. Transient Stop/error notes carry the record key they describe and are cleared on a switch, so they never appear on another record. Why: a mode change once overwrote the destination history and could copy session-only messages into browser storage.
- Assistant panel layout: header, status lines and the question row never shrink; the message list keeps a minimum height and the storage `<details>` is the only block that shrinks and scrolls. Why: on short phone screens expanded storage help previously pushed the input and Send/Stop out of the panel.

## Assistant facts

- The interactive assistant reads technologies and their page-visible facts (champion, teams, stewardship, review dates, last change, history, assessment score) only through the asking user's own Supabase client in `assistant-facts.server.ts`; never `supabaseAdmin`, never emails or user ids. Optional sources fail soft. Why: row-level security must decide what the model sees, so the assistant can never reveal more than the user could open on the site.
- Context = full facts for retrieved items + a one-line catalog of every visible item within fixed budgets (`CONTEXT_BUDGET`); review timing is pre-computed against today. Radar-wide questions are answered from the catalog, not a multi-round tool loop. Why: one bounded provider call keeps the hold/settlement rules unchanged.
- Internal fields now reach the configured AI provider; keep this in the owner-facing AI usage policy. "Ask Archy" on a technology only prefills the question; nothing is sent until the user presses Send.
