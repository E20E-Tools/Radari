# Requests Committee — agent rules

## root-26

- Requests: /requests centre, rules `lib/requests.ts`; admins decide via `request_act` (append-only `request_decisions`); owners withdraw/edit only via `request_withdraw`/`request_update`; committee hand-off = `committee_agenda_add` + comment.

## root-28

- Assessments: weights sum 100, admin approval, writes via `assessment_*` functions; never override the human ring decision.

## root-54

- Committee: admins + `committee_managers`, RLS `committee_access()`, `committee_*` definer writes; stages draft→review→held→finalized; decisions need reason/quorum; finalized rows locked; apply only via `radar_mutate_item`.
- Committee quorum/outcome are computed in SQL only (`committee_quorum_state`, `committee_vote_result`, `committee_item_record_decision`): opening a session needs enough active voting members (chair/member; observers and secretaries never count); outcomes against the vote result need a ≥10-char override reason, stored and audited. `governance_policy.quorum` is the retired request-review count, never the committee quorum. Sample members (`is_sample`, `*.invalid`) are never email/notification recipients.
- Committee conflicts/voting (batch G part 2): `committee_member_recused` = declared row in `committee_recusals` OR the linked member requested the item (automatic, frozen as `kind=requester` when decided); recused members never vote or count. Members act from their own account only through `committee_members.user_id` (admin-set, audited; samples can never be linked) via `committee_vote_cast_self` (`cast_by=self`, proxies can't overwrite) and `committee_my_ballot`; votes by circulation (`committee_circulations`, 1–14 days, item-level quorum of votes cast, recorded after the deadline or when every linked voter voted) go through the same `committee_item_record_decision`. Member notices go only through `committee_notify`, behind `committee_settings.notices_released` (never set from the app). The technology card uses `committee_public_decision` (outcome/date/ring only); `committee_latest_decision` is deprecated. Why: one authority for tallies, and no notices before the live-notification hold is released.
- Committee batch G rules: quorum `auto` = floor(n/2)+1 of active, non-recused chair/member voters, or fixed 1..n; zero or unreachable quorum blocks advancing to held (bilingual error + banner). `majority_rule` simple/two-thirds/unanimous; abstentions excluded; ties follow the chair's for/against vote, else not passed; defer/changes-requested need no override.
- Committee holds: in-app notices need `committee_settings.notices_released`; minutes and pre-read pack email need `committee_settings.email_released` (`committee_mom_send_begin` raises `email_held`, `committee_pack_email_claim` returns nothing). Never set either flag from the app; only the owner releases them. Every recipient path filters through `committee_email_deliverable` and `NOT is_sample`. Removing samples deletes only those unused in finalized meetings, otherwise deactivates them, and is audited.
- Committee part 3: `committee_meeting_pack` is the only pre-read source (managers any stage; linked active members past draft). It returns agenda, proposals, ring, approved assessment and earlier finalized decisions, never votes, attendance or people. Attachments are signed short-lived downloads. `.ics` invites are generated client-side in Asia/Riyadh. Pack notices come from `committee_reminder_run` via `committee_notify`, deduped per meeting date, `pack_days` (0–30, default 3); `minutes_per_item` (1–120, default 10) drives live-mode timers. Prefs save only via `committee_meeting_prefs_save`. Minutes drafts (`committee_minutes`, EN/AR) are written only through `committee_minutes_save` while the meeting is held and lock on finalize. Live mode records votes and decisions through the same decision functions. KPIs are read-only derivations that label sample members. Why: one audited write path per artifact, and no delivery before the owner releases the holds.

## lib-14

- Request attachments: one allowlist `ATTACHMENT_FORMATS` (type + matching extension) mirrored by the storage INSERT policy's extension check; files open only as signed downloads (Content-Disposition attachment). Bucket-level MIME lists can't be set with our tools, so policy + client checks are the control.

## lib-22

- Committee summary: pure period rules in `committee-summary.ts`; `getCommitteeSummary` returns statuses/dates only, read as the caller so RLS decides which requests count.

## lib-23

- Request committee progress (`committee` on listed requests: pending/decided) is derived server-side from agenda rows for requests the caller can already read; display only, never stored or authorizing.

## Request tracking

- Request SLA targets live in `request_tracking_settings` (admin/MFA definer save, audited); stage, due dates and chips are derived by `lib/request-sla.ts`, mirrored by SQL `request_track_stage`. Requester stage notices come only from `request_track_notify` (bilingual, `request_id`, deduped per request/round/stage); committee outcomes keep the committee notice; opt-in request email is queued only after `email_delivery_released`. Why: one notice per stage and no email before the live-notification hold is released.
