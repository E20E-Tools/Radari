import { describe, expect, it } from "bun:test";
import {
  actSchema,
  attachmentPath,
  canAct,
  DEFAULT_POLICY,
  isOverdue,
  policySchema,
  validateAttachment,
  ATTACHMENT_ACCEPT,
  type RequestState,
} from "./governance";

const admin = { userId: "admin", isAdmin: true, isMember: true };
const editor = { userId: "ed", isAdmin: false, isMember: true };
const editor2 = { userId: "ed2", isAdmin: false, isMember: true };
const owner = { userId: "owner", isAdmin: false, isMember: false };
const base: RequestState = {
  user_id: "owner",
  status: "pending",
  stage: "triage",
  published_at: null,
  assignee: null,
  votedBy: [],
};

describe("permission matrix", () => {
  it("blocks an admin requester from deciding their own request unless policy allows it", () => {
    const ownerAdmin = { userId: "owner", isAdmin: true, isMember: true };
    expect(canAct("approve", base, ownerAdmin, DEFAULT_POLICY)).toBe("self_review");
    expect(
      canAct("approve", base, ownerAdmin, { ...DEFAULT_POLICY, allow_self_approval: true }),
    ).toBeNull();
  });
  it("committee steps (assign, stage completion) are retired", () => {
    expect(canAct("advance", base, admin, DEFAULT_POLICY)).toBe("retired");
    expect(canAct("assign", base, admin, DEFAULT_POLICY)).toBe("retired");
  });
  it("a non-member requester can only comment and attach", () => {
    expect(canAct("comment", base, owner, DEFAULT_POLICY)).toBeNull();
    expect(canAct("reject", base, owner, DEFAULT_POLICY)).toBe("self_review");
    expect(
      canAct(
        "comment",
        base,
        { userId: "stranger", isAdmin: false, isMember: false },
        DEFAULT_POLICY,
      ),
    ).toBe("not_allowed");
  });
});

describe("admin decisions", () => {
  it("an admin approves directly at any open stage; editors cannot", () => {
    expect(canAct("approve", base, admin, DEFAULT_POLICY)).toBeNull();
    expect(canAct("approve", base, editor, DEFAULT_POLICY)).toBe("admins_only");
    expect(canAct("reject", base, editor2, DEFAULT_POLICY)).toBe("admins_only");
  });
});

describe("rejection, reopen and publication", () => {
  it("rejected requests reopen only by an admin and only when policy allows", () => {
    const rejected = { ...base, status: "rejected" as const, stage: "decided" as const };
    expect(canAct("reopen", rejected, admin, DEFAULT_POLICY)).toBeNull();
    expect(canAct("reopen", rejected, editor, DEFAULT_POLICY)).toBe("admins_only");
    expect(canAct("reopen", rejected, admin, { ...DEFAULT_POLICY, allow_reopen: false })).toBe(
      "reopen_disabled",
    );
    expect(canAct("reject", rejected, admin, DEFAULT_POLICY)).toBe("closed");
  });
  it("publication is separate from approval and cannot happen twice", () => {
    const approved = { ...base, status: "approved" as const, stage: "decided" as const };
    expect(canAct("publish", base, admin, DEFAULT_POLICY)).toBe("not_approved");
    expect(canAct("publish", approved, editor, DEFAULT_POLICY)).toBe("admins_only");
    expect(canAct("publish", approved, admin, DEFAULT_POLICY)).toBeNull();
    expect(
      canAct("publish", { ...approved, published_at: "2026-10-15" }, admin, DEFAULT_POLICY),
    ).toBe("already_published");
  });
});

describe("validation", () => {
  const id = "00000000-0000-4000-8000-000000000000";
  it("every final decision needs a human-readable reason", () => {
    for (const action of ["reject", "publish", "advance", "needs_info", "reopen"] as const)
      expect(actSchema.safeParse({ id, action, reason: "  ", expectedRevision: 1 }).success).toBe(
        false,
      );
    expect(
      actSchema.safeParse({
        id,
        action: "reject",
        reason: "Duplicates existing tool",
        expectedRevision: 1,
      }).success,
    ).toBe(true);
  });
  it("policy: quorum 1–9 and whole-day SLAs 1–90", () => {
    expect(policySchema.safeParse(DEFAULT_POLICY).success).toBe(true);
    expect(policySchema.safeParse({ ...DEFAULT_POLICY, quorum: 0 }).success).toBe(false);
    expect(
      policySchema.safeParse({
        ...DEFAULT_POLICY,
        sla_days: { ...DEFAULT_POLICY.sla_days, security: 91 },
      }).success,
    ).toBe(false);
  });
  it("SLA overdue detection", () => {
    const now = new Date("2026-10-15T12:00:00Z");
    expect(isOverdue("2026-10-15T11:00:00Z", now)).toBe(true);
    expect(isOverdue("2026-10-16T11:00:00Z", now)).toBe(false);
    expect(isOverdue(null, now)).toBe(false);
  });
  it("attachments: private per-request folder, safe names, size/type limits", () => {
    expect(attachmentPath(id, "../../evil name.pdf", "n")).toMatch(
      new RegExp(`^${id}/n-[^/]+\\.pdf$`),
    );
    expect(validateAttachment({ size: 11 * 1024 * 1024, type: "application/pdf" })).toBe("size");
    expect(validateAttachment({ size: 100, type: "text/html" })).toBe("type");
    expect(validateAttachment({ size: 100, type: "application/pdf" })).toBeNull();
  });
  it("attachments: MIME allowlist refuses HTML, SVG, scripts and executables", () => {
    for (const type of [
      "text/html",
      "image/svg+xml",
      "application/javascript",
      "text/javascript",
      "application/x-msdownload",
      "application/octet-stream",
      "",
    ])
      expect(validateAttachment({ size: 100, type, name: "x.pdf" })).toBe("type");
    for (const [type, name] of [
      ["application/pdf", "a.PDF"],
      ["image/png", "a.png"],
      ["image/jpeg", "a.jpeg"],
      ["image/webp", "a.webp"],
      ["image/gif", "a.gif"],
      ["text/plain", "a.txt"],
      ["text/csv", "a.csv"],
      ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "a.docx"],
      ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "a.xlsx"],
      ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "a.pptx"],
    ])
      expect(validateAttachment({ size: 100, type, name })).toBeNull();
    // An allowed type with a mismatched extension is refused.
    expect(validateAttachment({ size: 100, type: "image/png", name: "page.html" })).toBe("type");
    expect(validateAttachment({ size: 100, type: "text/plain", name: "noext" })).toBe("type");
    expect(ATTACHMENT_ACCEPT).toBe(".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.csv,.docx,.xlsx,.pptx");
  });
});
