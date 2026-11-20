import { z } from "zod";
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
    if (f.status === "open" ? !isOpen(r) : f.status !== "all" && s !== f.status) return false;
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
export const DECISION_LABEL: Record<ReviewDecision, string> = {
  approve: "Approve",
  reject: "Reject",
  needs_info: "Request info",
  committee: "Send to committee",
};
/** All decisions need a written reason (stored in the append-only decision log). */
export const decisionReasonError = (reason: string) =>
  !reason.trim()
    ? "A reason is required."
    : reason.trim().length > LONG_MAX
      ? `At most ${LONG_MAX} characters.`
      : "";
