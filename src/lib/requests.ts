import { z } from "zod";
import { composeMoveReason, moveReasonError } from "./move-reason";
import { RINGS, type RingId } from "./radar-types";
import type { TechnologyRequest } from "./technology-requests";
import { enTr, type Tr } from "./i18n";

/** Pure rules for the rebuilt /requests centre: kinds, statuses, wizard, timeline, queue. */

export const SHORT_MAX = 150;
export const LONG_MAX = 5000;

export type RequestKind = "add" | "move" | "edit" | "remove";
export const REQUEST_KINDS: { id: RequestKind; title: string; line: string }[] = [
  {
    id: "add",
    title: "Add a new technology",
    line: "Propose a technology that is not on the radar yet.",
  },
  {
    id: "move",
    title: "Move between rings",
    line: "Suggest a technology should move to a different ring.",
  },
  {
    id: "edit",
    title: "Update details",
    line: "Correct or improve the description and guidance of a technology.",
  },
  {
    id: "remove",
    title: "Remove a technology",
    line: "Ask for a technology to be taken off the radar.",
  },
];
export const kindTitle = (k: string) => REQUEST_KINDS.find((x) => x.id === k)?.title ?? "Request";

export const EDIT_FIELDS = {
  description: "Description",
  rationale: "Rationale",
  whenToUse: "When to use",
  teamsUsing: "Teams using it",
} as const;
export type EditField = keyof typeof EDIT_FIELDS;

/** Unified display status shown everywhere. */
export type DisplayStatus =
  | "draft"
  | "submitted"
  | "in_review"
  | "needs_info"
  | "with_committee"
  | "committee_decided"
  | "deferred"
  | "approved"
  | "rejected"
  | "applied"
  | "withdrawn";
export const STATUS_LABEL: Record<DisplayStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  in_review: "In review",
  needs_info: "Needs info",
  with_committee: "With committee",
  committee_decided: "Committee decided",
  deferred: "Deferred",
  approved: "Approved",
  rejected: "Rejected",
  applied: "Applied",
  withdrawn: "Withdrawn",
};
export const COMMITTEE_PREFIX = "Sent to committee";

type Row = Pick<TechnologyRequest, "status" | "published_at" | "conversation"> & {
  committee?: TechnologyRequest["committee"];
  committee_outcome?: TechnologyRequest["committee_outcome"];
};
export function displayStatus(r: Row): DisplayStatus {
  const s = r.status as string;
  if (s === "withdrawn") return "withdrawn";
  if (s === "rejected") return "rejected";
  if (s === "approved") return r.published_at ? "applied" : "approved";
  if (s === "needs_info") return "needs_info";
  // Stored committee progress (set by the database when placed on / decided by the committee).
  if (r.committee_outcome === "pending") return "with_committee";
  if (r.committee_outcome === "deferred") return "deferred";
  const conv = r.conversation ?? [];
  // Still with the committee when the latest admin entry is the hand-off comment.
  const lastAdmin = [...conv]
    .reverse()
    .find((c) => c.author === "admin" || c.message?.startsWith(COMMITTEE_PREFIX));
  if (lastAdmin?.message?.startsWith(COMMITTEE_PREFIX))
    return r.committee === "decided" ? "committee_decided" : "with_committee";
  return lastAdmin ? "in_review" : "submitted";
}
/** Approved by a reviewer but not yet applied to the radar. */
export const readyToApply = (r: Pick<TechnologyRequest, "status" | "published_at">) =>
  r.status === "approved" && !r.published_at;
export const isOpen = (r: Row) =>
  [
    "submitted",
    "in_review",
    "needs_info",
    "with_committee",
    "committee_decided",
    "deferred",
  ].includes(displayStatus(r));
/** Committee state per request from agenda rows: decided once any of its items is decided. */
export function committeeStateByRequest(rows: { ref: string; decided: boolean }[]) {
  const out: Record<string, "pending" | "decided"> = {};
  for (const r of rows)
    if (out[r.ref] !== "decided") out[r.ref] = r.decided ? "decided" : "pending";
  return out;
}
export const sentToCommittee = (r: Pick<TechnologyRequest, "conversation">) =>
  (r.conversation ?? []).some((c) => c.message?.startsWith(COMMITTEE_PREFIX));

// ---------- Wizard ----------
export interface RequestDraft {
  kind: RequestKind | "";
  itemId: string;
  name: string;
  quadrant: string;
  ring: RingId | "";
  description: string;
  opportunities: string;
  reason: string;
  requesterName: string;
  department: string;
  changes: Partial<Record<EditField, string>>;
}
export const EMPTY_REQUEST: RequestDraft = {
  kind: "",
  itemId: "",
  name: "",
  quadrant: "",
  ring: "",
  description: "",
  opportunities: "",
  reason: "",
  requesterName: "",
  department: "",
  changes: {},
};
export const WIZARD_STEPS = ["Type", "Details", "Review"] as const;
export type Step = 0 | 1 | 2;

export interface ItemRef {
  id: string;
  name: string;
  ring: RingId;
  quadrant: string;
}
export type DraftErrors = Partial<Record<keyof RequestDraft | `changes.${EditField}`, string>>;

const needsItem = (k: RequestDraft["kind"]) => k === "move" || k === "edit" || k === "remove";
function req(e: DraftErrors, key: keyof DraftErrors, v: string, max: number, label: string) {
  const t = v.trim();
  if (!t) e[key] = `${label} is required.`;
  else if (t.length > max) e[key] = `${label} must be at most ${max} characters.`;
}

/** Errors for the details step; empty object = valid. */
export function validateDetails(d: RequestDraft, items: ItemRef[]): DraftErrors {
  const e: DraftErrors = {};
  if (!d.kind) return { kind: "Choose a request type." };
  const current = items.find((i) => i.id === d.itemId);
  if (needsItem(d.kind) && !current) e.itemId = "Choose a technology from the radar.";
  if (d.kind === "add") {
    req(e, "name", d.name, SHORT_MAX, "Technology name");
    if (!e.name && findByName(d.name, items)) e.name = "This technology is already on the radar.";
    if (!d.quadrant) e.quadrant = "Choose a quadrant.";
  }
  if (d.kind === "add" || d.kind === "move") {
    if (!d.ring || !RINGS.includes(d.ring)) e.ring = "Choose a ring.";
    else if (d.kind === "move" && current?.ring === d.ring)
      e.ring = "Choose a ring different from the current one.";
    req(e, "description", d.description, LONG_MAX, "Description");
    req(e, "opportunities", d.opportunities, LONG_MAX, "Use at the company");
  }
  if (d.kind === "edit") {
    const filled = Object.entries(d.changes).filter(([, v]) => v?.trim());
    if (!filled.length) e.changes = "Change at least one field.";
    for (const [k, v] of filled)
      if ((v ?? "").trim().length > LONG_MAX)
        e[`changes.${k as EditField}`] = `Must be at most ${LONG_MAX} characters.`;
  }
  req(e, "reason", d.reason, LONG_MAX, "Reason");
  if (!e.reason && d.kind === "move") {
    const m = moveReasonError(d.reason);
    if (m) e.reason = m;
  }
  req(e, "requesterName", d.requesterName, SHORT_MAX, "Your name");
  req(e, "department", d.department, SHORT_MAX, "Department");
  return e;
}

export function findByName(name: string, items: ItemRef[]) {
  const n = name.trim().toLowerCase();
  return n ? (items.find((i) => i.name.trim().toLowerCase() === n) ?? null) : null;
}

/** Open requests that look like the draft (same technology, or same new name). */
export function similarOpen(d: RequestDraft, rows: TechnologyRequest[]) {
  const n = d.name.trim().toLowerCase();
  return rows.filter(
    (r) =>
      isOpen(r) &&
      ((d.itemId && r.item_id === d.itemId) ||
        (d.kind === "add" && n && r.kind === "add" && r.payload.name.trim().toLowerCase() === n)),
  );
}

const str = (max: number) => z.string().trim().min(1).max(max);
export const requestSubmitSchema = z
  .object({
    kind: z.enum(["add", "move", "edit", "remove"]),
    itemId: z.string().max(200).nullable(),
    payload: z.object({
      name: z.string().trim().max(SHORT_MAX),
      requesterName: str(SHORT_MAX),
      department: str(SHORT_MAX),
      reason: str(LONG_MAX),
      ring: z.enum(["adopt", "trial", "assess", "hold"]).optional(),
      quadrant: z.string().trim().max(SHORT_MAX).optional(),
      description: z.string().trim().max(LONG_MAX).optional(),
      opportunities: z.string().trim().max(LONG_MAX).optional(),
      changes: z
        .object({
          description: str(LONG_MAX).optional(),
          rationale: str(LONG_MAX).optional(),
          whenToUse: str(LONG_MAX).optional(),
          teamsUsing: str(LONG_MAX).optional(),
        })
        .strict()
        .optional(),
    }),
  })
  .superRefine((v, ctx) => {
    const p = v.payload;
    const issue = (message: string, path: (string | number)[]) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });
    if (v.kind !== "add" && !v.itemId) issue("Select a technology", ["itemId"]);
    if (v.kind === "move") {
      const m = moveReasonError(p.reason);
      if (m) issue(m, ["payload", "reason"]);
    }
    if (v.kind === "add" || v.kind === "move") {
      if (!p.ring) issue("Choose a ring", ["payload", "ring"]);
      if (!p.description) issue("Description is required", ["payload", "description"]);
      if (!p.opportunities) issue("Use at the company is required", ["payload", "opportunities"]);
    }
    if (v.kind === "add") {
      if (!p.name) issue("Name is required", ["payload", "name"]);
      if (!p.quadrant) issue("Choose a quadrant", ["payload", "quadrant"]);
    }
    if (v.kind === "edit" && !Object.keys(p.changes ?? {}).length)
      issue("Change at least one field", ["payload", "changes"]);
  });
export type RequestSubmitInput = z.infer<typeof requestSubmitSchema>;

/** Only the fields the chosen type needs reach the server. */
export function toSubmit(d: RequestDraft, items: ItemRef[]): RequestSubmitInput {
  const kind = d.kind as RequestKind;
  const item = items.find((i) => i.id === d.itemId);
  const base = {
    name: kind === "add" ? d.name.trim() : (item?.name ?? ""),
    requesterName: d.requesterName.trim(),
    department: d.department.trim(),
    reason: d.reason.trim(),
  };
  const payload: RequestSubmitInput["payload"] =
    kind === "add" || kind === "move"
      ? {
          ...base,
          ring: d.ring as RingId,
          quadrant: kind === "add" ? d.quadrant : item?.quadrant,
          description: d.description.trim(),
          opportunities: d.opportunities.trim(),
        }
      : kind === "edit"
        ? {
            ...base,
            changes: Object.fromEntries(
              Object.entries(d.changes)
                .filter(([, v]) => v?.trim())
                .map(([k, v]) => [k, (v ?? "").trim()]),
            ),
          }
        : base;
  return requestSubmitSchema.parse({ kind, itemId: kind === "add" ? null : d.itemId, payload });
}

/** Rebuild an editable draft from a stored request (owner edit). */
export function draftFromRequest(r: TechnologyRequest): RequestDraft {
  const p = r.payload as TechnologyRequest["payload"] & { changes?: RequestDraft["changes"] };
  return {
    kind: r.kind as RequestKind,
    itemId: r.item_id ?? "",
    name: p.name ?? "",
    quadrant: p.quadrant ?? "",
    ring: (p.ring as RingId) ?? "",
    description: p.description ?? "",
    opportunities: p.opportunities ?? "",
    reason: p.reason ?? "",
    requesterName: p.requesterName ?? "",
    department: p.department ?? "",
    changes: p.changes ?? {},
  };
}

// ---------- Drafts (browser only, per account) ----------
const draftSchema = z.object({
  v: z.literal(2),
  step: z.number().int().min(0).max(2),
  draft: z.object({
    kind: z.enum(["", "add", "move", "edit", "remove"]),
    itemId: z.string().max(200),
    name: z.string().max(SHORT_MAX),
    quadrant: z.string().max(SHORT_MAX),
    ring: z.enum(["", "adopt", "trial", "assess", "hold"]),
    description: z.string().max(LONG_MAX),
    opportunities: z.string().max(LONG_MAX),
    reason: z.string().max(LONG_MAX),
    requesterName: z.string().max(SHORT_MAX),
    department: z.string().max(SHORT_MAX),
    changes: z.record(z.string(), z.string().max(LONG_MAX)),
  }),
});
export const draftKey = (userId: string) => `requests:draft:${userId}`;
export const serializeDraft = (step: Step, draft: RequestDraft) =>
  JSON.stringify({ v: 2, step, draft });
export function parseDraft(raw: string | null): { step: Step; draft: RequestDraft } | null {
  if (!raw) return null;
  try {
    const p = draftSchema.safeParse(JSON.parse(raw));
    return p.success ? { step: p.data.step as Step, draft: p.data.draft as RequestDraft } : null;
  } catch {
    return null;
  }
}
export const isDraftEmpty = (d: RequestDraft) =>
  !d.kind &&
  !Object.values(d.changes).some((v) => v?.trim()) &&
  [d.itemId, d.name, d.description, d.opportunities, d.reason].every((v) => !v.trim());

/** Wizard drafts are per-account browser data; drop them all once nobody is signed in. */
export function clearRequestDrafts(storage: Storage | undefined = globalThis.localStorage) {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k?.startsWith("requests:draft:")) keys.push(k);
    }
    keys.forEach((k) => storage.removeItem(k));
  } catch {
    /* storage unavailable */
  }
}

// ---------- Timeline ----------
export interface TimelineEvent {
  date: string;
  kind:
    | "submitted"
    | "message"
    | "needs_info"
    | "reply"
    | "decision"
    | "applied"
    | "withdrawn"
    | "edited"
    | "attachment"
    | "committee";
  who: "requester" | "reviewer";
  title: string;
  body: string;
  tone?: "good" | "bad" | "warn";
  /** Reviewer return: the items the requester still has to add. */
  missing?: string[];
  /** Reviewer adjustment: field → original and new value. */
  changes?: Record<string, { from?: string | null; to: string }>;
}
export function buildTimeline(r: TechnologyRequest): TimelineEvent[] {
  const out: TimelineEvent[] = [
    {
      date: r.created_at,
      kind: "submitted",
      who: "requester",
      title: "Request submitted",
      body: "",
    },
  ];
  for (const c of r.conversation ?? []) {
    const who = c.author === "admin" ? "reviewer" : "requester";
    const e = (kind: TimelineEvent["kind"], title: string, tone?: TimelineEvent["tone"]) =>
      out.push({
        date: c.date,
        kind,
        who,
        title,
        body: c.message ?? "",
        ...(tone ? { tone } : {}),
        ...(Array.isArray(c.missing) && c.missing.length ? { missing: c.missing } : {}),
        ...(c.changes && typeof c.changes === "object" ? { changes: c.changes } : {}),
      });
    if (c.source === "committee") {
      const title: Record<string, [string, TimelineEvent["tone"]]> = {
        approved: ["Committee approved", "good"],
        rejected: ["Committee rejected", "bad"],
        needs_info: ["Committee requested changes", "warn"],
        committee_deferred: ["Committee deferred the decision", "warn"],
      };
      const [t, tone] = title[c.action] ?? ["Committee decision", undefined];
      e("committee", t, tone);
      continue;
    }
    switch (c.action) {
      case "approved":
        e("decision", "Approved", "good");
        break;
      case "rejected":
        e("decision", "Rejected", "bad");
        break;
      case "needs_info":
        e("needs_info", "More information requested", "warn");
        break;
      case "reply":
        e("reply", "Information provided");
        break;
      case "published":
        e("applied", "Applied to the radar", "good");
        break;
      case "withdrawn":
        e("withdrawn", "Withdrawn by requester");
        break;
      case "edited":
        e("edited", "Request details updated");
        break;
      case "changed_by_reviewer":
        e("edited", "Adjusted by the reviewer");
        break;
      case "attach":
        e("attachment", "Attachment added");
        break;
      default:
        if (c.message?.startsWith(COMMITTEE_PREFIX))
          e("committee", "Sent to the governance committee");
        else e("message", who === "reviewer" ? "Reviewer message" : "Requester message");
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Lists ----------
export interface ListFilter {
  q: string;
  status: DisplayStatus | "all" | "open";
  kind: RequestKind | "all";
  sort: "newest" | "oldest" | "updated";
}
export const EMPTY_LIST_FILTER: ListFilter = { q: "", status: "all", kind: "all", sort: "newest" };
export function filterList(rows: TechnologyRequest[], f: ListFilter) {
  const q = f.q.trim().toLowerCase();
  const out = rows.filter((r) => {
    const s = displayStatus(r);
    // "Open" is the reviewer's to-do list: still being decided, or approved and waiting to be
    // applied to the radar (queueOrder keeps those too).
    if (
      f.status === "open" ? !(isOpen(r) || readyToApply(r)) : f.status !== "all" && s !== f.status
    )
      return false;
    if (f.kind !== "all" && r.kind !== f.kind) return false;
    if (
      q &&
      ![r.payload.name, r.payload.department, r.payload.requesterName].some((v) =>
        v?.toLowerCase().includes(q),
      )
    )
      return false;
    return true;
  });
  const key = (r: TechnologyRequest) => (f.sort === "updated" ? r.updated_at : r.created_at);
  out.sort((a, b) =>
    f.sort === "oldest" ? key(a).localeCompare(key(b)) : key(b).localeCompare(key(a)),
  );
  // Requests waiting for their owner always come first.
  return [
    ...out.filter((r) => displayStatus(r) === "needs_info"),
    ...out.filter((r) => displayStatus(r) !== "needs_info"),
  ];
}
export function statusCounts(rows: TechnologyRequest[]) {
  const c = Object.fromEntries(Object.keys(STATUS_LABEL).map((k) => [k, 0])) as Record<
    DisplayStatus,
    number
  >;
  for (const r of rows) c[displayStatus(r)]++;
  return c;
}

/**
 * Review queue: overdue first (legacy stage deadline or the response-time target), then oldest
 * submitted; needs-info waits on the requester so it sorts last.
 */
export function queueOrder(
  rows: TechnologyRequest[],
  now = new Date(),
  pastTarget: (r: TechnologyRequest) => boolean = () => false,
) {
  const overdue = (r: TechnologyRequest) =>
    (!!r.stage_due_at && new Date(r.stage_due_at) < now) || pastTarget(r);
  return rows
    .filter(
      (r) =>
        r.status === "pending" ||
        r.status === "needs_info" ||
        (r.status === "approved" && !r.published_at),
    )
    .sort((a, b) => {
      const rank = (r: TechnologyRequest) =>
        r.status === "approved" ? 1 : r.status === "needs_info" ? 3 : overdue(r) ? 0 : 2;
      return rank(a) - rank(b) || a.created_at.localeCompare(b.created_at);
    });
}
export const requestOverdue = (r: TechnologyRequest, now = new Date()) =>
  isOpen(r) && r.status === "pending" && !!r.stage_due_at && new Date(r.stage_due_at) < now;

// ---------- Decision impact ----------
export function radarImpact(
  r: TechnologyRequest,
  quadrantName: (id: string) => string = (x) => x,
  tr: Tr = enTr,
  ringName: (ring: string) => string = cap,
): string {
  const p = r.payload as TechnologyRequest["payload"] & { changes?: Record<string, string> };
  const name = p.name;
  switch (r.kind as RequestKind) {
    case "add":
      return tr("“{name}” will be added to {quadrant} in the {ring} ring.", {
        name,
        quadrant: quadrantName(p.quadrant),
        ring: ringName(p.ring),
      });
    case "move":
      return tr("“{name}” will move from {from} to {to}.", {
        name,
        from: p.fromRing ? ringName(p.fromRing) : cap(tr("its current ring")),
        to: ringName(p.ring),
      });
    case "edit":
      return tr("“{name}” will get new {fields}.", {
        name,
        fields: Object.keys(p.changes ?? {})
          .map((k) => {
            const label = EDIT_FIELDS[k as EditField];
            if (!label) return k;
            const out = tr(label);
            return out === label ? out.toLowerCase() : out;
          })
          .join(", "),
      });
    case "remove":
      return tr("“{name}” will be removed from the radar (a snapshot is kept for restore).", {
        name,
      });
  }
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export type ReviewDecision = "approve" | "reject" | "needs_info" | "committee";
/** All decisions need a written reason (stored in the append-only decision log). */
export const decisionReasonError = (reason: string) =>
  !reason.trim()
    ? "A reason is required."
    : reason.trim().length > LONG_MAX
      ? `At most ${LONG_MAX} characters.`
      : "";

// ---------- Decisions V2 ----------
/** What a reviewer may adjust before approving, per request type (mirrors request_decide). */
export const CHANGEABLE: Record<RequestKind, ("name" | "ring" | "quadrant" | "description")[]> = {
  add: ["name", "ring", "quadrant", "description"],
  move: ["ring"],
  edit: [],
  remove: [],
};

/** Ready-made reasons a request goes back to the requester; reviewers may add their own. */
export const MISSING_INFO_OPTIONS = [
  "Business reason and expected benefit",
  "Teams or projects that will use it",
  "Alternatives considered",
  "Security or compliance review",
  "Licence and cost",
  "Owner or support model",
  "Evidence from a trial or proof of concept",
  "Links to documentation",
] as const;

export const decideSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("approve_changes"),
    id: z.string().uuid(),
    revision: z.number().int(),
    reason: z.string().trim().max(LONG_MAX),
    changes: z
      .object({
        name: z.string().trim().min(1).max(SHORT_MAX).optional(),
        ring: z.enum(["adopt", "trial", "assess", "hold"]).optional(),
        quadrant: z.string().trim().min(1).max(SHORT_MAX).optional(),
        description: z.string().trim().min(1).max(LONG_MAX).optional(),
      })
      .strict()
      .refine((c) => Object.values(c).some((v) => v !== undefined), "Change at least one field"),
  }),
  z.object({
    action: z.literal("needs_info"),
    id: z.string().uuid(),
    revision: z.number().int(),
    reason: z.string().trim().max(LONG_MAX),
    missing: z.array(z.string().trim().min(1).max(SHORT_MAX)).max(15),
  }),
]);
export type DecideInput = z.infer<typeof decideSchema>;

/** Only the fields the reviewer actually changed (blank or unchanged values are dropped). */
export function changedFields(
  r: Pick<TechnologyRequest, "kind" | "payload">,
  edits: Partial<Record<"name" | "ring" | "quadrant" | "description", string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of CHANGEABLE[r.kind] ?? []) {
    const v = edits[k]?.trim();
    if (v && v !== String(r.payload[k] ?? "").trim()) out[k] = v;
  }
  return out;
}

/** The latest reviewer return on an open "needs info" request: its note and missing list. */
export function latestReturn(r: Pick<TechnologyRequest, "status" | "conversation">) {
  if (r.status !== "needs_info") return null;
  const c = [...(r.conversation ?? [])].reverse().find((x) => x.action === "needs_info");
  if (!c) return null;
  return {
    message: c.message ?? "",
    missing: Array.isArray(c.missing) ? c.missing : [],
    date: c.date,
  };
}

export interface RequestStats {
  total: number;
  awaiting: number;
  returned: number;
  approved: number;
  rejected: number;
  withdrawn: number;
  applied: number;
  overdue: number;
  /** Median days from submission to decision, or null with no decisions yet. */
  medianDays: number | null;
  approvalRate: number | null;
  byKind: Record<RequestKind, number>;
  /** Requests created in each of the last six months, oldest first. */
  months: { key: string; count: number }[];
}

/** Dashboard figures, computed from the same rows the list shows. */
export function requestStats(
  rows: TechnologyRequest[],
  now = new Date(),
  pastTarget: (r: TechnologyRequest) => boolean = () => false,
): RequestStats {
  const byKind = { add: 0, move: 0, edit: 0, remove: 0 } as Record<RequestKind, number>;
  const months: { key: string; count: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({ key: d.toISOString().slice(0, 7), count: 0 });
  }
  let awaiting = 0,
    returned = 0,
    approved = 0,
    rejected = 0,
    withdrawn = 0,
    applied = 0,
    overdue = 0;
  const days: number[] = [];
  for (const r of rows) {
    if (r.kind in byKind) byKind[r.kind]++;
    const m = months.find((x) => x.key === r.created_at.slice(0, 7));
    if (m) m.count++;
    if (r.status === "pending") {
      awaiting++;
      if ((!!r.stage_due_at && new Date(r.stage_due_at) < now) || pastTarget(r)) overdue++;
    } else if (r.status === "needs_info") returned++;
    else if (r.status === "approved") {
      approved++;
      if (r.published_at) applied++;
    } else if (r.status === "rejected") rejected++;
    else if (r.status === "withdrawn") withdrawn++;
    if (r.decided_at && (r.status === "approved" || r.status === "rejected"))
      days.push((new Date(r.decided_at).getTime() - new Date(r.created_at).getTime()) / 86_400_000);
  }
  days.sort((a, b) => a - b);
  const mid = days.length ? days[Math.floor((days.length - 1) / 2)]! : null;
  const decided = approved + rejected;
  return {
    total: rows.length,
    awaiting,
    returned,
    approved,
    rejected,
    withdrawn,
    applied,
    overdue,
    medianDays: mid === null ? null : Math.round(mid * 10) / 10,
    approvalRate: decided ? Math.round((approved / decided) * 100) : null,
    byKind,
    months,
  };
}

// ---------- Templates ----------
/** Ready-made starting points for common requests; they only pre-fill text the person edits. */
export const REQUEST_TEMPLATES: {
  id: string;
  title: string;
  line: string;
  kind: RequestKind;
  ring?: RingId;
  reason: string;
  opportunities?: string;
}[] = [
  {
    id: "replace",
    title: "Replace a tool we use",
    line: "A new technology to take over from an existing one.",
    kind: "add",
    ring: "assess",
    reason:
      "We use [CURRENT TOOL] for [PURPOSE]. It falls short because [PROBLEM]. [NEW TECHNOLOGY] would solve this by [HOW].",
    opportunities:
      "Teams that would use it: [TEAMS]. First project: [PROJECT]. Expected benefit: [BENEFIT].",
  },
  {
    id: "promote",
    title: "Promote after a successful trial",
    line: "Move a technology to Adopt once it has proven itself.",
    kind: "move",
    ring: "adopt",
    reason: composeMoveReason({
      why: "It has proven itself in trial and should become the default for [USE CASE].",
      evidence:
        "Trialled in [PROJECTS] since [DATE]. Results: [RESULTS]. Support and licence settled: [DETAILS].",
      impact: "Teams use it for new [USE CASE] work; [EXISTING TOOL] is phased out by [DATE].",
    }),
  },
  {
    id: "retire",
    title: "Retire an outdated technology",
    line: "Move a technology to Hold and plan its replacement.",
    kind: "move",
    ring: "hold",
    reason: composeMoveReason({
      why: "It is [OUTDATED / UNSUPPORTED / A SECURITY RISK] because [REASON].",
      evidence: "[END-OF-SUPPORT DATE, INCIDENTS, VULNERABILITIES OR COSTS].",
      impact: "Replace it with [ALTERNATIVE]. Teams still using it: [TEAMS]; plan by [DATE].",
    }),
  },
  {
    id: "guidance",
    title: "Correct the guidance",
    line: "Update the description or when-to-use advice.",
    kind: "edit",
    reason:
      "The current guidance says [WHAT IT SAYS], but [WHAT HAS CHANGED]. Source: [LINK OR TEAM].",
  },
];
