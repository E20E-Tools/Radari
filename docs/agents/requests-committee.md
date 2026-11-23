# Requests Committee — agent rules

## root-26

- Requests: /requests centre, rules `lib/requests.ts`; admins decide via `request_act` (append-only `request_decisions`); owners withdraw/edit only via `request_withdraw`/`request_update`; committee hand-off = `gov_item_from_request` (adds the "Sent to committee" thread entry and sets `committee_outcome = pending`).

## root-28

- Assessments: weights sum 100, admin approval, writes via `assessment_*` functions; never override the human ring decision.

## root-54

- Governance committee V2 (`gov_*`, migrations 0124–0126, spec `spec/SPEC-committee-v2.md`): readers = admins, committee managers (`gov_members.is_manager`, admin-granted) and active members (`gov_can_read`); runners = managers + chair/secretary (`gov_can_run`). Tables are SELECT-only under RLS; every write is one audited SECURITY DEFINER `gov_*` function reached through `govMutate` (one rate key `governance:govMutate`). Helper functions answer only about the caller (`gov_self_or_staff`).
- Rules live in SQL only: voters = active chair/member within term, minus recused (declared in `gov_recusals` or the requester, automatically); quorum auto = floor(n/2)+1 or fixed (capped at n); majority simple/two-thirds/unanimous, abstentions excluded (`gov_tally`). Final outcomes (approved, approved with conditions, rejected) need quorum and must match the vote; deferred/changes requested return the item to review. Meetings advance one way (planned → prepared → in_session → minutes → closed) with gates: agenda, quorum present, nothing undecided, approved minutes. Items need their requirements done before scheduling or circulation. Fast track = low risk + flagged, chair/admin only.
- Decisions are append-only records (ADR fields, conditions + end date, review date, impact status). Ring changes are applied only by `gov_decision_apply` → `radar_mutate_item`. Request sync (`gov_sync_request`) replicates V1 finalize (status, stage, conversation, `request_decisions`, `notify_request_owner`); webhooks keep the `committee_decision` event. The public log (`gov_public_decisions`, `/decisions`, tech page card) shows decision text only, never votes or people.
- Holds: `gov_settings.notices_released` is never set from code; the reminder job only counts (`gov_reminder_counts`). AI briefings/minutes go through `runProviderText` behind `ai` + `governance_committee` and are saved only after a person edits/accepts them.

## lib-14

- Request attachments: one allowlist `ATTACHMENT_FORMATS` (type + matching extension) mirrored by the storage INSERT policy's extension check; files open only as signed downloads (Content-Disposition attachment). Bucket-level MIME lists can't be set with our tools, so policy + client checks are the control.

## lib-23

- Request committee progress (`committee` on listed requests: pending/decided) is derived server-side from `gov_items` for requests the caller can already read; display only, never stored or authorizing. Pure committee display rules live in `lib/gov.ts`.

## Request tracking

- Request SLA targets live in `request_tracking_settings` (admin/MFA definer save, audited); stage, due dates and chips are derived by `lib/request-sla.ts`, mirrored by SQL `request_track_stage`. Requester stage notices come only from `request_track_notify` (bilingual, `request_id`, deduped per request/round/stage); committee outcomes keep the committee notice; opt-in request email is queued only after `email_delivery_released`. Why: one notice per stage and no email before the live-notification hold is released.
- Working days are Sunday–Thursday (Asia/Riyadh) minus `public_holidays` (0139; admins edit them in Settings › Requests through audited `public_holiday_save`/`public_holiday_remove`, no direct table grants). `request_sla_get` returns the list with the targets; `lib/request-sla.ts` takes it from `SlaTargets.holidays`, and SQL uses `is_working_day(date)` for the monthly "first working day" jobs. Governance-policy stage durations stay calendar days. Why: one holiday calendar for every working-day count, kept by admins as official dates are announced.
- Request due dates are frozen per stage by `technology_requests_zz_sla_freeze` (0140); `slaState` prefers them while `sla_stage` matches the computed stage. Why: editing targets or holidays must not rewrite the dates requesters were already given.
- Movement history is written only by `technology_mutate_base` (Riyadh day, newest 50 kept, 0141); readers normalise month-only dates with `historyDay` (`lib/history-date.ts`). New technology fields must be classified in `lib/public-fields.ts` before they can reach the public API. Why: one writer and one date rule keep journeys, snapshots and reports consistent.
