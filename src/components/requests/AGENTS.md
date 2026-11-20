# Requests

- RequestWorkspace is selected only after authenticated installed-policy discovery; absent RPCs preserve the legacy UI, while unexpected errors fail visibly closed.
- RequestTechnologyForm proposes fields only; request-only department grants, approvals and version checks are enforced in the disposable SQL candidate until explicit hosted activation.
- Reports and exports use exactly the same server-authorized request rows; shared safeCsvCell prevents formula injection.
- Strategy Objective is stored as optional request item metadata; request-only validation bounds it without changing hosted radar field rules.
- Isolated application uses a private request-derived writer and exact transaction-bound OLD/NEW receipt; direct mutation authorization and caller JWT identity remain unchanged.

- The centre is `RequestsCenter` (My requests / New request / Review queue tabs with status counts); `NewRequestWizard` (Type → Details → Review, per-account browser draft, also reused for owner edits), `RequestDetail` (summary, committee status, one timeline + conversation, files, withdraw/edit, admin decision dialog with required reason and radar-impact preview). Unified display statuses and all pure rules live in `lib/requests.ts`; queue saved filters are browser-only. Committee status for requesters is read server-side only after an RLS read of the request proves access, and rationale shows only after minutes are finalized.
- Request status follows the committee only via DB triggers (`committee_outcome`: pending on agenda, outcome on finalized minutes; timeline + `request_decisions` + in-app notice).
- Overview tab (admins, default): `RequestsOverview` figures come from `requestStats` over the same server-authorized rows as the queue; tiles open the queue pre-filtered. Decisions V2: Approve / Approve with changes / Return to requester (missing-info checklist) / Reject / Send to committee. The two new ones go through `request_decide` (0127), which wraps `request_act`; reviewer changes are kept as from→to in the thread (`changed_by_reviewer`) and `request_decisions`, missing items on the `needs_info` thread entry (`missing`).
