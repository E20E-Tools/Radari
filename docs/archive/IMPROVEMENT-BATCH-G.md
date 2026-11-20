# Improvement batch G — Governance committee

Delivered in three parts. **Parts 1 and 2 are complete; part 3 is not started.** App **not published**;
no real email or Teams messages sent, and no committee notices queued.

## Part 1 — quorum, vote-tied outcomes, set-up guards, sample members, self-approval off

Live migration `drizzle/migrations/0111_batch_g_committee_part1.sql` (owner-approved), byte-identical to the
draft rehearsed on a disposable database (draft removed from `supabase/pending/` after applying).

### What users see

- **Settings → Governance committee** and **Committee → Members & roles:** "Committee rules" card —
  meeting cadence, **Committee quorum** (Automatic = majority of active voting members, recommended; or a
  fixed number 1–50) and **Majority rule** (simple, two-thirds, unanimous). Warning when the quorum can't be
  reached. Shared Save/Discard. Searchable in Settings ("quorum", "majority", "نصاب").
- **Set-up wizard** (when there are no active voting members): 1 Chair → 2 Voting members → 3 Secretary
  (optional, does not vote) → 4 Review → Save committee.
- **Readiness:** banner on the committee overview and meeting page, and a "Committee quorum" line in the
  admin attention overview, when active voting members are below quorum. "Open the session" is disabled
  and the database refuses to open a session (`no_voting_members` / `voting_members_below_quorum`).
- **Decision panel:** quorum status (present vs required), vote tally and result, the outcome suggested by
  the vote preselected with an explanation. Approving when the vote did not pass, or rejecting when it
  passed, needs an **override reason (≥ 10 characters)**; Defer / Request changes never do. The reason is
  shown on the item, in the minutes and in the decision register/CSV.
- **Sample members:** "Sample" badge; admin-only **Remove sample members**.
- English and Arabic (RTL), desktop and phone.

### Rules

| Topic         | Rule                                                                                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Two quorums   | `governance_policy.quorum` is the **retired** request-review approvals count (requests are decided by one admin since 0034); marked DEPRECATED, not shown as the committee quorum. The committee quorum is `committee_settings.quorum_mode` (+ `quorum` when fixed).                                               |
| Auto quorum   | `floor(n/2)+1`, n = active chair + member rows not recused on the item (part 2 fills recusals; `committee_member_recused` returns false today). Observers and secretaries never count or vote.                                                                                                                     |
| Vote result   | Abstentions excluded. Simple: for > against passes. Tie: the chair's vote decides if the chair voted for/against, otherwise **not passed**. Two-thirds: for ≥ ⅔ of for+against. Unanimous: no votes against (and at least one for). No for/against votes → `no_votes` (approving then needs an override).          |
| Authority     | `committee_item_record_decision` computes quorum and result server-side, stores `vote_result` / `override_reason`, audits `committee.decision_saved` (+ `committee.decision_override`). `committee_item_decide` delegates (no override); the pre-rebuild `committee_decision_save` now raises `use_item_decision`. |
| Recipients    | Samples, blank and `*.invalid` addresses are never recipients: `committee_email_deliverable` in `committee_mom_send_begin`, `selectRecipients`, and the shared `sendEmail` drops them before any provider call.                                                                                                    |
| Self-approval | `governance_policy.allow_self_approval = false`; `request_act` blocks an admin deciding their own request (verified), another admin can.                                                                                                                                                                           |

### Live row changes (owner-approved only)

| Change            | Before                  | After                                                                             |
| ----------------- | ----------------------- | --------------------------------------------------------------------------------- |
| Committee quorum  | `quorum = 0` (no check) | `quorum_mode = auto`, `majority_rule = simple`, quorum column untouched           |
| Self-approval     | `true`                  | `false`                                                                           |
| Committee members | 0                       | 6 samples (`is_sample`, `@committee-sample.invalid`): chair, 4 members, secretary |

Unchanged (verified after apply): meeting digest `5eaaf80a…`, agenda-item digest over the original columns
`70f52463…` (new columns all NULL), 1 meeting / 3 items / 0 votes, 24 radar items, no new outbox rows.
Three audit rows record the changes. Internal helpers are not executable by `anon`/`authenticated`;
`committee_rules_get` is not executable by `anon`.

### Removing the sample members

1. Settings → Governance committee (or Committee → Members & roles) → **Remove sample members** → confirm.
2. Samples never used in a finalized meeting, a decided item or a follow-up are deleted (with their votes
   and attendance in unfinished meetings); the rest are deactivated and stay in the record. Audited as
   `committee.sample_members_removed`.
3. With no active voting members left, the set-up wizard appears; add the real chair and members.

### Verification

- Units: `committee-rules.test.ts` (14), `email-sender.test.ts` (3), committee flow/i18n suites; full
  `test:unit` 1,659 + 86 pass.
- Disposable DB `batch-g-committee.db.test.ts`: 12 pass (migration rows, auto/fixed quorum, held guard,
  secretary excluded, override required/stored/audited, majority rules and ties, recipients, sample
  removal, optional email, retired form, self-approval).
- Isolated browser `batch-g-browser.db.test.ts` (EN/AR × 1280/375): sample badges, rules form, readiness
  banner + disabled Open session, sample removal, wizard, suggested outcome, override reason, saved override.
- `bun run lint` (0 errors), Prettier, typecheck.

### Not verified

- Real minutes email delivery (no live sends by rule).

## Part 2 — conflicts of interest, linked accounts, self e-voting, circulation, register, follow-up

Live migration `drizzle/migrations/0112_batch_g_committee_part2.sql` (owner-approved additive change),
identical to the draft rehearsed on a disposable database except the missing final newline (draft removed
from `supabase/pending/`).

### What users see

- **Conflicts of interest** panel on every agenda item: the member themself (linked account), the linked
  secretary or a committee manager records a recusal with a reason (3–500 characters); it can be withdrawn
  until the item is decided. The member who **requested** the item (request → linked account) is recused
  automatically; that cannot be withdrawn. Recused members show "Recused" in the vote list, their earlier
  vote is removed, and they are left out of the item's quorum and tally. Recusals appear on the decision,
  in the minutes ("Recused: …") and in the decision register/exports.
- **Linked accounts** (Committee → Members & roles, admins only): "Linked / Not linked" column and a
  search-by-email dialog to link or unlink a member's user account. Sample members can't be linked.
- **My committee votes** (`/committee-votes`, linked members only): open items of meetings in review, in
  session or out for circulation; the member casts or clears **their own** vote (in session once marked
  present, or during a circulation), declares a conflict, and sees their own open follow-ups. A vote the
  member cast themself is marked "own vote" and the secretary can't overwrite it.
- **Vote by circulation** (agenda item, meeting at Agenda or Review): deadline 1–14 days. Shows votes
  cast vs quorum and how many linked members voted; the decision form appears once every linked voter has
  voted or the deadline has passed, and quorum (votes cast) is met. Same majority and override rules as a
  session; the vote note ends with "by circulation". Cancel discards its votes. The session can't open
  while a circulation is open. An approved change decided by circulation can be applied straight away.
- **Decision register:** technology filter, vote and vote result, applied date, recusals; Excel, **CSV**
  (formula-safe) and **Export PDF** (browser print view with a register heading).
- **Latest committee decision** on the technology page, for any signed-in account: outcome, date and ring
  change only (no votes, comments, reasons, names or meeting).
- **Follow-up:** "Approved but not yet applied" panel (oldest first, days waiting, flagged after 7 days,
  Apply for radar editors) on the committee overview and Follow-ups; overdue follow-up rows highlighted;
  **Matters arising** on each meeting (unfinished follow-ups from earlier meetings, overdue first); admin
  overview line "Committee follow-up" (approved changes unapplied > 7 days, overdue follow-ups).
- English and Arabic (RTL), desktop and phone. Committee notices in the bell and notifications page link
  to My committee votes.

### Rules

| Topic           | Rule                                                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recusal         | `committee_member_recused` = a row in `committee_recusals` or the linked member is the requester of the item's source request. Requester rows are frozen (`kind=requester`) when the item is decided, removed if cleared. |
| Item quorum     | Auto quorum uses the active voting members **not recused on the item**; opening a circulation also needs that item-level quorum to be reachable and at least one linked voter (`item_below_quorum`, `no_linked_voters`).  |
| Own vote        | `committee_vote_cast_self` resolves the member from `auth.uid()` (`committee_my_member`); only own vote, never when recused; `cast_by=self` rows can't be overwritten by `committee_vote_set` (`self_vote_locked`).       |
| Circulation     | `committee_circulations` (one open per item). Decision via `committee_item_record_decision` after the deadline or once all linked voters voted; quorum = votes cast. Clearing the decision cancels the circulation.       |
| Public decision | `committee_public_decision(item)` returns outcome, decision, from/to ring and Riyadh date for finalized meetings, to signed-in, unsuspended accounts with the committee service; `committee_latest_decision` deprecated.  |
| Notices         | Only `committee_notify` (linked, active, non-sample, unsuspended, deliverable non-`*.invalid` accounts; bilingual; deduplicated), and only when `committee_settings.notices_released` is true (default **false**).        |
| Grants          | New tables: `SELECT` to `authenticated` under `committee_access()` RLS, `ALL` to `service_role`, nothing to `anon`; writes only through definer functions. Internal helpers are service-only.                             |

### Live state after apply

Read-only digests before and after apply (new columns excluded from the comparison):

| Data                           | Before = after                            |
| ------------------------------ | ----------------------------------------- |
| Meeting (1, status Review)     | `ab95e7be…`                               |
| Agenda items (3)               | `b07c46ce…`                               |
| Members (6 samples)            | `c662ed31…`, none linked (`user_id` NULL) |
| Votes (0)                      | unchanged, none                           |
| Committee settings             | `d1158c30…`, `notices_released = false`   |
| Radar items (24)               | `c417c043…`                               |
| Outbox / notifications / audit | 53 / 10 / 60 rows — nothing queued        |

New tables are empty; `anon` has no access; `authenticated` has only `SELECT` (no TRUNCATE/TRIGGER/
REFERENCES/writes); internal helpers and `committee_reminder_run` are not executable by `anon` or
`authenticated`; the member-facing functions are not executable by `anon`.

### Releasing committee notices (owner action, not done)

Circulation-open/deadline reminders and overdue follow-up reminders stay unqueued until the owner, after
supplying the real test account email per the live-notification hold, approves a one-row change
`UPDATE public.committee_settings SET notices_released = true WHERE id = 1;` (audited forward migration).
No email path is added; in-app only.

### Verification

- Units: `committee-followup.test.ts` (9), committee flow/minutes tests (technology filter, recusals in
  minutes), Arabic dictionary and hard-coded-English scan; full `test:unit` 1,675 + 86 pass.
- Disposable DB `batch-g-part2.db.test.ts`: 17 pass (columns/grants and no anon/TRUNCATE privileges, sample
  link refused, admin-only linking, recusal declare/withdraw/authorization and vote removal, automatic
  requester recusal and freezing, item quorum after recusal, own vote vs proxy lock, circulation open/
  cancel/still-open/decide/apply, `item_below_quorum`/`no_linked_voters`, ballot visibility, public-safe
  decision fields, held-session guard, notices held, sample removal keeps recorded samples).
- Isolated browser `batch-g2-browser.db.test.ts` (EN/AR × 1280/375): members + link dialog, conflicts panel,
  circulation opening/own votes/decision, matters arising, unapplied panel, register + CSV, admin KPI,
  linked-member ballot, technology card; no horizontal overflow; no committee notices queued.
- Part 1 browser suite still passes; the older `committee-flow-browser` suite was brought up to date with
  the batch G decision form (it predated part 1) and passes again.
- `bun run lint` (0 errors), Prettier, typecheck.

### Not verified

- Real notice delivery (hold closed by rule) and any email (none added).
- A live circulation or live self-vote (no live committee members are linked; samples can't be).

## Part 3 — not started

Pre-read packs and calendar invites, full-screen live meeting mode, editable generated minutes, KPIs.

## Part 3 — pre-read pack, calendar invite, live meeting mode, minutes draft, KPIs (built and tested; database change staged, not yet applied live)

- **Pre-read pack** (`/committee-pack/$meetingId`): managers (any stage) and linked, active members (past Agenda). Agenda, proposals, current ring, latest approved assessment, links, request attachments as 15-minute signed download links (created only after the pack RPC authorized the caller) and up to five earlier finalized decisions on the same technology. No votes, attendance, comments or people. Print / Save as PDF from the browser (keeps Arabic shaping and RTL).
- **Calendar invite (.ics)**: Asia/Riyadh (UTC+3), title, location, agenda and pack link; length = minutes per item × items (30 min–8 h).
- **Pack notices**: N days before a meeting in Review (`pack_days`, default 3, 0 = off) to linked, active, non-sample, deliverable members via `committee_notify`. While `notices_released=false`, nothing is created or delivered (same hold semantics as part 2); dedupe key per meeting date.
- **Pack and minutes email**: new `committee_settings.email_released` (default false, never set from the app). `committee_pack_email_claim` returns nothing and `committee_mom_send_begin` refuses (`email_held`) while held; the server also refuses before building the PDF. The cron route claims only when the sender is configured; one message per recipient; samples and `*.invalid` excluded in SQL and in the sender.
- **Live meeting mode** (`/manage/committee/meetings/$meetingId/live`, managers, meeting in session): item navigator, attendance, recusals, proxy votes, linked members' own votes refreshed every 5 s, suggested outcome, reason and override, per-item timer (`minutes_per_item`, default 10), shortcuts (arrows follow reading direction, J/K, T, 0, R, F, ?). All writes use the existing audited RPCs.
- **Minutes draft**: "Generate draft" builds English and Arabic text from attendance, recusals, proposals, tallies, decisions, overrides and follow-ups; editable and saved (`committee_minutes_save`, managers, session only, audited); locked when finalized. Printable page `/manage/committee/meetings/$meetingId/minutes`.
- **KPIs** on the committee overview: average days agenda-add → decision, attendance rate per member (samples labelled), items deferred ≥2 times, % approved radar changes applied and median days to apply, open/overdue follow-ups, decisions per quarter; last 12 months or all time.
- **Verification**: 20 new unit tests (KPIs, ICS, minutes draft, live shortcuts, rules parsing, pack email); disposable DB: part 3 suite 7/7, part 1 12/12, part 2 17/17; isolated browser EN/AR × desktop/phone (pack, ICS download, print view, minutes generate/save, live navigation/proxy vote/self-vote refresh/decision, printable minutes, KPIs, preferences save, linked member pack) passed with no overflow and no committee notices or pack-email claims; typecheck, lint and full unit suite (1,786) passed.

### Owner actions for all of batch G

1. (Done) Applied as migration `0113`; the pending copy was removed on 2026-11-17. Until then the pack, minutes draft save and preferences save show an error; everything else works.
2. Supply a real test email account; then decide on releasing `committee_settings.notices_released` (notices) and `email_released` (minutes/pack email).
3. Configure `RESEND_API_KEY` and `COMMITTEE_FROM_EMAIL` if committee email is wanted.
4. Link real committee members to accounts; remove sample members when no longer needed (Settings → Committee → Remove sample members).
5. Resume the committee reminder schedule when reminders should run.
6. Approve publication.
