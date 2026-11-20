# Spec: Governance committee — V2 (full rebuild)

Status: implemented (2026-11-20) — V1 table removal (0126) pending the owner

## Objective

Rebuild the governance committee section from scratch (owner decision, 2026-11-20): new screens,
new steps, a new engine and new tables. The committee must be easy to run and must show, at any
time, what is waiting, what was decided, how much of it was carried out, and whether the committee
meets its targets. Research basis: board portals (Boardable, OnBoard, BoardPro, Diligent), SAP
LeanIX Architecture Decisions, AWS ARB guidance, and governance KPI frameworks — measure decision
speed, execution of decisions and their effect, not only attendance.

One journey: **Request → Prepare → Meeting → Decision → Execution → Measure.**

## Capability map (build order top to bottom)

| Module id       | Responsibility                                                                                                                                       | Depends on    |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `gov-core`      | Tables, roles, permissions, settings, audit                                                                                                          | —             |
| `gov-pipeline`  | Items from submission to decision (requests, ring moves, new technologies, policies), requirement checklists, SLA                                    | gov-core      |
| `gov-meetings`  | Meetings in 4 steps: Prepare (agenda, pre-read, quorum check) → Hold (attendance, votes, decisions) → Minutes (draft, approve) → Follow up (actions) | gov-pipeline  |
| `gov-decisions` | Decision register; applying approved ring changes to the radar                                                                                       | gov-meetings  |
| `gov-execution` | Actions per decision with owner, due date, progress %; execution rate per decision and overall                                                       | gov-decisions |
| `gov-targets`   | Quarterly targets (automatic metrics and manual ones) with progress                                                                                  | gov-execution |
| `gov-team`      | Members, roles, terms, attendance rate, open actions per member                                                                                      | gov-core      |
| `gov-reports`   | Overview dashboard and printable period summary (PDF)                                                                                                | all           |

## Screens (route `/manage/committee/...`)

1. **Overview** — KPIs (waiting, past due, decisions this quarter, average days to decide, execution rate, overdue actions), pipeline snapshot, targets, next meeting, team.
2. **Pipeline** — board with columns Submitted → In review → Scheduled → Decided; each card shows requirements done (e.g. 3/4), age and SLA state; filters; open item drawer.
3. **Meetings** — list + calendar; meeting workspace with a 4-step stepper; live voting with quorum indicator; minutes editor; printable pre-read pack and minutes.
4. **Decisions** — register with outcome, rationale, conditions, linked technology/request, applied-to-radar state, execution %.
5. **Execution** — all actions (kanban and table), overdue first; update progress; per-decision completion bars.
6. **Targets** — this quarter's targets with progress and trend; add/edit targets.
7. **Team** — members with role (chair, member, secretary, observer), term dates, attendance %, votes cast, open/overdue actions.
8. **Reports** — period summary (quarter/month): throughput, lead time, outcomes, execution, targets; print/PDF and CSV.

## Rules carried into the new engine (unchanged policy, new implementation)

- Access: admins and committee managers manage; members see their meetings, packs and own votes; everyone else sees nothing. Enforced by RLS and definer functions.
- Voters are active chairs and members; observers and secretaries never vote or count.
- Quorum: `auto` = floor(n/2)+1 of active, non-recused voters, or a fixed number; a meeting cannot start without it.
- Majority: simple, two-thirds or unanimous; abstentions are excluded from the count.
- Conflicts: a member who requested an item is recused automatically; members may declare a recusal. Recused members never vote or count.
- Stages are one-way; a closed meeting and a recorded decision are locked (corrections only by a new, audited decision).
- Approved ring changes reach the radar only through `radar_mutate_item`, with the decision as reason.
- Emails and in-app notices stay held until the owner releases them in settings.
- Every write is audited.

## Data (new tables, prefix `gov_`; the old `committee_*` tables, functions, routes and components are removed — they hold no data)

`gov_settings`, `gov_members`, `gov_items` (with `requirements` checklist), `gov_meetings`, `gov_agenda`,
`gov_attendance`, `gov_recusals`, `gov_votes`, `gov_decisions`, `gov_actions`, `gov_targets`, `gov_minutes`.
Metrics (lead time, execution rate, attendance) are computed in SQL views/functions, never stored.

## Integration

- Requests "Send to committee" creates a `gov_items` row (replaces `committee_agenda_add`).
- Request pages show committee progress from `gov_items`/`gov_decisions`.
- The technology page shows its committee decisions.
- Feature switch `governance_committee` and navigation entry are kept.

## Success criteria

- A manager can take a request from submission to an applied radar change and tracked actions without leaving the section, following visible steps.
- Overview, Execution and Targets show correct numbers (unit-tested metric functions).
- Quorum, majority and recusal behave as above (database tests on a local copy).
- No `committee_*` objects remain; all tests, typecheck, lint and build pass; deployed to V2 only.

## Approved improvements (owner, 2026-11-20)

1. **Circulation voting** — simple items are voted on in the app within a deadline, without a meeting; same quorum, majority and recusal rules; result recorded as a decision.
2. **ADR-style decision record** — every decision stores context, options considered, the decision, and expected consequences, linked to the technology.
3. **Conditional approvals and exceptions** — outcomes include "approved with conditions" with an expiry date; an exceptions register lists approved deviations from standards with expiry; both are flagged before they expire.
4. **Post-decision impact review** — a review date per decision; the owner records whether the decision achieved its aim (achieved / partly / not achieved + note); the share of achieved decisions is a metric.
5. **Fast track** — items marked low risk can be approved by the chair alone; they are reported to the committee at the next meeting.
6. **Public decision log** — a read-only page for all signed-in staff with decisions and rationale, never votes, attendance or discussion.
7. **Impact analysis** — for a technology, list everything that depends on it directly or indirectly (via depends on / built on / part of); shown on the dependencies page and inside committee items that move a technology to Hold.
8. **AI assist** — a short summary of an item for the pre-read and a first draft of the minutes from decisions and notes; drafts are always reviewed before saving and use the existing AI gate.

## Out of scope (deferred)

Video meeting integration, e-signatures, anonymous voting, Arabic UI.
